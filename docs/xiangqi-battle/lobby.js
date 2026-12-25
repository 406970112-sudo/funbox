/* Browser version of game.xiangqi's entry and waiting templates.
   Rooms are local demonstrations. No account, camera or network commands. */
(() => {
  const fields = {
    title: ['房间名称', '输入本局使用的房间名称', 12],
    name: ['我的昵称', '仅用于本次房间', 32],
    password: ['房间密码', '请输入 4～6 位数字', 6]
  };
  const modes = { friend: '好友对战', ai: '人机练习' };
  const firstNames = { host: '房主先手', guest: '好友先手', random: '随机先手' };
  const sixDigits = () => String(Math.floor(Math.random() * 900000 + 100000));
  const text = value => String(value ?? '').replace(/[&<>"']/g,
    c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const image = (key, fallback) => `<span class="lb-image" aria-hidden="true">
    <span>${text(fallback)}</span><img src="${text(window.assetUrl(key))}" alt="" hidden>
  </span>`;
  const art = () => `<div class="lb-art">${image('xiangqi/pieces.png', '象棋')}</div>`;
  const me = name => image('avatars/boy-shirt.jpg', [...name][0] || '我');
  const friend = () => image('avatars/girl-bow.jpg', '林');

  function paintRoomCode(canvas, code) {
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx || !window.QRCode) {
      const label = document.createElement('b');
      label.textContent = code;
      canvas.replaceWith(label);
      return;
    }
    // Only the six-digit demo room number is encoded. Never share a password.
    const qr = new window.QRCode(1, 0);
    qr.addData(code);
    qr.make();
    const size = qr.getModuleCount();
    canvas.width = canvas.height = (size + 8) * 8;
    ctx.fillStyle = 'white';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#111';
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        if (qr.isDark(y, x)) ctx.fillRect((x + 4) * 8, (y + 4) * 8, 8, 8);
      }
    }
  }

  window.renderLobby = function renderLobby(root, draft, api) {
    if (!draft.password) draft.password = sixDigits();
    const account = draft.name || '弈秋';
    const surface = document.createElement('div');
    surface.className = 'lb-surface';
    surface.innerHTML = '<div class="lb-scroll"></div>';
    root.replaceChildren(surface);
    const scroll = surface.firstElementChild;
    const find = selector => surface.querySelector(selector);
    let room, opener;
    // Keep the initials visible offline, also when a media URL returns an HTML fallback.
    surface.addEventListener('load', ({ target }) => {
      if (target.tagName === 'IMG' && target.naturalWidth) {
        target.hidden = false;
        target.previousElementSibling.hidden = true;
      }
    }, true);

    function choices(field, options) {
      return `<div class="lb-choices">${options.map(([id, label]) =>
        `<button data-lobby="choose" data-key="${field}" data-value="${id}"
          aria-pressed="${draft[field] === id}">${label}</button>`).join('')}</div>`;
    }

    function setup() {
      const ai = draft.mode === 'ai';
      find('.lb-brand').textContent = '你的功能盒 / ' + modes[draft.mode];
      find('.lb-title').textContent = ai ? '和小橘练一盘棋' : '约上好友，来局象棋';
      find('.lb-desc').textContent = ai ? '随时悔棋，卡住了就点提示' : '红方先行，将死对方就赢';
      find('.lb-thumb').style.transform = `translateX(${ai ? 100 : 0}%)`;
      surface.querySelectorAll('.lb-tabs button').forEach(button =>
        button.setAttribute('aria-pressed', button.dataset.lobby === draft.mode));
      const info = ai
        ? `<div class="lb-box lb-level">
            <div class="lb-heading">对手难度${image('avatars/cat.jpg', '橘')}</div>
            ${choices('level', [['easy','轻松'], ['medium','进阶'], ['hard','高手']])}
          </div>`
        : `<div class="lb-box lb-info">${Object.keys(fields).map(key =>
            `<button data-lobby="edit" data-key="${key}" class="lb-field">
              <span>${fields[key][0]}</span>
              <span class="lb-value">${key === 'name' ? me(draft.name) : ''}
                <span class="lb-value-${key}">${text(draft[key])}</span><i class="lb-pen"></i>
              </span>
            </button>`).join('')}</div>`;
      find('.lb-create').innerHTML = `${info}
        <div class="lb-box">
          <div class="lb-option">
            <div>先手设置<span class="lb-color">红方先行</span></div>
            ${choices('first', [['host','我先手'], ['guest', ai ? '小橘先手' : '好友先手'], ['random','随机']])}
          </div>
          <div class="lb-option">
            <div>每手用时</div>
            ${choices('seconds', [[30,'30 秒'], [60,'60 秒'], [0,'不限时']])}
          </div>
        </div>
        <div class="lb-rules">九路十行 · 红方先行
          <button data-lobby="rules">玩法规则<i></i></button>
        </div>
        <button class="lb-submit" data-lobby="create">${ai ? '开始对战' : '创建房间'}</button>
        ${ai ? '' : `<div class="lb-secondary">
          <button data-lobby="join"><i class="lb-keyboard" aria-hidden="true"></i>输入房间码加入</button>
          <button data-lobby="scan"><i class="lb-scan" aria-hidden="true"></i>扫码加入</button>
        </div>`}
        <button class="lb-records" data-lobby="history">历史棋局 ›</button>`;
    }

    function entry() {
      draft.phase = 'entry';
      room = null;
      scroll.scrollTop = 0;
      scroll.innerHTML = `<div class="lb-entry">
        <div class="lb-hero">
          <div class="lb-heading">
            <div class="lb-brand"></div>
            <button data-lobby="account" class="lb-account"><b>已</b><span>${text(account)}</span></button>
          </div>
          <div class="lb-heading lb-content">
            <div><div class="lb-title"></div><div class="lb-desc"></div></div>${art()}
          </div>
        </div>
        ${draft.resume ? '<button data-lobby="resume" class="lb-resume">继续上次练习　›</button>' : ''}
        <div class="lb-tabs"><div class="lb-thumb"></div>
          <button data-lobby="friend">好友对战</button><button data-lobby="ai">人机练习</button>
        </div>
        <div class="lb-create"></div>
      </div>`;
      setup();
    }

    function waiting() {
      draft.phase = 'waiting';
      const { guest, ready, code } = room;
      const invite = ready ? art() : `<button class="lb-qr" data-lobby="invite">
        <canvas aria-hidden="true"></canvas>放大邀请码</button>`;
      const seat = ready ? friend() : '<button class="lb-empty" data-lobby="invite" aria-label="邀请好友入座">＋</button>';
      const action = guest ? '模拟房主开局' : ready ? '开始对战' : '邀请好友';
      scroll.scrollTop = 0;
      scroll.innerHTML = `<div class="lb-wait">
        <div class="lb-ticket">
          <div><div class="lb-headline">${guest ? '好友象棋局' : text(draft.title)}</div>
            <button class="lb-code" data-lobby="copy">房间码　<b>${code}</b>
              <span>${guest ? '复制' : '复制口令'}</span>
            </button>
            ${guest ? '' : `<div class="lb-sub">密码　${text(draft.password)}</div>`}
          </div>${invite}
        </div>
        <div class="lb-members">
          <div class="lb-heading">房间成员 · ${ready ? 2 : 1} / 2</div>
          <div class="lb-pair">
            <i>VS</i>
            <div>${me(draft.name)}<div>${text(draft.name)}（我）</div>
              <span class="lb-sub">${guest ? '已准备' : '房主'}</span>
            </div>
            <div>${seat}<div>${ready ? '林间风' : '等待好友'}</div>
              <span class="lb-sub">${guest ? '房主' : ready ? '已准备' : '待加入'}</span>
            </div>
          </div>
          <div class="lb-sub">${firstNames[draft.first]} · ${draft.seconds ? '每手 ' + draft.seconds + ' 秒' : '不限时'} · 红方先行</div>
        </div>
        ${Talk.bar(true)}
        <div class="lb-sub">${!ready?'分享邀请链接，或让好友扫码加入':guest?'已入座，等待房主开局 · 本地模拟':'好友演示局 · 对手由 AI 代走'}</div>
        <button class="lb-primary" data-lobby="${ready ? 'start' : 'invite'}">${action}</button>
        <button class="lb-link" data-lobby="leave">${guest ? '退出房间' : '解散房间'}</button>
      </div>`;
      paintRoomCode(find('.lb-qr canvas'), code);
    }

    function close() {
      find('.lb-shade')?.remove();
      scroll.inert = false;
      opener?.focus({ preventScroll: true });
    }

    function sheet(title, body, submit, save, variant = '') {
      opener = document.activeElement;
      scroll.inert = true;
      const shade = document.createElement('div');
      shade.className = 'lb-shade ' + variant;
      shade.innerHTML = `<form class="lb-sheet" role="dialog" aria-modal="true" aria-label="${title}">
        <div class="lb-grip"></div>
        <div class="lb-heading"><span>${title}</span><button type="button" data-lobby="close" aria-label="关闭"><span>×</span></button></div>
        ${body}
        <button class="lb-primary" type="submit">${submit}</button>
        ${variant === 'lb-confirm' ? '<button type="button" class="lb-cancel" data-lobby="close">取消</button>' : ''}
      </form>`;
      surface.append(shade);
      const form = shade.firstElementChild;
      form.onsubmit = event => {
        event.preventDefault();
        save(form);
      };
      shade.onclick = event => { if (event.target === shade) close(); };
      shade.onkeydown = event => { if (event.key === 'Escape') close(); };
      (form.querySelector('input') || form.querySelector('button')).focus({ preventScroll: true });
    }

    function edit(key) {
      const [label, hint, length] = fields[key];
      sheet(label, `<input aria-label="${label}" maxlength="${length}" value="${text(draft[key])}"
          placeholder="${hint}" ${key === 'password' ? 'inputmode="numeric"' : ''}>
        <div class="lb-caption" role="alert">${hint}</div>`, '确定', form => {
        const value = form.querySelector('input').value.trim();
        if (!value || (key === 'password' && !/^\d{4,6}$/.test(value))) {
          const caption = find('.lb-caption');
          caption.classList.add('lb-invalid');
          caption.textContent = value ? hint : '请填写' + label;
          return;
        }
        draft[key] = value;
        close();
        setup();
        find(`[data-lobby="edit"][data-key="${key}"]`).focus({ preventScroll: true });
      }, 'lb-edit');
      find('input').select();
    }

    function join(scan) {
      const code = sixDigits();
      const intro = scan
        ? `<div class="lb-invite-tip">${art()}<div>通过好友邀请加入<div class="lb-sub">确认昵称即可，无需填写房间码和密码。</div></div></div>`
        : `<div class="lb-description">没有邀请码时，也可以手动加入</div>
          <label>房间码<span>6 位数字</span>
            <input name="code" inputmode="numeric" maxlength="6" placeholder="请输入房间码"></label>
          <label>房间密码<span>4～6 位数字</span>
            <input name="password" type="password" inputmode="numeric" maxlength="6" placeholder="请输入房间密码"></label>`;
      sheet(scan ? '好友邀请你下象棋' : '输入房间码加入', `${intro}
        <label>我的昵称<span>仅在本局内显示</span>
          <input name="nickname" maxlength="32" value="${text(draft.name)}" placeholder="填写昵称"></label>
        <div class="lb-caption" role="alert">${scan ? '本地演示已模拟扫码。' : '本地演示可使用任意符合格式的房间码和密码。'}</div>`, '加入房间', form => {
        const values = new FormData(form);
        const name = values.get('nickname').trim();
        const error = !scan && !/^\d{6}$/.test(values.get('code')) ? ['code', '请输入 6 位数字房间码']
          : !scan && !/^\d{4,6}$/.test(values.get('password')) ? ['password', '请输入 4～6 位数字密码']
          : !name ? ['nickname', '请填写我的昵称'] : null;
        if (error) {
          form.elements.namedItem(error[0]).focus();
          find('.lb-caption').classList.add('lb-invalid');
          find('.lb-caption').textContent = error[1];
          return;
        }
        draft.name = name;
        Talk.reset();
        room = { guest: true, ready: true, code: scan ? code : values.get('code') };
        close();
        waiting();
      });
    }

    function invite() {
      sheet('邀请好友', `<div class="lb-qr-box">本地演示 · 仅展示房间码<canvas aria-label="房间码 ${room.code}"></canvas>
        <div class="lb-sub">房间码 <b>${room.code}</b>　密码 <b>${text(draft.password)}</b></div></div>`,
      '模拟好友扫码加入', () => {
        room.ready = true;
        close();
        waiting();
      });
      paintRoomCode(find('.lb-qr-box canvas'), room.code);
    }

    function start() {
      const first = room?.guest && draft.first !== 'random' ? (draft.first === 'host' ? 'guest' : 'host') : draft.first;
      draft.phase = 'entry';
      api.start(first);
    }

    function create() {
      if (draft.mode === 'ai') {
        if (!draft.resume) return start();
        return sheet('开始新练习？', '<p>上次练习还没结束，开始新局会覆盖原进度。</p>', '开始新练习',
          () => { close(); start(); }, 'lb-confirm');
      }
      if (!draft.title.trim()) return edit('title');
      if (!draft.name.trim()) return edit('name');
      if (!/^\d{4,6}$/.test(draft.password)) return edit('password');
      Talk.reset();
      room = { guest: false, ready: false, code: sixDigits() };
      waiting();
    }

    async function copyRoom() {
      const phrase = room.guest ? room.code : `房间码 ${room.code}　密码 ${draft.password}`;
      try {
        await navigator.clipboard.writeText(phrase);
        api.toast(room.guest ? '房间码已复制' : '口令已复制');
      } catch {
        sheet('长按复制', `<input readonly aria-label="房间口令" value="${text(phrase)}">`, '知道了', close);
        find('input').select();
      }
    }

    surface.addEventListener('click', event => {
      const button = event.target.closest('[data-lobby]');
      if (!button || !surface.contains(button)) return;
      const { lobby, key, value } = button.dataset;
      switch (lobby) {
        case 'friend':
        case 'ai':
          if (draft.mode !== lobby) { draft.mode = lobby; setup(); }
          break;
        case 'choose':
          draft[key] = key === 'seconds' ? Number(value) : value;
          button.parentElement.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', b === button));
          break;
        case 'edit': edit(key); break;
        case 'account': api.toast('本地演示使用示例账号，可修改本局昵称'); break;
        case 'rules': api.rules(); break;
        case 'history': api.history(); break;
        case 'resume': api.resume(); break;
        case 'create': create(); break;
        case 'join':
        case 'scan': join(lobby === 'scan'); break;
        case 'copy': copyRoom(); break;
        case 'invite': invite(); break;
        case 'start': start(); break;
        case 'leave':
          sheet(room.guest ? '退出房间？' : '解散房间？',
            room.guest ? '<p>退出后，房主仍会留在房间内。</p>' : '<p>解散后，好友将无法加入这个房间。</p>',
            room.guest ? '退出房间' : '解散房间', () => {
              close();
              if (!room.guest) draft.password = sixDigits();
              entry();
            }, 'lb-confirm');
          break;
        case 'close': close(); break;
      }
    });

    if (draft.phase === 'waiting') {
      Talk.reset();
      room = { guest: false, ready: false, code: sixDigits() };
      waiting();
    } else entry();
  };
})();
