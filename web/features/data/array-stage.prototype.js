// 一次性原型第二轮：开始后只保留当前语句上下几行；A 悬浮 / B 侧舱 / C 底部。
import { createState } from '../../core/state.js';
import { createData } from './data.js';
import { createVariables } from '../variables/variables.js';
import { createEditor } from '../editor/editor.js';
import { createValueFormat } from '../../shared/value-format.js';
const $ = id => document.getElementById(id);
const make = (tag, cls, text) => {
  const node = document.createElement(tag);
  node.className = cls;
  if (text) node.textContent = text;
  return node;
};
const plans = {
  A: ['悬浮讲解窗', '数据占满舞台，拖动代码窗到合适的位置。'],
  B: ['右侧讲解舱', '代码小窗与关键变量固定在右侧，数组保持完整无遮挡。'],
  C: ['底部随行窗', '代码小窗停靠底部；数组可切换聚焦，也可全部对照。']
};
let variant = new URLSearchParams(location.search).get('variant') || 'A';
if (!plans[variant]) variant = 'A';
let scene = 'prefix', step = 0, latest = 0, running = false, timer, focusArray = 'all';
const state = createState();
const actions = {controls() {}, cancelFeedback() {}};
const client = {async request() { return state.snapshot; }};
for (const create of [createValueFormat, createVariables, createEditor, createData]) {
  Object.assign(actions, create({state, actions, client}));
}
const lab = document.querySelector('.lab');
const workspace = document.querySelector('.workspace');
const sourcePanel = document.querySelector('.source-panel');
const dataPanel = document.querySelector('.data-panel');
const variablesPanel = document.querySelector('.variables-panel');
const toolbar = document.querySelector('.toolbar');
const historyBar = document.querySelector('.history-bar');
const parking = make('div', 'stage-parking');
parking.hidden = true;
document.body.append(parking);
const ioDrawer = make('details', 'stage-io');
ioDrawer.append(make('summary', '', '输入 / 输出'), document.querySelector('.io-grid'));
parking.append(ioDrawer);
const heading = make('header', 'stage-heading');
heading.innerHTML = '<div><strong id="plan-title"></strong><span id="plan-description"></span></div><span class="stage-badge">第二轮原型 · 示例数据</span>';
lab.prepend(heading);
const canvas = make('div', 'stage-canvas');
const dock = make('aside', 'stage-dock');
const ribbon = make('section', 'stage-variables');
ribbon.setAttribute('aria-label', '关键变量');
const codeWindow = make('section', 'stage-code-window');
codeWindow.setAttribute('aria-label', '当前执行代码小窗');
codeWindow.innerHTML = '<header id="code-drag"><strong>代码随行窗</strong><span id="code-location"></span><select id="context-lines" aria-label="代码上下文行数"><option value="2">上下 2 行</option><option value="3">上下 3 行</option></select></header><div id="code-context"></div><footer><span>橙色行：刚执行</span><button id="dock-corner" title="将浮窗移回右下角">归位</button></footer>';
parking.append(codeWindow, ribbon);
const prepare = make('p', 'stage-prepare', '准备好后点击“开始演示”。完整代码将收起，只留下当前执行位置附近的代码小窗。');
sourcePanel.append(prepare);
const tools = make('div', 'stage-data-tools');
tools.innerHTML = '<span id="canvas-metrics"></span><label>格子 <input id="cell-size" aria-label="格子大小" type="range" min="56" max="94" value="70"></label>';
document.querySelector('.data-panel .panel-head').append(tools);
$('data-frame').hidden = true;
const tabs = make('nav', 'stage-tabs');
tabs.setAttribute('aria-label', '选择聚焦数组');
dataPanel.insertBefore(tabs, document.querySelector('.data-body'));
const legend = make('div', 'stage-legend', '蓝色 读取　橙色 写入　↓ 下标　｜　单步和历史同步更新代码小窗');
dataPanel.append(legend);
const switcher = make('nav', 'stage-switcher');
switcher.setAttribute('aria-label', '原型方案切换');
switcher.innerHTML = '<button id="previous-plan" aria-label="上一个方案">←</button><button data-plan="A">A 悬浮窗</button><button data-plan="B">B 右侧舱</button><button data-plan="C">C 底部窗</button><button id="next-plan" aria-label="下一个方案">→</button><small>← → 切换</small>';
// 专用运行器注入本模块，正式首页没有切换栏或示例运行逻辑。
document.body.append(switcher);
toolbar.querySelector('.example-label').innerHTML = '<select id="prototype-scene" aria-label="演示场景"><option value="prefix">前缀和 · 双数组</option><option value="matrix">二维数组 · 遍历</option><option value="long">长数组 · 50 项</option></select>';
toolbar.querySelector('.more-menu').hidden = true;
$('start').textContent = '开始演示';
$('stop').textContent = '结束演示';
$('start').disabled = false;
const fullCode = make('button', 'stage-full-code', '查看完整代码');
fullCode.id = 'full-code';
toolbar.append(fullCode);
const dialog = make('dialog', 'stage-full-dialog');
dialog.innerHTML = '<header><strong>完整示例代码</strong><button id="close-full-code">返回演示</button></header><pre id="full-source"></pre>';
document.body.append(dialog);
$('source').readOnly = true;
$('editor-lock').textContent = '示例代码';
$('stdin').value = '12\n3 1 4 1 5 9 2 6 5 3 5 8';
$('connection').textContent = '内存示例';
document.querySelector('.variable-context').hidden = true;

