const { allowMic } = require("./voice");
const { reserveDictation, releaseDictation } = require("./voice-media");

const idleMic = { chatMic: "", chatMicText: false, chatMicHint: "", chatCursor: -1 };
const duration = 15000;
const canDictate = page => page.live() && page.messageKey && page.data.chatReady && page.data.chatOpen &&
  !page.data.quickOnly && !page.data.sheet && !page.data.chatSending;

function failure(error) {
  const code = Number(error?.retcode);
  if (code === -40001) return "使用频繁，稍后再试";
  if ([-30003, -30004, -30006, -30008, -30010].includes(code)) return "网络异常，请重试";
  if (code === -30002) return "录音中断";
  if (error?.errno === 112 || /privacy|隐私/i.test(error?.errMsg)) return "请检查隐私授权";
  if (/auth|permission|权限/i.test(error?.errMsg)) return "未授权麦克风";
  if (/busy/.test(error?.message)) return "麦克风正忙";
  return "语音输入暂不可用";
}

function hint(page, message) {
  clearTimeout(page.chatMicTimer);
  page.setData({ chatMicHint: message });
  page.chatMicTimer = setTimeout(() => page.setData({ chatMicHint: "" }), 2600);
}

// 每次识别只替换开始时选中的范围，避免中间结果重复拼接。
class Dictation {
  constructor(page, range) {
    this.page = page;
    this.key = page.messageKey;
    this.session = page.chatSession;
    this.original = page.data.chatDraft;
    this.range = range;
    this.interrupt = () => this.cancel();
  }

  current() {
    const page = this.page;
    return page && page.chatDictation === this && this.key === page.messageKey &&
      this.session === page.chatSession && canDictate(page);
  }

  async start() {
    const page = this.page;
    try {
      await reserveDictation(this);
      if (!this.current()) return this.cancel();
      const allowed = await allowMic(() => this.current(), true);
      if (!allowed || !this.current()) return this.cancel();
      const manager = requirePlugin("WechatSI").getRecordRecognitionManager();
      manager.onStart = () => {
        if (this.done) return;
        // 连点取消时，第一次 stop 可能早于原生录音启动。
        if (this.stopping) return this.stopRecorder();
        if (!this.current()) return this.cancel();
        this.page.setData({ chatMic: "listen" });
      };
      // 部分插件版本只提供 onStop，不依赖中间回调才能完成输入。
      try { manager.onRecognize = res => this.recognize(res?.result); } catch { /* 仅最终结果 */ }
      manager.onStop = res => this.complete(res?.result);
      manager.onError = err => {
        // 正在启动或插件已按 duration 自动停止时，仍等 onStart / onStop 或超时。
        if (this.stopping && Number(err?.retcode) === -30012) return;
        this.complete("", failure(err));
      };
      wx.onAudioInterruptionBegin?.(this.interrupt);
      page.audio?.setMicActive(true);
      this.manager = manager;
      this.limit = setTimeout(() => this.stop(), duration);
      manager.start({ lang: "zh_CN", duration });
    } catch (error) {
      this.complete("", failure(error));
    }
  }

  write(result, final) {
    const { original, page, range } = this;
    const start = range?.start ?? original.length;
    const end = range?.end ?? start;
    const value = original.slice(0, start) + result + original.slice(end);
    page.chatCaret = start + result.length;
    page.setChatDraft(value, {
      ...(final ? idleMic : { chatMicText: true }),
      chatCursor: page.chatCaret,
    });
  }

  recognize(result) {
    if (!this.current() || this.stopping || typeof result !== "string" || !result.trim() || result === this.partial) return;
    this.partial = result;
    this.write(result, false);
    clearTimeout(this.silence);
    this.silence = setTimeout(() => this.stop(), 1600);
  }

  // 先切断页面回写，再请求停止。插件是全局单例，等终态回调再让出麦克风。
  cancel(keep = false) {
    const page = this.page;
    if (!page) return;
    if (page.chatDictation === this) {
      if (keep) page.setData(idleMic);
      else page.setChatDraft(this.original, idleMic);
    }
    this.detach();
    if (this.manager) this.stop();
    else this.complete();
  }

  stop() {
    if (this.done || this.stopping) return;
    if (!this.manager) return this.cancel();
    this.stopping = true;
    clearTimeout(this.silence);
    clearTimeout(this.limit);
    this.page?.setData({ chatMic: "ending" });
    this.timeout = setTimeout(() => this.complete("", "识别超时，请重试"), 5000);
    this.stopRecorder();
  }

  stopRecorder() {
    try { this.manager.stop(); }
    catch { this.complete("", "录音中断"); }
  }

  detach() {
    const page = this.page;
    if (!page) return;
    if (page.chatDictation === this) page.chatDictation = null;
    if (this.manager) {
      wx.offAudioInterruptionBegin?.(this.interrupt);
      page.audio?.setMicActive(false, page.live());
    }
    this.page = null;
  }

  complete(result, error) {
    if (this.done) return;
    this.done = true;
    clearTimeout(this.timeout);
    clearTimeout(this.limit);
    clearTimeout(this.silence);
    const page = this.page;
    if (this.current()) {
      if (typeof result === "string" && result.trim()) this.write(result, true);
      else {
        page.setChatDraft(this.original, idleMic);
        hint(page, error || "没听清，请重试");
      }
    } else if (page?.chatDictation === this) {
      page.setChatDraft(this.original, idleMic);
    }
    this.detach();
    this.original = this.partial = "";
    releaseDictation(this);
  }
}

const dictationMethods = {
  // 只在原生输入框失焦前记录选区，录音的开始和取消都由 tap 处理。
  captureChatSelection() {
    this.chatSelection = null;
    if (!this.data.chatFocus || this.chatDictation) return;
    const draft = this.data.chatDraft;
    const range = this.chatSelection = {};
    if (this.chatCaret >= 0 && this.chatCaret <= draft.length) range.start = this.chatCaret;
    wx.getSelectedTextRange?.({
      success: ({ start, end = start }) => {
        if (start >= 0 && end >= start && end <= draft.length) Object.assign(range, { start, end });
      },
    });
  },
  tapChatMic() {
    if (this.chatDictation) return this.cancelChatDictation();
    if (!canDictate(this)) return;
    clearTimeout(this.chatMicTimer);
    if (this.chat?.mic || this.chat?.opening) {
      if (this.data.chatMic !== "mute") return this.setData({ chatMic: "mute", chatMicHint: "" });
      this.chat.closeMic();
    }
    const session = new Dictation(this, this.chatSelection);
    this.chatSelection = null;
    this.chatDictation = session;
    this.setData({ ...idleMic, chatMic: "starting" });
    return session.start();
  },
  cancelChatDictation(keep = false) {
    clearTimeout(this.chatMicTimer);
    this.chatSelection = null;
    this.chatCaret = -1;
    if (this.chatDictation) this.chatDictation.cancel(keep);
    else if (this.data.chatMic || this.data.chatMicHint) this.setData(idleMic);
  },
};

module.exports = { dictationMethods, idleMic };
