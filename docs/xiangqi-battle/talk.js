// Local-only counterpart of three-card/room-talk. Both preview panes share a room.
window.Talk = (() => {
  const waiting = [['可以开啦',6],['等我一下',24],['开局后开麦',9],['我准备好了',4],['收到',6],['马上回来',22],
    ['来啦',1],['欢迎加入',7],['都到齐了',2],['等你开局',24],['没问题',4]];
  const playing = [['好棋！',6],['让我想想',12],['将军！',9],['小心我的炮',17],['这马厉害',8],['再来一局',1],
    ['别急，慢慢下',7],['守得漂亮',2],['飞象护将',4],['能悔一步吗',22],['等我一下',24],['你先走吧',6]];
  const faces = [['点赞',6],['哈哈',1],['思考',8],['震惊',9],['得意',4],['加油',15],['佩服',18],['围观',21],['等等',22],['困了',24]];
  const messages = [];
  let draft = '', autoClose = true;
  const escape = s => s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
  function art(n = 0) {
    const key = n < 0 ? 'voice-tools' : n === 9 ? 'shocked-cat' : n >= 10 ? 'chat-faces' : 'chat';
    const columns = n < 0 ? 2 : n === 9 ? 1 : n >= 10 ? 5 : 3;
    const at = n < 0 || n === 9 ? 0 : n >= 10 ? n - 10 : n ? n - 1 : 8;
    const fallback = n < 0 ? '🎧' : n ? Array.from('😂🥰🫣😎🪙👍🍵🤔😱😅🤫🧐🏳😭🔥👑😵🙏⏰😤🍿✋😜😴')[n-1] : '💬';
    const url = window.assetUrl('three-card/' + key + '.png');
    return `<span class="tb-art" aria-hidden="true"><span>${fallback}</span>${url ?
      `<img hidden alt="" src="${url}" style="width:${100*columns}%;height:${columns>2?300:100}%;left:${-100*(at%columns)}%;top:${-100*Math.floor(at/columns)}%">` : ''}</span>`;
  }
  document.addEventListener('load', ({target}) => {
    if (target.matches?.('.tb-art img') && target.naturalWidth) {
      target.previousElementSibling.hidden = true;
      target.hidden = false;
    }
  }, true);
  const avatar = () => `<span class="tb-face" aria-hidden="true" style="background-image:url('${window.assetUrl('avatars/boy-shirt.jpg')}')"></span>`;
  const words = ([text,icon]) => (icon ? art(icon) : '') + '<span>' + escape(text) + '</span>';
  function preview(lobby) {
    const last = messages.at(-1);
    return last ? avatar() + (lobby ? '<b>我</b>' : '') + words(last) : '<span class="tb-placeholder">和棋友聊两句…</span>';
  }
  function bar(lobby = false) {
    const quick = '<button data-talk="quick" aria-label="速发快捷语和表情"><span><i></i>速发</span></button>';
    const token = (id,label,n) => `<button data-talk="${id}" class="tb-token"><span>${art(n)}</span><b>${label}</b></button>`;
    const ticker = `<button data-talk="chat" class="tb-ticker" aria-live="polite">${preview(lobby)}</button>`;
    if (!lobby) return `<div class="tb-bar tb-table">${token('voice','语音',-1)}${ticker}${quick}${token('chat','聊天',0)}</div>`;
    return `<div class="tb-bar tb-lobby"><div>
      <button class="tb-title" data-talk="chat">${art()}房间聊天<i></i></button>
      <button data-talk="compose"><i class="tb-key"></i><span>${draft?'续写':'聊两句'}</span></button>${quick}
    </div>${ticker}</div>`;
  }
  function refresh() {
    document.querySelectorAll('.tb-ticker').forEach(b => b.innerHTML = preview(!!b.closest('.tb-lobby')));
    document.querySelectorAll('.tb-bar [data-talk=compose] span').forEach(b => b.textContent = draft?'续写':'聊两句');
    document.querySelectorAll('.tb-feed').forEach(feed => {
      feed.innerHTML = messages.length ? messages.map(m => `<div class="tb-post">${avatar()}<div>${words(m)}</div></div>`).join('')
        : `<div class="tb-empty">${art()}和棋友打个招呼吧<small>本地演示 · 消息仅保存在当前页面</small></div>`;
      feed.scrollTop = feed.scrollHeight;
    });
  }
  function close(root) {
    const mask = root.querySelector('.tb-mask');
    if (!mask) return false;
    mask.observer?.disconnect();
    mask.remove();
    mask.trigger?.focus({preventScroll:true});
    return true;
  }
  function reset() {
    document.querySelectorAll('.board-game').forEach(close);
    draft = '';
    messages.length = 0;
    refresh();
  }
  function open(root, action) {
    close(root);
    const lobby = !!root.querySelector('.lobby:not([hidden]) .tb-lobby');
    const phrases = lobby ? waiting : playing;
    const mask = document.createElement('div');
    mask.className = 'tb-mask';
    mask.trigger = document.activeElement;
    root.append(mask);
    const find = s => mask.querySelector(s);
    mask.onkeydown = e => { if (e.key === 'Escape') { e.stopPropagation(); close(root); } };
    const options = (list,limit) => list.slice(0,limit).map((m,i) =>
      `<button data-${list===faces?'face':'phrase'}="${i}">${words(m)}</button>`).join('');
    function send(message) {
      messages.push(message);
      if (messages.length > 80) messages.shift();
      refresh();
      if (autoClose || action === 'quick') close(root);
    }
    mask.onclick = e => {
      if (e.target === mask) return close(root);
      const button = e.target.closest('button');
      if (!button) return;
      const d = button.dataset;
      if ('close' in d) close(root);
      if ('more' in d) open(root, 'chat');
      if ('phrase' in d) send(phrases[d.phrase]);
      if ('face' in d) send(faces[d.face]);
      if ('auto' in d) button.setAttribute('aria-checked',autoClose = !autoClose);
      if ('tab' in d) {
        const selected = button.getAttribute('aria-expanded') !== 'true';
        mask.querySelectorAll('[data-tab]').forEach(b => b.setAttribute('aria-expanded',selected && b===button));
        const choices = find('.tb-options');
        choices.hidden = !selected;
        choices.classList.toggle('tb-faces',d.tab==='faces');
        choices.innerHTML = selected ? options(d.tab==='faces'?faces:phrases) : '';
      }
    };
    if (action === 'voice') {
      mask.innerHTML = '<div class="tb-voice" role="dialog" aria-label="房间语音">本地演示未接入房间语音<button data-close>知道了</button></div>';
    } else if (action === 'quick') {
      mask.classList.add('tb-clear');
      mask.innerHTML = `<div class="tb-dock" role="dialog" aria-label="速发">
        <div>${options(phrases,4)}</div><div class="tb-faces">${options(faces,4)}</div>
        <button data-more>打开聊天 ›</button></div>`;
      const dock = find('.tb-dock');
      const quick = root.querySelector((lobby?'.tb-lobby':'.tb-table')+' [data-talk=quick]');
      const area = root.getBoundingClientRect(), key = quick.getBoundingClientRect();
      const scale = area.width / root.clientWidth || 1;
      const x = (key.left+key.width/2-area.left)/scale;
      const left = Math.max(8, Math.min(root.clientWidth - dock.offsetWidth - 10, x - dock.offsetWidth/2));
      const top = (key.top-area.top)/scale - dock.offsetHeight - 6;
      dock.style.left = left+'px';
      dock.style.top = (top>0 ? top : (key.bottom-area.top)/scale+6)+'px';
      dock.style.setProperty('--tip', (x-left)+'px');
      dock.classList.toggle('tb-below', top<=0);
    } else {
      mask.innerHTML = `<div class="tb-panel" role="dialog" aria-label="${lobby?'房间':'对局'}聊天">
        <div class="tb-head">
          <div><b>${art()}${lobby?'房间':'对局'}聊天 <small></small></b><span class="tb-turn"></span></div>
          <button data-close class="tb-back">回棋盘 ›</button>
          <button class="tb-peek">按住看${lobby?'座位':'棋'}</button>
          <button class="tb-close" data-close aria-label="收起聊天">×</button>
        </div>
        <div class="tb-feed" aria-live="polite"></div>
        <div class="tb-tabs"><button data-tab="quick" aria-expanded="false"><i></i>快捷语</button>
          <button data-tab="faces" aria-expanded="false">表情</button>
          <button data-auto role="checkbox" aria-checked="${autoClose}">发后收起</button></div>
        <div class="tb-options" hidden></div>
        <form><label><i class="tb-key"></i><input maxlength="80" aria-label="聊天内容" placeholder="和棋友聊两句…" autocomplete="off"></label>
          <button class="tb-send" type="submit">发送</button></form>
      </div>`;
      const sync = () => {
        const mine = !lobby && !!root.querySelector('.player.active .turn');
        const empty = !!root.querySelector('.lb-empty');
        const seconds = root.querySelector('.player.active [data-left]')?.textContent || '';
        find('.tb-head').classList.toggle('tb-mine',mine);
        find('.tb-back').hidden = !mine;
        find('.tb-head small').textContent = lobby && empty ? '1人':'2人';
        find('.tb-turn').textContent = lobby ? (empty?'等待好友加入':'可以开局了') :
          (mine?'轮到你走棋':'棋友思考中')+(seconds?' · '+seconds:'');
      };
      sync();
      mask.observer = new MutationObserver(sync);
      mask.observer.observe(root.querySelector(lobby?'.lobby':'.game-view'),{subtree:true,childList:true});
      const peek = find('.tb-peek');
      peek.onpointerdown = e => { peek.setPointerCapture(e.pointerId); mask.classList.add('tb-glance'); };
      peek.onlostpointercapture = () => mask.classList.remove('tb-glance');
      const input = find('input');
      input.value = draft;
      input.oninput = () => {
        draft = input.value;
        find('.tb-send').disabled = !draft.trim();
        document.querySelectorAll('.tb-bar [data-talk=compose] span').forEach(b => b.textContent=draft?'续写':'聊两句');
      };
      input.oninput();
      find('form').onsubmit = event => {
        event.preventDefault();
        const value = input.value.trim();
        if (!value) return;
        input.value = '';
        input.oninput();
        send([value]);
      };
      refresh();
    }
    (find('input') || find('button')).focus({preventScroll:true});
  }
  return { bar, open, close, reset };
})();