const source = {
  prefix: '#include <iostream>\nusing namespace std;\nint main() {\n    int a[12] = {3,1,4,1,5,9,2,6,5,3,5,8}; // a：原数组\n    int s[13] = {}; // s：前缀和\n    int i = 0; // i：当前下标\n    for (i = 0; i < 12; i++) {\n        s[i+1] = s[i] + a[i];\n    }\n    cout << s[12];\n    return 0;\n}',
  matrix: '#include <iostream>\nusing namespace std;\nint main() {\n    int a[6][10] = {}; // a：二维数组\n    int i = 0; // i：行下标\n    int j = 0; // j：列下标\n    for (i = 0; i < 6; i++) {\n        for (j = 0; j < 10; j++) {\n            a[i][j] = i * 10 + j;\n        }\n    }\n    return 0;\n}',
  long: '#include <iostream>\nusing namespace std;\nint main() {\n    int a[50]; // a：长数组\n    int i = 0; // i：当前下标\n    for (i = 0; i < 50; i++) { a[i] = i % 9 + 1; }\n    for (i = 0; i < 50; i++) {\n        a[i] = a[i] * 2;\n    }\n    return 0;\n}'
};
function scalar(name, value) {
  return { id: name, name, type: 'int', frame: 0, kind: 'local', visible: true, state: 'ok', value: String(value) };
}
function array(name, values, shape) {
  return { ...scalar(name, ''), type: `int ${shape.map(n => `[${n}]`).join('')}`, data: {
    kind: shape.length === 2 ? 'matrix' : 'array', shape, lowerBounds: shape.map(() => 0), total: values.length,
    offset: 0, limit: values.length, hidden: 0, state: 'ok', elements: values.map((value, index) => ({
      index, coordinates: shape.length === 2 ? [Math.floor(index / shape[1]), index % shape[1]] : [index], state: 'ok', value: String(value)
    }))
  } };
}
function limit() { return scene === 'prefix' ? 12 : scene === 'matrix' ? 60 : 50; }
function snapshot(at) {
  const index = at - 1;
  const a = [3,1,4,1,5,9,2,6,5,3,5,8];
  const s = [0];
  for (let i = 0; i < 12; i++) s.push(i < at ? s[i] + a[i] : 0);
  const variables = scene === 'prefix' ? [scalar('i', Math.max(0, index)), array('a', a, [12]), array('s', s, [13])] :
    scene === 'matrix' ? [scalar('i', Math.floor(Math.max(0, index) / 10)), scalar('j', Math.max(0, index) % 10), array('a', Array.from({length:60}, (_, i) => i < at ? i : 0), [6,10])] :
    [scalar('i', Math.max(0, index)), array('a', Array.from({length:50}, (_, i) => (i % 9 + 1) * (i < at ? 2 : 1)), [50])];
  const coordinates = scene === 'matrix' ? [Math.floor(index / 10), index % 10] : [scene === 'prefix' ? at : index];
  return { runId: 'prototype', step: at, status: 'paused', line: scene === 'prefix' ? 8 : scene === 'matrix' ? 9 : 8,
    execution: {spans: at ? [{frameId:'f0', line:scene === 'prefix' ? 8 : scene === 'matrix' ? 9 : 8, endLine:scene === 'prefix' ? 8 : scene === 'matrix' ? 9 : 8}] : []},
    frames: [{id:'f0', level:0, function:'main', user:true}], variables,
    indexAssociations: scene === 'prefix' ? {a:['i'], s:['i']} : scene === 'long' ? {a:['i']} : {},
    arrayAccess: { reads: at && scene === 'prefix' ? [{variableId:'a', coordinates:[index]}, {variableId:'s', coordinates:[index]}] : at && scene === 'long' ? [{variableId:'a',coordinates:[index]}] : [], writes: at ? [{variableId:scene === 'prefix' ? 's' : 'a', coordinates}] : [] }
  };
}

