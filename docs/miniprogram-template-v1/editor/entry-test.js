'use strict';

// Offline simulation. The editor and revision viewer are separate authoring tools.
(() => {
  const dialog = $('entryDialog');
  const screen = $('entryScreen');
  const labels = {
    hidden: '入口已关闭', position: '当前展示位置未开放', restricted: '当前账号不满足条件',
    checking: '等待后台确认', failed: '策略获取失败', maintenance: '功能维护中',
    'load-failed': '模板加载失败', inactive: '测试已结束'
  };
  let requests = 0;
  let renders = 0;
  const loader = createTemplateLoader({
    isCurrent: () => dialog.open,
    fetchTemplate() {
      $('requestCount').textContent = ++requests;
      screen.textContent = '正在模拟加载模板…';
      let timeout;
      const promise = new Promise(resolve => {
        timeout = setTimeout(() => resolve({ spec: JSON.parse(JSON.stringify(view)), image: cover }), 700);
      });
      return { promise, abort: () => clearTimeout(timeout) };
    },
    render({ spec, image }) {
      $('renderCount').textContent = ++renders;
      render(spec, screen, image);
    },
    clear(reason) {
      screen.replaceChildren();
      add(screen, 'div', 'blank', (labels[reason] || '当前不可用') + '，未展示模板');
    }
  });
  function status() {
    if ($('decision').value !== 'live') return $('decision').value;
    if (!$('enabled').checked) return 'hidden';
    if (!$('placement').checked) return 'position';
    if (!$('audience').checked) return 'restricted';
    if ($('maintenance').checked) return 'maintenance';
    return 'visible';
  }
  const check = () => loader.apply(status());
  $('tryEntry').onclick = () => {
    requests = renders = 0;
    $('requestCount').textContent = $('renderCount').textContent = '0';
    $('enabled').checked = $('maintenance').checked = false;
    $('placement').checked = $('audience').checked = true;
    $('decision').value = 'live';
    dialog.showModal();
    check();
  };
  dialog.onchange = check;
  $('recheck').onclick = check;
  $('closeEntry').onclick = () => dialog.close();
  dialog.onclose = () => loader.stop();
})();
