import { $ } from '../shared/dom.js';

// 只管理展示状态；执行、输入和历史始终由现有模块负责。
export function createStage({ state, actions }) {
  const lab = document.querySelector('.lab');
  const workspace = document.querySelector('.workspace');
  const names = { code: '代码', variables: '变量', input: '输入', output: '输出' };
  const windows = new Map();
  let settings = null;
  let selected = 'A';
  let active = false;
  let exitedRun = null;
  let fullCode = false;
  let radius = 2;
  let top = 10;
  let followKey = '';

  function defaults() {
    const w = workspace.clientWidth, h = workspace.clientHeight, gap = 10;
    const box = (x, y, width, height) => ({ x, y, width, height, visible: true });
    const band = Math.max(200, Math.round(h / 3));
    const widths = [.40, .18, .21, .21].map(r => (w - 3 * gap) * r);
    let x = 0;
    const A = {};
    Object.keys(names).forEach((id, i) => { A[id] = box(x, h - band, widths[i], band); x += widths[i] + gap; });
    const left = Math.min(420, Math.max(340, w * .30));
    const upper = (h - 2 * gap) * .40, middle = (h - 2 * gap) * .32;
    const B = { code: box(0, 0, left, upper), variables: box(0, upper + gap, left, middle),
      input: box(0, upper + middle + 2 * gap, (left - gap) / 2, h - upper - middle - 2 * gap),
      output: box((left + gap) / 2, upper + middle + 2 * gap, (left - gap) / 2, h - upper - middle - 2 * gap) };
    const side = Math.min(330, w * .25), code = Math.min(420, w * .32), half = (h - gap) / 2;
    const C = { variables: box(0, 0, side, half), code: box(0, half + gap, code, half),
      input: box(w - side, 0, side, half), output: box(w - side, half + gap, side, half) };
    return { A: { windows: A, fill: false, data: box(0, 0, w, h - band - gap) },
      B: { windows: B, fill: false, data: box(left + gap, 0, w - left - gap, h) },
      C: { windows: C, fill: false, data: box(code + gap, 0, w - code - side - 2 * gap, h) } };
  }
  function current() {
    settings ??= defaults()[selected];
    return settings;
  }
  function geometry(element, box) {
    for (const [property, value] of Object.entries({ left: box.x, top: box.y, width: box.width, height: box.height })) element.style[property] = `${value}px`;
  }
  function paint() {
    if (!active) return;
    const settings = current();
    for (const [id, element] of windows) {
      const box = settings.windows[id];
      geometry(element, box);
      element.hidden = !box.visible;
      element.querySelector('.window-size').textContent = `${Math.round(box.width)}×${Math.round(box.height)}`;
      $(`show-${id}`).setAttribute('aria-pressed', String(box.visible));
    }
    geometry(document.querySelector('.data-panel'), settings.fill ? { x: 0, y: 0, width: workspace.clientWidth, height: workspace.clientHeight } : settings.data);
    $('stage-fill').setAttribute('aria-pressed', String(settings.fill));
    for (const id of ['A', 'B', 'C']) $(`layout-${id}`).setAttribute('aria-pressed', String(id === selected));
    actions.syncEditorScroll();
  }
  function constrain(box) {
    const w = workspace.clientWidth, h = workspace.clientHeight;
    box.width = Math.min(w, Math.max(140, box.width));
    box.height = Math.min(h, Math.max(100, box.height));
    box.x = Math.max(0, Math.min(w - box.width, box.x));
    box.y = Math.max(0, Math.min(h - box.height, box.y));
  }
  function wireWindow(id, element) {
    element.classList.add('stage-window');
    const head = element.querySelector('.panel-head');
    head.tabIndex = 0;
    head.setAttribute('aria-label', `${names[id]}窗口，方向键移动，Shift 加方向键缩放`);
    const size = document.createElement('small'); size.className = 'window-size'; head.append(size);
    const minimize = document.createElement('button'); minimize.type = 'button'; minimize.textContent = '−';
    minimize.setAttribute('aria-label', `最小化${names[id]}`);
    minimize.addEventListener('click', () => { current().windows[id].visible = false; paint(); $(`show-${id}`).focus(); }); head.append(minimize);
    element.addEventListener('pointerdown', () => { if (active) element.style.zIndex = ++top; });
    head.addEventListener('keydown', event => {
      if (!active || event.target !== head) return;
      const direction = { ArrowLeft: [-10, 0], ArrowRight: [10, 0], ArrowUp: [0, -10], ArrowDown: [0, 10] }[event.key];
      if (!direction) return;
      event.preventDefault();
      const box = current().windows[id];
      box[event.shiftKey ? 'width' : 'x'] += direction[0];
      box[event.shiftKey ? 'height' : 'y'] += direction[1];
      constrain(box); paint();
    });
    const handles = [[head, 'move']];
    for (const edge of ['right', 'bottom', 'corner']) {
      const handle = document.createElement('div'); handle.className = `window-resize resize-${edge}`;
      handle.setAttribute('aria-hidden', 'true'); element.append(handle); handles.push([handle, edge]);
    }
    for (const [handle, kind] of handles) {
      let drag = null;
      handle.addEventListener('pointerdown', event => {
        if (!active || event.button !== 0 || event.target.closest('button, select, input, summary')) return;
        event.preventDefault();
        drag = { ...current().windows[id], startX: event.clientX, startY: event.clientY };
        handle.setPointerCapture(event.pointerId); document.body.classList.add('resizing');
      });
      handle.addEventListener('pointermove', event => {
        if (!drag) return;
        const box = current().windows[id], dx = event.clientX - drag.startX, dy = event.clientY - drag.startY;
        if (kind === 'move') { box.x = drag.x + dx; box.y = drag.y + dy; }
        else {
          if (kind !== 'bottom') box.width = drag.width + dx;
          if (kind !== 'right') box.height = drag.height + dy;
        }
        constrain(box); paint();
      });
      const end = () => { drag = null; document.body.classList.remove('resizing'); };
      handle.addEventListener('pointerup', end); handle.addEventListener('pointercancel', end); handle.addEventListener('lostpointercapture', end);
    }
    windows.set(id, element);
  }
  function renderFollow() {
    const spans = state.snapshot?.execution?.spans || [];
    const last = spans.at(-1);
    const anchor = last?.endLine || last?.line || (state.snapshot?.status === 'paused' ? state.snapshot.line : null);
    const key = `${state.snapshot?.runId}:${state.snapshot?.step}:${radius}:${$('source').value}:${$('edit-highlight').textContent}:${$('line-hint').textContent}`;
    if (followKey === key) return;
    followKey = key;
    const view = $('follow-code'); view.replaceChildren();
    if (!anchor || (!last && state.snapshot?.frames?.[0]?.user === false)) { view.textContent = '当前位置没有可用的用户源码'; return; }
    // 复制同一次源码渲染的证据高亮；不通过暂停行号差猜测已执行语句。
    const sameFrame = spans.filter(span => span.frameId === last?.frameId);
    const first = Math.max(1, Math.min(anchor - radius, ...sameFrame.map(span => span.line))), end = Math.min($('source').value.split('\n').length, anchor + radius);
    for (const row of $('edit-highlight').querySelectorAll('.code-line')) {
      const line = Number(row.dataset.line);
      if (line < first || line > end) continue;
      const copy = row.cloneNode(true); copy.classList.replace('code-line', 'follow-line');
      const number = document.createElement('span'); number.className = 'follow-number'; number.textContent = `${copy.classList.contains('current') ? '➜' : copy.classList.contains('executed') ? '●' : ''} ${line}`;
      copy.prepend(number); view.append(copy);
    }
    const focus = view.querySelector(`[data-line="${Math.max(first, anchor - radius)}"]`);
    view.scrollTop = focus ? focus.offsetTop - view.offsetTop - 8 : 0;
  }
  function setFullCode(value) {
    fullCode = value; lab.classList.toggle('full-code', value);
    $('close-full-code').hidden = !value;
    if (value) { $('source').readOnly = true; $('close-full-code').focus(); }
    else if (active) $('full-code').focus();
    actions.syncEditorScroll();
  }
  async function returnToEditor() {
    if (state.starting || state.stopping || state.uncertain) return;
    if (state.liveSnapshot?.status === 'paused') await actions.stop();
    if (state.uncertain || state.liveSnapshot?.status === 'paused' || state.stopping) return;
    leaveStage(state.snapshot?.runId);
    actions.controls();
  }
  function leaveStage(runId = null) {
    const wasActive = active;
    exitedRun = runId;
    active = false;
    settings = null;
    setFullCode(false);
    lab.classList.remove('stage-mode'); $('stage-bar').hidden = true;
    for (const element of windows.values()) { element.hidden = false; element.removeAttribute('style'); }
    document.querySelector('.data-panel').removeAttribute('style');
    if (wasActive) actions.renderInput();
  }
  function syncStage() {
    const snapshot = state.snapshot;
    if (!snapshot) {
      leaveStage();
      return;
    }
    // 只有真实停止已确认才返回编辑；请求在途或失败时继续遵守执行锁。
    if (state.liveSnapshot?.status === 'stopped' && !state.stopping && !state.uncertain) {
      leaveStage(snapshot.runId);
      return;
    }
    if (!active && snapshot.runId && snapshot.runId !== exitedRun && !['compile_error', 'idle'].includes(snapshot.status)) {
      active = true; lab.classList.add('stage-mode'); $('stage-bar').hidden = false; paint();
    }
    if (active) {
      $('source').readOnly = $('stdin').readOnly = true;
      $('end-stage').disabled = state.starting || state.stopping || state.uncertain;
      renderFollow();
    }
  }
  function setupStage() {
    const bar = document.createElement('nav'); bar.id = 'stage-bar'; bar.hidden = true; bar.setAttribute('aria-label', '悬浮窗与舞台布局');
    bar.innerHTML = `<strong>演示舞台</strong>${Object.entries(names).map(([id, name]) => `<button id="show-${id}" type="button" aria-pressed="true">${name}</button>`).join('')}<button id="full-code" type="button">完整代码</button><button id="stage-reset" type="button">恢复默认编排</button><button id="stage-fill" type="button" aria-pressed="false">铺满数组舞台</button><button id="end-stage" type="button">结束演示／返回编辑</button><div class="layout-options" role="group" aria-label="舞台布局">${['A','B','C'].map((id) => `<button id="layout-${id}" type="button" aria-pressed="${id === 'A'}" title="${id}：${{A:'底部工作带',B:'左侧工具岛，数组在右',C:'四角分布'}[id]}" aria-label="布局 ${id}：${{A:'底部工作带',B:'左侧工具岛，数组在右',C:'四角分布'}[id]}"><span class="layout-icon icon-${id}" aria-hidden="true"><i></i><i></i><i></i><i></i></span>${id}</button>`).join('')}</div>`;
    workspace.before(bar);
    const code = document.createElement('section'); code.className = 'panel follow-panel';
    code.innerHTML = '<div class="panel-head"><h2>代码</h2><label>上下 <select id="follow-radius" aria-label="代码上下文行数"><option value="2">2 行</option><option value="3">3 行</option></select></label></div><pre id="follow-code" tabindex="0" aria-label="当前位置代码"></pre>';
    workspace.append(code);
    for (const [id, selector] of Object.entries({code:'.follow-panel', variables:'.variables-panel', input:'.input-panel', output:'.output-panel'})) wireWindow(id, document.querySelector(selector));
    for (const id of Object.keys(names)) $(`show-${id}`).addEventListener('click', () => { current().windows[id].visible = !current().windows[id].visible; windows.get(id).style.zIndex = ++top; paint(); });
    for (const id of ['A','B','C']) $(`layout-${id}`).addEventListener('click', () => { selected = id; settings = defaults()[selected]; paint(); });
    $('stage-reset').addEventListener('click', () => { settings = defaults()[selected]; paint(); });
    $('stage-fill').addEventListener('click', () => { current().fill = !current().fill; paint(); });
    $('full-code').addEventListener('click', () => setFullCode(true));
    $('end-stage').addEventListener('click', returnToEditor);
    $('follow-radius').addEventListener('change', () => { radius = Number($('follow-radius').value); renderFollow(); });
    const close = document.createElement('button'); close.id = 'close-full-code'; close.type = 'button'; close.textContent = '关闭完整代码'; close.hidden = true;
    document.querySelector('.source-panel .panel-head').append(close); close.addEventListener('click', () => setFullCode(false));
    document.addEventListener('keydown', event => { if (event.key === 'Escape' && fullCode) setFullCode(false); });
    window.addEventListener('resize', () => { settings = null; if (active) paint(); });
  }
  return { setupStage, syncStage, renderFollow };
}