function renderCodeWindow() {
  const lines = source[scene].split('\n');
  const current = state.snapshot.line;
  const radius = Number($('context-lines').value);
  const rows = [];
  for (let line = Math.max(1, current - radius); line <= Math.min(lines.length, current + radius); line++) {
    const row = make('div', 'stage-code-line' + (line === current ? ' current' : ''));
    row.append(make('span', 'stage-line-number', String(line)), make('code', '', lines[line - 1]));
    if (line === current) row.setAttribute('aria-current', 'step');
    rows.push(row);
  }
  $('code-context').replaceChildren(...rows);
  $('code-location').textContent = `${step ? '刚执行' : '准备执行'} · 第 ${current} 行`;
  codeWindow.querySelector('footer > span').textContent = step ? '橙色行：刚执行' : '蓝色行：准备执行';
  codeWindow.dataset.waiting = String(step === 0);
}
function render() {
  if (ribbon.contains(ioDrawer)) parking.append(ioDrawer);
  state.previous = step ? snapshot(step - 1) : null;
  state.snapshot = snapshot(step);
  state.lessonLoading = false;
  $('source').value = source[scene];
  actions.variables('locals', state.snapshot.variables, '—');
  actions.renderData();
  if (scene === 'matrix') {
    state.dataSettings.get('a').axes = ['i', 'j'];
    actions.renderData();
  }
  document.querySelectorAll('.data-tools').forEach(node => node.hidden = true);
  actions.renderCode();
  renderCodeWindow();
  ribbon.replaceChildren(make('h3', '', '关键变量'), ...state.snapshot.variables.filter(v => !v.data).map(v => {
    const item = make('div', 'stage-variable');
    item.append(make('b', '', v.name), make('strong', '', v.value), make('small', '', v.name === 'j' ? '列下标' : scene === 'matrix' ? '行下标' : '当前下标'));
    return item;
  }));
  const operation = make('div', 'stage-operation');
  operation.append(make('small', '', step ? '本步数据关系' : '开始后观察数据变化'));
  if (step) {
    const i = step - 1;
    const find = name => state.snapshot.variables.find(v => v.name === name);
    const values = scene === 'prefix' ? [`a[${i}] = ${find('a').data.elements[i].value}`, `s[${i}] = ${find('s').data.elements[i].value}`, `写入 s[${step}] = ${find('s').data.elements[step].value}`] : scene === 'matrix' ? [`行 ${Math.floor(i / 10)}，列 ${i % 10}`, `写入 a[${Math.floor(i / 10)}][${i % 10}] = ${i}`] : [`读取 a[${i}] = ${i % 9 + 1}`, `写入 a[${i}] = ${(i % 9 + 1) * 2}`];
    for (const value of values) operation.append(make('code', '', value));
  }
  ribbon.append(operation);
  const arrays = state.snapshot.variables.filter(v => v.data);
  tabs.replaceChildren(...[['all', '全部对照'], ...arrays.map(v => [v.id, `${v.name} · ${v.data.total} 项`])].map(([id, name]) => {
    const button = make('button', '', name);
    button.dataset.array = id;
    button.setAttribute('aria-pressed', String(focusArray === id));
    return button;
  }));
  filterCards();
  $('start').disabled = running;
  $('prototype-scene').disabled = running;
  for (const id of ['next', 'play', 'stop', 'history-prev', 'history-next', 'history-latest', 'history-slider']) $(id).disabled = !running;
  $('next').disabled = !running || step >= limit();
  $('history-prev').disabled = !running || step === 0;
  $('status').textContent = running ? timer ? '正在演示' : step < latest ? '历史回看' : '演示已暂停' : '准备演示';
  $('position').textContent = running ? `第 ${step} 步 · ${step ? '刚执行' : '准备执行'}第 ${state.snapshot.line} 行` : '选择课例后，点击开始演示';
  $('history-count').textContent = `${step} / ${latest}`;
  $('history-slider').max = latest;
  $('history-slider').value = step;
  $('stdout').textContent = scene === 'prefix' && step === 12 ? '52' : '（暂无输出）';
  $('full-source').textContent = source[scene];
  if (running && variant === 'A') ribbon.append(ioDrawer);
  requestAnimationFrame(measure);
}
actions.render = render;
function filterCards() {
  for (const card of document.querySelectorAll('.data-card')) {
    card.hidden = variant === 'C' && running && focusArray !== 'all' && card.dataset.variableId !== focusArray;
  }
  document.body.dataset.focused = String(variant === 'C' && focusArray !== 'all');
}
function measure() {
  const rect = document.querySelector('.data-body').getBoundingClientRect();
  $('canvas-metrics').textContent = `${Math.round(rect.width)} × ${Math.round(rect.height)}`;
}
function layout(key) {
  variant = key;
  parking.append(sourcePanel, variablesPanel, dataPanel, codeWindow, ribbon, ioDrawer);
  workspace.replaceChildren(); canvas.replaceChildren(); dock.replaceChildren();
  document.body.dataset.stageVariant = variant;
  document.body.dataset.stageMode = running ? 'running' : 'prepare';
  resetFloat();
  if (!running) {
    dock.append(dataPanel, ioDrawer);
    workspace.append(sourcePanel, dock);
  } else if (key === 'A') {
    canvas.append(ribbon, dataPanel, codeWindow);
    workspace.append(canvas);
    ribbon.append(ioDrawer);
  } else if (key === 'B') {
    canvas.append(dataPanel);
    dock.append(codeWindow, ribbon, ioDrawer);
    workspace.append(canvas, dock);
  } else {
    canvas.append(dataPanel);
    dock.append(codeWindow, ribbon, ioDrawer);
    workspace.append(canvas, dock);
  }
  $('plan-title').textContent = `${key} · ${plans[key][0]}`;
  $('plan-description').textContent = plans[key][1];
  switcher.querySelectorAll('[data-plan]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.plan === key)));
  const url = new URL(location.href);
  url.searchParams.set('variant', key);
  window.history.replaceState(null, '', url);
  render();
  // render 会重建变量条；浮窗方案的输入输出入口随变量条放置。
  if (running && key === 'A') ribbon.append(ioDrawer);
}
function pause() { clearInterval(timer); timer = null; $('play').textContent = '▶ 播放'; }
function advance() {
  if (!running) return;
  if (step < limit()) { step++; latest = Math.max(latest, step); render(); }
  if (step === limit()) { pause(); render(); }
  if (variant === 'A') ribbon.append(ioDrawer);
}
function cycle(offset) { layout('ABC'[('ABC'.indexOf(variant) + offset + 3) % 3]); }
$('start').onclick = () => { pause(); running = true; step = latest = 0; focusArray = variant === 'C' && scene === 'prefix' ? 's' : 'all'; layout(variant); };
$('stop').onclick = () => { pause(); running = false; layout(variant); };
$('next').onclick = advance;
$('play').onclick = () => {
  if (timer) { pause(); render(); return; }
  if (step === limit()) { step = 0; }
  timer = setInterval(advance, Number($('speed').value));
  $('play').textContent = 'Ⅱ 暂停'; render();
};
$('speed').onchange = () => { if (timer) { pause(); $('play').click(); } };
$('prototype-scene').onchange = event => { scene = event.target.value; step = latest = 0; focusArray = 'all'; state.dataSettings.clear(); render(); };
$('history-slider').oninput = event => { pause(); step = Number(event.target.value); render(); };
$('history-prev').onclick = () => { pause(); step = Math.max(0, step - 1); render(); };
$('history-next').onclick = () => { pause(); if (step < latest) { step++; render(); } };
$('history-latest').onclick = () => { pause(); step = latest; render(); };
$('context-lines').onchange = renderCodeWindow;
$('cell-size').oninput = event => { document.body.style.setProperty('--stage-cell', `${event.target.value}px`); };
$('previous-plan').onclick = () => cycle(-1);
$('next-plan').onclick = () => cycle(1);
switcher.onclick = event => { if (event.target.dataset.plan) layout(event.target.dataset.plan); };
tabs.onclick = event => { if (event.target.dataset.array) { focusArray = event.target.dataset.array; render(); } };
fullCode.onclick = () => dialog.showModal();
$('close-full-code').onclick = () => dialog.close();
document.addEventListener('keydown', event => {
  if (dialog.open || event.target.closest('input,textarea,select,[contenteditable]')) return;
  if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') { event.preventDefault(); cycle(event.key === 'ArrowLeft' ? -1 : 1); }
});
function resetFloat() { codeWindow.style.left = ''; codeWindow.style.top = ''; codeWindow.style.right = ''; codeWindow.style.bottom = ''; }
$('dock-corner').onclick = resetFloat;
let drag;
$('code-drag').onpointerdown = event => {
  if (variant !== 'A' || !running || event.target.closest('select,button')) return;
  const r = codeWindow.getBoundingClientRect(), base = canvas.getBoundingClientRect();
  drag = {x:event.clientX, y:event.clientY, left:r.left - base.left, top:r.top - base.top};
  event.currentTarget.setPointerCapture(event.pointerId);
};
$('code-drag').onpointermove = event => {
  if (!drag) return;
  codeWindow.style.left = `${Math.max(0, Math.min(canvas.clientWidth - codeWindow.offsetWidth, drag.left + event.clientX - drag.x))}px`;
  codeWindow.style.top = `${Math.max(0, Math.min(canvas.clientHeight - codeWindow.offsetHeight, drag.top + event.clientY - drag.y))}px`;
  codeWindow.style.right = 'auto'; codeWindow.style.bottom = 'auto';
};
$('code-drag').onpointerup = $('code-drag').onpointercancel = () => { drag = null; };
window.addEventListener('resize', resetFloat);
new ResizeObserver(measure).observe(dataPanel);
layout(variant);
