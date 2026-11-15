// 一次性原型：在现有首页比较三种数组空间布局，?variant=A/B/C；只使用内存示例。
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
  A: ['并排扩容', '代码保持在左侧，变量改为横条，输入输出按需展开。', '适合逐行讲解；代码与结果始终对照。'],
  B: ['横向讲解台', '数组横跨整屏，代码与变量移到下方讲解带。', '适合长数组与多数组对照；完整代码需要滚动。'],
  C: ['聚焦演示舞台', '数据占据主舞台，只保留当前语句和关键变量。', '适合投影与二维遍历；完整上下文按需展开。']
};
const state = createState();
const actions = { controls() {}, cancelFeedback() {} };
const client = { async request() { return state.snapshot; } };
for (const create of [createValueFormat, createVariables, createEditor, createData]) {
  Object.assign(actions, create({ state, actions, client }));
}
let variant = new URLSearchParams(location.search).get('variant') || 'A';
if (!plans[variant]) variant = 'A';
let scene = 'prefix', step = 4, timer;
const lab = document.querySelector('.lab');
const workspace = document.querySelector('.workspace');
const sourcePanel = document.querySelector('.source-panel');
const variablesPanel = document.querySelector('.variables-panel');
const dataPanel = document.querySelector('.data-panel');
const io = document.querySelector('.io-grid');
const history = document.querySelector('.history-bar');
const toolbar = document.querySelector('.toolbar');
const top = make('section', 'prototype-heading');
top.innerHTML = '<div><strong id="plan-title"></strong><span id="plan-description"></span></div><span class="prototype-badge">设计原型 · 示例数据</span>';
lab.prepend(top);
const stage = make('div', 'prototype-stage');
const context = make('div', 'prototype-context');
const statement = make('div', 'prototype-statement');
statement.innerHTML = '<span>刚执行</span><code id="statement-code"></code><button id="show-code">展开代码</button>';
const variableRibbon = make('div', 'prototype-ribbon');
const ioDrawer = make('details', 'prototype-io');
ioDrawer.append(make('summary', '', '输入 / 输出（按需展开）'), io);
workspace.append(ioDrawer, statement, variableRibbon);
const metrics = make('span', 'prototype-metrics');
document.querySelector('.data-panel .panel-head').append(metrics);
const help = make('p', 'prototype-help');
help.textContent = '蓝色 = 本步读取　橙色 = 本步写入　↓ = 下标位置';
dataPanel.append(help);
const density = make('label', 'prototype-density', '格子大小 ');
density.innerHTML += '<input id="cell-size" aria-label="格子大小" type="range" min="54" max="100" value="68">';
document.querySelector('.data-panel .panel-head').append(density);
const nav = make('nav', 'prototype-switcher');
const parking = make('div', 'prototype-parking');
parking.hidden = true;
document.body.append(parking);
nav.setAttribute('aria-label', '原型方案切换');
nav.innerHTML = '<button id="previous-plan" aria-label="上一个方案">←</button><button data-plan="A">A 并排</button><button data-plan="B">B 横向</button><button data-plan="C">C 舞台</button><button id="next-plan" aria-label="下一个方案">→</button><span>← → 切换方案</span>';
// 仅由专用原型服务器加载；生产首页不加载本模块或切换栏。
document.body.append(nav);
toolbar.querySelector('.more-menu').hidden = true;
toolbar.querySelector('.example-label').innerHTML = '<select id="prototype-scene" aria-label="演示场景"><option value="prefix">前缀和 · 双数组</option><option value="matrix">二维数组 · 遍历</option><option value="long">长数组 · 50 项</option></select>';
$('start').textContent = '重置示例';
for (const id of ['start', 'next', 'play', 'stop']) $(id).disabled = false;
$('stop').textContent = '暂停';
$('status').textContent = '示例演示';
$('connection').textContent = '内存示例，无调试会话';
$('stdin').value = '12\n3 1 4 1 5 9 2 6 5 3 5 8';
$('source').readOnly = true;
$('editor-lock').textContent = '示例代码';
$('variables-one').disabled = $('variables-two').disabled = true;
$('data-frame').hidden = true;
document.querySelector('.variable-context').hidden = true;
$('history-prev').disabled = $('history-next').disabled = false;
$('history-latest').disabled = false;
$('history-slider').disabled = false;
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
function render() {
  state.previous = step ? snapshot(step - 1) : null;
  state.snapshot = snapshot(step);
  state.lessonLoading = false;
  $('source').value = source[scene];
  actions.variables('locals', state.snapshot.variables, '—');
  actions.renderData();
  actions.renderCode();
  // 原型仅比较展示方式，隐藏会调用真实窗口 API 的设置，保留真实格子与下标渲染。
  document.querySelectorAll('.data-tools').forEach(node => node.hidden = true);
  document.querySelectorAll('.data-card > summary').forEach(summary => {
    summary.title = '点击折叠或展开此数组';
  });
  if (scene === 'matrix') {
    state.dataSettings.get('a').axes = ['i', 'j'];
    actions.renderData();
    document.querySelectorAll('.data-tools').forEach(node => node.hidden = true);
  }
  variableRibbon.replaceChildren(...state.snapshot.variables.filter(v => !v.data).map(v => {
    const chip = make('span', 'prototype-chip');
    chip.innerHTML = `<b>${v.name}</b><strong>${v.value}</strong><small>${v.name === 'j' ? '列下标' : scene === 'matrix' ? '行下标' : '当前下标'}</small>`;
    return chip;
  }));
  $('statement-code').textContent = step ? scene === 'prefix' ? 's[i+1] = s[i] + a[i];' : scene === 'matrix' ? 'a[i][j] = i * 10 + j;' : 'a[i] = a[i] * 2;' : '准备开始遍历';
  $('position').textContent = `示例第 ${step} 步 / ${limit()} 步`;
  $('history-count').textContent = `${step} / ${limit()}`;
  $('history-slider').max = limit();
  $('history-slider').value = step;
  $('stdout').textContent = scene === 'prefix' && step === 12 ? '52' : '（本步暂无输出）';
  $('next').disabled = step === limit();
  requestAnimationFrame(measure);
}
actions.render = render;
function measure() {
  const box = document.querySelector('.data-body').getBoundingClientRect();
  metrics.textContent = `画布 ${Math.round(box.width)} × ${Math.round(box.height)}`;
  const cells = [...document.querySelectorAll('.element')];
  const visible = cells.filter(cell => { const r = cell.getBoundingClientRect(); return r.left >= box.left && r.right <= box.right && r.top >= box.top && r.bottom <= box.bottom; }).length;
  $('plan-description').textContent = `${plans[variant][1]} ${plans[variant][2]} 当前完整可见 ${visible} / ${cells.length} 格。`;
}
function layout(key) {
  variant = key;
  document.body.dataset.prototypeVariant = key;
  document.body.classList.remove('code-open');
  $('show-code').textContent = '展开代码';
  parking.append(sourcePanel, variablesPanel, dataPanel, ioDrawer, statement, variableRibbon);
  workspace.replaceChildren();
  stage.replaceChildren();
  context.replaceChildren();
  if (key === 'A') {
    context.append(sourcePanel, ioDrawer);
    stage.append(variableRibbon, dataPanel);
    workspace.append(context, stage);
  } else if (key === 'B') {
    stage.append(dataPanel);
    context.append(sourcePanel, variablesPanel, ioDrawer);
    workspace.append(stage, context);
  } else {
    stage.append(statement, variableRibbon, dataPanel);
    context.append(sourcePanel, ioDrawer);
    workspace.append(stage, context);
  }
  $('plan-title').textContent = `${key} · ${plans[key][0]}`;
  document.querySelectorAll('[data-plan]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.plan === key)));
  const url = new URL(location.href);
  url.searchParams.set('variant', key);
  window.history.replaceState(null, '', url);
  render();
}
function cycle(offset) { layout('ABC'[('ABC'.indexOf(variant) + offset + 3) % 3]); }
nav.addEventListener('click', event => { if (event.target.dataset.plan) layout(event.target.dataset.plan); });
$('previous-plan').onclick = () => cycle(-1);
$('next-plan').onclick = () => cycle(1);
document.addEventListener('keydown', event => {
  if (event.target.closest('input,textarea,select,[contenteditable]')) return;
  if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') { event.preventDefault(); cycle(event.key === 'ArrowLeft' ? -1 : 1); }
});
function pause() { clearInterval(timer); timer = null; $('play').textContent = '▶ 播放'; }
function advance() { if (step < limit()) { step++; render(); } else pause(); }
$('next').onclick = advance;
$('start').onclick = () => { pause(); step = 0; render(); };
$('stop').onclick = pause;
$('play').onclick = () => {
  if (timer) { pause(); return; }
  $('play').textContent = 'Ⅱ 暂停';
  timer = setInterval(advance, Number($('speed').value));
};
$('prototype-scene').onchange = event => { pause(); scene = event.target.value; step = 4; state.dataSettings.clear(); render(); };
$('history-slider').oninput = event => { pause(); step = Number(event.target.value); render(); };
$('history-prev').onclick = () => { pause(); step = Math.max(0, step - 1); render(); };
$('history-next').onclick = advance;
$('history-latest').onclick = () => { pause(); step = limit(); render(); };
$('cell-size').oninput = event => { document.body.style.setProperty('--prototype-cell', `${event.target.value}px`); measure(); };
$('show-code').onclick = () => {
  const open = document.body.classList.toggle('code-open');
  $('show-code').textContent = open ? '收起代码' : '展开代码';
  requestAnimationFrame(measure);
};
new ResizeObserver(measure).observe(dataPanel);
layout(variant);
