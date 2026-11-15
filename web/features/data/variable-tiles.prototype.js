// 第五轮一次性原型：固定第1版均衡工作台，仅比较三种变量格子。
import { createState } from '../../core/state.js';
import { createData } from './data.js';
import { createVariables } from '../variables/variables.js';
import { createEditor } from '../editor/editor.js';
import { createValueFormat } from '../../shared/value-format.js';
const $ = id => document.getElementById(id);
const make = (tag, cls, text) => {
  const node = document.createElement(tag); node.className = cls;
  if (text) node.textContent = text;
  return node;
};
const plans = {
  A:['底部工作带', '四窗底部排齐，上方完整展示数组。'],
  B:['左侧工具岛', '辅助窗在左，数组演示在右。'],
  C:['四角分布', '四窗散落四周，中部聚焦数据。']
};
const versions={1:['等大格子','变量与数组使用相同格子语言，按窗口宽度换行。'],2:['连续格带','变量像数组元素一样横向连续排列。'],3:['焦点大格','点击变量放大，其他变量保留小格。']};
let version=new URLSearchParams(location.search).get('version')||'1';
if(!versions[version])version='1';
let variant = new URLSearchParams(location.search).get('layout') || 'A';
if (!plans[variant]) variant = 'A';
let scene='variables', step=0, latest=0, running=false, timer, z=10;
let focusedVariable=null;
const state=createState(), actions={controls(){},cancelFeedback(){}}, client={async request(){return state.snapshot;}};
for (const create of [createValueFormat,createVariables,createEditor,createData]) Object.assign(actions,create({state,actions,client}));
const lab=document.querySelector('.lab'), workspace=document.querySelector('.workspace'), toolbar=document.querySelector('.toolbar');
const sourcePanel=document.querySelector('.source-panel'), dataPanel=document.querySelector('.data-panel');
const inputPanel=document.querySelector('.input-panel'), outputPanel=document.querySelector('.output-panel');
const parking=make('div','floating-parking'); parking.hidden=true; document.body.append(parking);
parking.append(document.querySelector('.variables-panel'));
const preparation=make('div','floating-preparation'); preparation.append(sourcePanel);
const prepIO=make('div','floating-prep-io'); prepIO.append(inputPanel,outputPanel); preparation.append(prepIO);
parking.append(preparation);
const heading=make('header','floating-heading');
heading.innerHTML='<div><strong id="plan-title"></strong><span id="plan-description"></span></div><span>第五轮原型 · 变量格子</span>';
lab.prepend(heading);
const windowBar=make('nav','floating-window-bar');
windowBar.setAttribute('aria-label','悬浮窗管理');
windowBar.innerHTML='<span>悬浮窗</span><button data-toggle="code">代码</button><button data-toggle="variables">变量</button><button data-toggle="input">输入</button><button data-toggle="output">输出</button><button id="fill-stage" aria-pressed="false">铺满数组舞台</button><button id="reset-windows">恢复默认编排</button><small>拖标题移动 · 拖边角缩放 · 点击置顶</small>';
lab.insertBefore(windowBar,workspace);
const switcher=make('nav','floating-switcher');
switcher.setAttribute('aria-label','原型方案切换');
switcher.innerHTML='<button id="previous-plan" aria-label="上一版原型">←</button><button data-version="1">1 等大格子</button><button data-version="2">2 连续格带</button><button data-version="3">3 焦点大格</button><button id="next-plan" aria-label="下一版原型">→</button>';
document.body.append(switcher);
const layoutIcons=make('nav','layout-icons');
layoutIcons.setAttribute('aria-label','演示布局快速切换');
for(const [key,title] of Object.entries(plans)) {
  const button=make('button','layout-icon');
  button.dataset.layout=key;button.title=`${key} · ${title[0]}：${title[1]}`;
  button.setAttribute('aria-label',button.title);
  button.innerHTML=`<span class="layout-glyph glyph-${key}" aria-hidden="true"><i></i><i></i><i></i><i></i></span><b>${key}</b>`;
  layoutIcons.append(button);
}
const activeLayout=make('span','active-layout');activeLayout.id='active-layout';activeLayout.setAttribute('aria-live','polite');
windowBar.append(activeLayout);
function mountLayoutIcons() {windowBar.append(layoutIcons);}
layoutIcons.onclick=event=>{const button=event.target.closest('[data-layout]');if(button&&!button.disabled)layout(button.dataset.layout);};
function switchVersion(offset) {version=String((Number(version)-1+offset+3)%3+1);layout(variant);}
toolbar.querySelector('.example-label').innerHTML='<select id="prototype-scene" aria-label="演示场景"><option value="variables">变量与数组 · 求和</option><option value="prefix">前缀和 · 双数组</option><option value="matrix">二维数组 · 遍历</option><option value="long">长数组 · 50 项</option></select>';
toolbar.querySelector('.more-menu').hidden=true;
$('data-frame').hidden=true;
$('start').textContent='开始演示'; $('stop').textContent='结束演示';
$('source').readOnly=true; $('editor-lock').textContent='示例代码';
$('stdin').value='12\n3 1 4 1 5 9 2 6 5 3 5 8';
$('stdin').readOnly=true;
$('input-hint').textContent='示例输入';
const fullButton=make('button','floating-full','完整代码'); fullButton.id='full-code';toolbar.append(fullButton);
const dialog=make('dialog','floating-dialog');
dialog.innerHTML='<header><strong>完整示例代码</strong><button id="close-full-code">返回演示</button></header><pre id="full-source"></pre>';
document.body.append(dialog);
const tools=make('div','floating-data-tools');
tools.innerHTML='<span id="canvas-metrics"></span><label>格子 <input id="cell-size" aria-label="格子大小" type="range" min="54" max="94" value="66"></label>';
document.querySelector('.data-panel .panel-head').append(tools);
const legend=make('div','floating-legend','蓝色 读取　橙色 写入　↓ 下标　｜　数组画布可滚动，浮窗位置不随单步变化');
dataPanel.append(legend);
const windows=new Map(), layouts=new Map();
function createWindow(id,title,body) {
  const win=make('section',`floating-window floating-${id}`); win.dataset.window=id; win.setAttribute('aria-label',`${title}悬浮窗`);
  const head=make('header','floating-title');head.tabIndex=0;
  head.setAttribute('aria-label',`移动${title}窗，方向键移动，Shift 加方向键缩放`);
  head.innerHTML=`<strong>${title}</strong><span class="floating-size"></span><button class="floating-minimize" aria-label="最小化${title}窗">−</button>`;
  const content=make('div','floating-content');content.append(body);
  win.append(head,content);
  for(const edge of ['e','s','se']) {
    const handle=make('div',`floating-resize floating-resize-${edge}`);handle.dataset.edge=edge;
    handle.setAttribute('aria-hidden','true');win.append(handle);
  }
  parking.append(win);windows.set(id,win);return win;
}
const codeBody=make('div','floating-code-body');
codeBody.innerHTML='<div class="floating-code-tools"><span id="code-location"></span><select id="context-lines" aria-label="代码上下文行数"><option value="2">上下 2 行</option><option value="3">上下 3 行</option></select></div><div id="code-context"></div>';
createWindow('code','代码',codeBody);
const variableBody=make('div','floating-variable-body');variableBody.id='floating-values';
createWindow('variables','变量',variableBody);
createWindow('input','输入',inputPanel);
createWindow('output','输出',outputPanel);
// 准备阶段仍在原位展示输入输出；运行后移入各自的独立窗。
prepIO.append(inputPanel,outputPanel);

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
source.variables='#include <iostream>\nusing namespace std;\nint main() {\n    int a[8] = {3,1,4,1,5,9,2,6}; // a：原数组\n    int n = 8; // n：元素个数\n    int i = 0; // i：当前下标\n    int s = 0; // s：累加和\n    int mx = 0; // mx：当前最大值\n    int x = 0; // x：本轮读取值\n    for (i = 0; i < n; i++) {\n        x = a[i];\n        s += x;\n        if (x > mx) {\n            mx = x;\n        }\n    }\n    cout << s << endl << mx;\n    return 0;\n}';
function variableSnapshot(at) {
  const a=[3,1,4,1,5,9,2,6],done=a.slice(0,at),i=Math.max(0,at-1),before=a.slice(0,Math.max(0,at-1));
  const line=at===0?10:done.at(-1)>Math.max(0,...before)?14:12;
  return {runId:'variable-tiles',step:at,status:'paused',line,
    execution:{spans:at?[{frameId:'f0',line:11,endLine:line}]:[]},
    frames:[{id:'f0',level:0,function:'main',user:true}],
    variables:[scalar('i',i),scalar('n',8),scalar('s',done.reduce((s,x)=>s+x,0)),scalar('mx',Math.max(0,...done)),scalar('x',at?a[i]:0),array('a',a,[8])],
    indexAssociations:{a:['i']},arrayAccess:{reads:at?[{variableId:'a',coordinates:[i]}]:[],writes:[]}};
}
function limit() { return scene === 'variables' ? 8 : scene === 'prefix' ? 12 : scene === 'matrix' ? 60 : 50; }
function snapshot(at) {
  if(scene==='variables')return variableSnapshot(at);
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

function baseDefaults() {
  const w=workspace.clientWidth,h=workspace.clientHeight,g=10;
  if(w<700) {
    const col=(w-g)/2,codeH=196,smallH=160;
    return {data:[0,0,w,230],code:{x:0,y:240,w,h:codeH},variables:{x:0,y:446,w:col,h:smallH},input:{x:col+g,y:446,w:col,h:smallH},output:{x:0,y:616,w,h:140}};
  }
  if(variant==='A') {
    const bottom=Math.min(250,Math.max(218,h*.34)),cw=Math.round(w*.4),vw=Math.round(w*.18),iw=Math.round((w-cw-vw-3*g)/2),y=h-bottom;
    return {data:[0,0,w,y-g],code:{x:0,y,w:cw,h:bottom},variables:{x:cw+g,y,w:vw,h:bottom},input:{x:cw+vw+2*g,y,w:iw,h:bottom},output:{x:cw+vw+iw+3*g,y,w:w-cw-vw-iw-3*g,h:bottom}};
  }
  if(variant==='B') {
    const side=Math.min(420,Math.max(340,w*.3)),x=0,ch=Math.min(225,Math.round(h*.34)),vh=190,y=ch+vh+2*g;
    return {data:[side+g,0,w-side-g,h],code:{x,y:0,w:side,h:ch},variables:{x,y:ch+g,w:side,h:vh},input:{x,y,w:(side-g)/2,h:h-y},output:{x:x+(side+g)/2,y,w:(side-g)/2,h:h-y}};
  }
  const left=Math.round(w*.19),right=Math.round(w*.2),cw=Math.round(w*.43),ch=224;
  return {data:[left+g,0,w-left-right-2*g,h-ch-g],code:{x:0,y:h-ch,w:cw,h:ch},variables:{x:0,y:0,w:left,h:Math.min(252,h-ch-g)},input:{x:w-right,y:0,w:right,h:200},output:{x:w-right,y:h-200,w:right,h:200}};
}
function defaults() {return baseDefaults();}
function memoryKey(){return `${version}:${variant}`;}
function geometry() { if(!layouts.has(memoryKey())) layouts.set(memoryKey(),defaults());return layouts.get(memoryKey()); }
function applyGeometry() {
  if(!running)return;
  const layout=geometry();
  const [x,y,w,h]=layout.fill?[0,0,workspace.clientWidth,workspace.clientWidth<700?230:workspace.clientHeight]:layout.data;
  Object.assign(dataPanel.style,{left:`${x}px`,top:`${y}px`,width:`${w}px`,height:`${h}px`});
  $('fill-stage').setAttribute('aria-pressed',String(Boolean(layout.fill)));
  for(const [id,win] of windows) {
    const r=layout[id];
    Object.assign(win.style,{left:`${r.x}px`,top:`${r.y}px`,width:`${r.w}px`,height:`${r.h}px`});
    win.hidden=Boolean(r.hidden);
    win.querySelector('.floating-size').textContent=`${Math.round(r.w)} × ${Math.round(r.h)}`;
    const button=windowBar.querySelector(`[data-toggle="${id}"]`);
    button.setAttribute('aria-pressed',String(!r.hidden));
    button.title=r.hidden?'恢复显示':'最小化窗口';
  }
}
function variableTile(variable,previous,{hero=false}={}) {
  const changed=Boolean(previous&&variable.state==='ok'&&previous.value!==variable.value);
  const tile=make('button','variable-tile'+(changed?' tile-changed':'')+(hero?' tile-hero':''));
  tile.type='button';tile.dataset.variable=variable.id;
  tile.setAttribute('aria-label',`${variable.name}，当前值 ${actions.valueText(variable)}${changed?'，上一步 '+actions.valueText(previous):''}`);
  tile.title=`${variable.name} · ${variable.type}${previous?' · 上一步 '+actions.valueText(previous):''}`;
  if(version==='3')tile.setAttribute('aria-pressed',String(focusedVariable===variable.id));
  tile.append(make('strong','tile-value',actions.valueText(variable)),make('span','tile-name',variable.name));
  if(hero||changed)tile.append(make('small','tile-before',previous?`上一步 ${actions.valueText(previous)}`:'初始值'));
  tile.onclick=()=>{if(version==='3'){focusedVariable=variable.id;renderVariableTiles();}};
  return tile;
}
function renderVariableTiles() {
  const scrollLeft=variableBody.querySelector('.variable-tile-grid')?.scrollLeft||0;
  const scrollTop=variableBody.parentElement.scrollTop;
  const scalars=state.snapshot.variables.filter(v=>!v.data),arrays=state.snapshot.variables.filter(v=>v.data);
  const previous=new Map((state.previous?.variables||[]).map(v=>[v.id,v]));
  if(!scalars.some(v=>v.id===focusedVariable))focusedVariable=scalars.find(v=>v.name==='s')?.id||scalars[0]?.id;
  variableBody.replaceChildren();
  const heading=make('div','tile-scope');
  heading.append(make('span','','main · 当前调用'),make('small','',`${scalars.length} 个变量`));
  variableBody.append(heading);
  const grid=make('div','variable-tile-grid');
  grid.setAttribute('aria-label','变量数值格子');
  if(version==='3') {
    const selected=scalars.find(v=>v.id===focusedVariable);
    if(selected)variableBody.append(variableTile(selected,previous.get(selected.id),{hero:true}));
    for(const v of scalars)grid.append(variableTile(v,previous.get(v.id)));
  } else for(const v of scalars)grid.append(variableTile(v,previous.get(v.id)));
  variableBody.append(grid);
  if(version==='2') {
    const controls=make('div','tile-strip-controls');
    const prev=make('button','','‹'),next=make('button','','›');
    prev.setAttribute('aria-label','向左查看变量');next.setAttribute('aria-label','向右查看变量');
    prev.onclick=()=>grid.scrollBy({left:-140});next.onclick=()=>grid.scrollBy({left:140});
    controls.append(prev,make('small','','横向查看全部变量'),next);variableBody.append(controls);
    const changes=make('div','tile-change-list');
    changes.append(make('small','','本步变化'));
    const changed=scalars.filter(v=>previous.has(v.id)&&previous.get(v.id).value!==v.value);
    for(const v of changed)changes.append(make('code','',`${v.name}：${previous.get(v.id).value} → ${v.value}`));
    if(!changed.length)changes.append(make('span','','本步数值未变化'));
    variableBody.append(changes);
  }
  if(arrays.length) {
    const links=make('div','tile-array-links');
    for(const v of arrays) {
      const button=make('button','',`${v.name} [${v.data.total}] · 定位数组`);
      button.onclick=()=>{const card=[...document.querySelectorAll('.data-card')].find(n=>n.dataset.variableId===v.id);if(card){card.open=true;card.scrollIntoView({block:'nearest',inline:'nearest'});}};
      links.append(button);
    }
    variableBody.append(links);
  }
  grid.scrollLeft=scrollLeft;
  variableBody.parentElement.scrollTop=scrollTop;
}
function render() {
  state.previous=step?snapshot(step-1):null;state.snapshot=snapshot(step);state.lessonLoading=false;
  $('source').value=source[scene];
  actions.variables('locals',state.snapshot.variables,'—');actions.renderData();
  if(scene==='matrix') {state.dataSettings.get('a').axes=['i','j'];actions.renderData();}
  document.querySelectorAll('.data-tools').forEach(n=>n.hidden=true);
  actions.renderCode();
  const lines=source[scene].split('\n'),current=state.snapshot.line,radius=Number($('context-lines').value),rows=[];
  for(let line=Math.max(1,current-radius);line<=Math.min(lines.length,current+radius);line++) {
    const row=make('div','floating-code-line'+(line===current?' current':''));
    row.append(make('span','',String(line)),make('code','',lines[line-1]));
    if(line===current)row.setAttribute('aria-current','step');rows.push(row);
  }
  $('code-context').replaceChildren(...rows);
  $('code-location').textContent=`${step?'刚执行':'准备执行'} · 第 ${current} 行`;
  renderVariableTiles();
  $('stdout').textContent=scene==='variables'&&step===8?'31\n9\n':scene==='prefix'&&step===12?'52\n':'（本步暂无输出）';
  $('stdin').value=scene==='prefix'?'12\n3 1 4 1 5 9 2 6 5 3 5 8':scene==='matrix'?'（此课例无需输入）':'（此课例无需输入）';
  $('full-source').textContent=source[scene];
  $('start').disabled=running;$('prototype-scene').disabled=running;
  for(const id of ['next','play','stop','history-prev','history-next','history-latest','history-slider'])$(id).disabled=!running;
  $('next').disabled=!running||step===limit();
  $('history-prev').disabled=!running||step===0;$('history-next').disabled=!running||step===latest;
  $('history-count').textContent=`${step} / ${latest}`;$('history-slider').max=latest;$('history-slider').value=step;
  $('status').textContent=running?timer?'正在播放':step<latest?'历史回看':'演示已暂停':'准备演示';
  $('position').textContent=running?`第 ${step} 步 · 窗体位置已保留`:'点击开始，进入四窗演示舞台';
}
actions.render=render;
function layout(key) {
  variant=key;
  parking.append(dataPanel,preparation,...windows.values());workspace.replaceChildren();
  document.body.dataset.floatingVariant=variant;document.body.dataset.floatingMode=running?'running':'prepare';
  dataPanel.removeAttribute('style');
  if(running) {
    windows.get('input').querySelector('.floating-content').append(inputPanel);
    windows.get('output').querySelector('.floating-content').append(outputPanel);
    workspace.append(dataPanel,...windows.values());
  } else {
    prepIO.append(inputPanel,outputPanel);workspace.append(preparation,dataPanel);
  }
  windowBar.querySelectorAll('button').forEach(button=>button.disabled=!running);
  $('plan-title').textContent=`${version} · ${versions[version][0]}`;$('plan-description').textContent=versions[version][1];
  document.body.dataset.prototypeVersion='1';
  document.body.dataset.variableVersion=version;
  $('active-layout').textContent=`${key} · ${plans[key][0]}`;
  mountLayoutIcons();
  switcher.querySelectorAll('[data-version]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.version===version)));
  layoutIcons.querySelectorAll('[data-layout]').forEach(b=>{b.setAttribute('aria-pressed',String(b.dataset.layout===key));b.disabled=!running;});
  const url=new URL(location.href);url.searchParams.delete('variant');url.searchParams.set('layout',key);url.searchParams.set('version',version);window.history.replaceState(null,'',url);
  render();applyGeometry();
}
function pause(){clearInterval(timer);timer=null;$('play').textContent='▶ 播放';}
function advance(){if(!running)return;if(step<limit()){step++;latest=Math.max(latest,step);}if(step===limit())pause();render();}
function cycle(n){layout('ABC'[('ABC'.indexOf(variant)+n+3)%3]);}
$('start').onclick=()=>{pause();running=true;step=latest=0;layout(variant);};
$('stop').onclick=()=>{pause();running=false;layout(variant);};
$('next').onclick=advance;
$('play').onclick=()=>{if(timer){pause();render();return;}if(step===limit())step=0;timer=setInterval(advance,Number($('speed').value));$('play').textContent='Ⅱ 暂停';render();};
$('speed').onchange=()=>{if(timer){pause();$('play').click();}};
$('prototype-scene').onchange=e=>{scene=e.target.value;focusedVariable=null;step=latest=0;state.dataSettings.clear();render();};
$('history-slider').oninput=e=>{pause();step=Number(e.target.value);render();};
$('history-prev').onclick=()=>{pause();step=Math.max(0,step-1);render();};
$('history-next').onclick=()=>{pause();step=Math.min(latest,step+1);render();};
$('history-latest').onclick=()=>{pause();step=latest;render();};
$('context-lines').onchange=render;
$('cell-size').oninput=e=>document.body.style.setProperty('--floating-cell',`${e.target.value}px`);
$('full-code').onclick=()=>dialog.showModal();$('close-full-code').onclick=()=>dialog.close();
$('previous-plan').onclick=()=>switchVersion(-1);$('next-plan').onclick=()=>switchVersion(1);
switcher.onclick=e=>{if(e.target.dataset.version){version=e.target.dataset.version;layout(variant);}};
$('reset-windows').onclick=()=>{layouts.set(memoryKey(),defaults());applyGeometry();};
$('fill-stage').onclick=()=>{geometry().fill=!geometry().fill;applyGeometry();};
windowBar.onclick=e=>{const id=e.target.dataset.toggle;if(id){geometry()[id].hidden=!geometry()[id].hidden;applyGeometry();if(!geometry()[id].hidden)windows.get(id).style.zIndex=++z;}};
function constrain(r) {
  const maxW=workspace.clientWidth,maxH=maxW<700?756:workspace.clientHeight;
  r.w=Math.max(Math.min(170,maxW),Math.min(r.w,maxW));r.h=Math.max(100,Math.min(r.h,maxH));
  r.x=Math.max(0,Math.min(r.x,maxW-r.w));r.y=Math.max(0,Math.min(r.y,maxH-r.h));
}
for(const [id,win] of windows) {
  let drag;
  win.addEventListener('pointerdown',()=>win.style.zIndex=++z);
  win.querySelector('.floating-minimize').onclick=()=>{geometry()[id].hidden=true;applyGeometry();};
  win.addEventListener('pointerdown',event=>{
    const handle=event.target.closest('.floating-resize'),head=event.target.closest('.floating-title');
    if(!running||(!handle&&!head)||event.target.closest('button,select'))return;
    drag={x:event.clientX,y:event.clientY,r:{...geometry()[id]},edge:handle?.dataset.edge};
    win.setPointerCapture(event.pointerId);event.preventDefault();
  });
  win.addEventListener('pointermove',event=>{
    if(!drag)return;const dx=event.clientX-drag.x,dy=event.clientY-drag.y,r=geometry()[id];
    if(drag.edge){if(drag.edge.includes('e'))r.w=drag.r.w+dx;if(drag.edge.includes('s'))r.h=drag.r.h+dy;}
    else{r.x=drag.r.x+dx;r.y=drag.r.y+dy;}
    constrain(r);applyGeometry();
  });
  win.addEventListener('pointerup',()=>drag=null);win.addEventListener('pointercancel',()=>drag=null);
  win.querySelector('.floating-title').onkeydown=event=>{
    if(event.target.closest('button')||!event.key.startsWith('Arrow'))return;
    event.preventDefault();event.stopPropagation();const r=geometry()[id],n=event.altKey?1:10;
    if(event.shiftKey){if(event.key==='ArrowRight')r.w+=n;if(event.key==='ArrowLeft')r.w-=n;if(event.key==='ArrowDown')r.h+=n;if(event.key==='ArrowUp')r.h-=n;}
    else{if(event.key==='ArrowRight')r.x+=n;if(event.key==='ArrowLeft')r.x-=n;if(event.key==='ArrowDown')r.y+=n;if(event.key==='ArrowUp')r.y-=n;}
    constrain(r);applyGeometry();
  };
}
document.addEventListener('keydown',event=>{
  if(dialog.open||event.target.closest('input,textarea,select,[contenteditable],.floating-title'))return;
  if(event.key==='ArrowLeft'||event.key==='ArrowRight'){event.preventDefault();cycle(event.key==='ArrowLeft'?-1:1);}
});
window.addEventListener('resize',()=>{layouts.clear();applyGeometry();});
new ResizeObserver(()=>{const r=document.querySelector('.data-body').getBoundingClientRect();$('canvas-metrics').textContent=`${Math.round(r.width)} × ${Math.round(r.height)}`;}).observe(dataPanel);
layout(variant);
