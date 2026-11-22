// 一次性 UI 原型：现有演示舞台内用 ?variant=A/B/C 比较三种下标方案。
// 问题：相邻位置有多个下标时，怎样保持可读性和数组密度？数据仅在内存中模拟。
import { createState } from '../../core/state.js';
import { createVariables } from '../variables/variables.js';
import { createData } from './data.js';
import { createValueFormat } from '../../shared/value-format.js';
import { createStage } from '../../presentation/stage.js';
import { indexColor } from './index-markers.js';

const $ = id => document.getElementById(id);
const make = (tag, cls, text) => Object.assign(document.createElement(tag), { className:cls, textContent:text || '' });
const plans = { A:['分层标签','同格共用箭头；相邻标签碰撞时分到两层，箭头始终竖直。'], B:['格内标签','取消箭头，把变量名直接放入对应格子；名字过多时在格内换行。'], C:['单个聚焦','上方保留所有变量及位置；点击一个变量，只显示它的箭头。'] };
const params = new URLSearchParams(location.search);
let variant = plans[params.get('variant')] ? params.get('variant') : 'A';
let scene = 'crowded', step = 0, cellSize = 64, focus = 'mid';
let markers = [], observer;
const state = createState();
const actions = { controls(){}, cancelFeedback(){}, syncEditorScroll(){}, renderInput(){} };
const client = { async request(){ return state.snapshot; } };
for (const create of [createValueFormat,createVariables,createData,createStage]) Object.assign(actions,create({state,actions,client}));

document.title = '下标标记方案原型 · 代码实验台';
document.documentElement.dataset.codeTheme='dark';
$('example').replaceChildren(new Option('二分查找 · 下标方案原型','binary'));
$('status').textContent='已暂停';
$('stdin').value='4 25\n10 20 30 40';
$('input-hint').textContent='示例输入';
$('frame-count').textContent='1 层';
document.querySelector('.more-menu').hidden = true;
for (const id of ['start','play','stop','speed']) $(id).disabled = true;
$('next').disabled = false;
$('next').textContent = '下一状态';
$('source').value = [
  'int a[9] = {0,10,20,30,40,50,60,70,80}; // a：有序数组',
  'int l = 1, r = 8; // l、r：查找边界',
  'int p = 2, i = 2; // p：候选位置，i：外层下标',
  'int x = 25; // x：目标值',
  'while (l <= r) {',
  '    int mid = (l+r)/2; // mid：中点',
  '    if (a[mid] >= x) {',
  '        p = mid;',
  '        r = mid - 1;',
  '    } else {',
  '        l = mid + 1;',
  '    }',
  '}'
].join('\n');
$('edit-highlight').replaceChildren(...$('source').value.split('\n').map((line,i)=>{
  const row=make('span','code-line'+(i===5?' executed':i===6?' current':''),line); row.dataset.line=i+1; return row;
}));
actions.setupStage();
actions.stop=async()=>{ state.liveSnapshot={...state.snapshot,status:'stopped'}; actions.syncStage(); };
const tools=make('div','prototype-tools');
tools.innerHTML='<strong>下标标记原型</strong><label>场景 <select id="prototype-scene"><option value="crowded">截图：相邻拥挤</option><option value="binary">二分：逐步收缩</option><option value="same">五个下标重合</option><option value="stress">密集：更多下标</option></select></label><label>格宽 <input id="prototype-width" type="range" min="56" max="96" value="64"><output id="prototype-width-value">64px</output></label><button id="prototype-reset">重置</button>';
document.querySelector('.data-body').prepend(tools);
const explanation=make('p','prototype-explanation'); tools.after(explanation);
const stateView=make('section','prototype-state'); document.querySelector('.data-body').append(stateView);
const switcher=make('nav','prototype-switcher'); switcher.setAttribute('aria-label','下标原型方案');
switcher.innerHTML='<button id="prototype-prev" aria-label="上一方案">←</button>'+Object.entries(plans).map(([key,[name]])=>`<button data-variant="${key}">${key} ${name}</button>`).join('')+'<button id="prototype-next" aria-label="下一方案">→</button><small>一次性原型 · ← → 切换</small>';
document.body.append(switcher);

function values() {
  if(scene==='same') return {l:1,r:1,mid:1,p:1,i:1};
  if(scene==='stress') return {l:1,r:2,mid:1,p:2,i:2,j:1,k:2,n:3};
  if(scene==='binary') return [{l:1,r:8,mid:4,p:8,i:2},{l:1,r:3,mid:2,p:4,i:2},{l:3,r:3,mid:3,p:4,i:2},{l:3,r:2,mid:3,p:3,i:2}][step%4];
  return [{l:1,r:1,mid:1,p:2,i:2},{l:1,r:2,mid:1,p:2,i:2},{l:2,r:2,mid:2,p:2,i:2}][step%3];
}
function snapshot() {
  const vars=Object.entries(values()).map(([name,value],index)=>({id:name,name,type:'int',kind:'local',frame:0,visible:true,state:'ok',value:String(value),indexColor:index,changed:name==='mid'}));
  markers=vars.map(v=>({name:v.name,value:Number(v.value),color:indexColor(v)}));
  return {runId:'index-prototype',status:'paused',step:24+step,line:7,frames:[{id:'f0',level:0,function:'main',user:true}],indexAssociations:{a:vars.map(v=>v.id)},output:{},variables:[...vars,{id:'a',name:'a',kind:'global',type:'int [9]',state:'ok',visible:true,value:'array',data:{kind:'array',shape:[9],lowerBounds:[0],total:9,offset:0,limit:9,hidden:0,state:'ok',elements:Array.from({length:9},(_,i)=>({index:i,coordinates:[i],value:String(i*10),state:'ok'}))}}]};
}
const ns='http://www.w3.org/2000/svg';
function svg(tag,attrs,text) {const n=document.createElementNS(ns,tag); for(const [key,value] of Object.entries(attrs))n.setAttribute(key,value);if(text)n.textContent=text;return n;}
function arrowLayer(grid,groups,layered) {
  const layer=svg('svg',{class:'prototype-arrow-layer',width:grid.scrollWidth,height:64});grid.append(layer);
  const bounds=grid.getBoundingClientRect();
  const placed=groups.map(group=>{
    const cell=grid.querySelector(`[data-coordinates="${group[0].value}"]`),r=cell.getBoundingClientRect();
    const x=r.x-bounds.x+r.width/2;
    const text=svg('text',{'text-anchor':'middle',x,y:14});
    group.forEach((m,i)=>{if(i)text.append(svg('tspan',{fill:'var(--muted)'},' · '));text.append(svg('tspan',{fill:m.color},m.name));});
    text.append(svg('title',{},group.map(m=>`${m.name} = ${m.value}`).join('，')));layer.append(text);
    return {group,x,text,width:text.getComputedTextLength()+12};
  }).sort((a,b)=>a.x-b.x);
  const ends=[-Infinity,-Infinity];
  for(const item of placed) {
    const lane=layered && item.x-item.width/2<ends[0] ? 1:0;
    ends[lane]=item.x+item.width/2;
    const y=14+lane*22;item.text.setAttribute('y',y);
    layer.prepend(svg('path',{d:`M ${item.x} ${y+6} V 60 m -3 -4 l 3 4 l 3 -4`,stroke:item.group[0].color,'stroke-width':1.5,fill:'none'}));
  }
}
function draw() {
  const card=document.querySelector('[data-structure="a"]'); if(!card)return;
  const grid=card.querySelector('.array-strip');
  grid.querySelectorAll('.prototype-arrow-layer,.prototype-badges').forEach(n=>n.remove());
  grid.style.padding='68px 36px 8px';
  const groups=[...new Set(markers.map(m=>m.value))].map(value=>markers.filter(m=>m.value===value));
  if(variant==='B') {
    grid.style.paddingTop='8px';
    for(const cell of grid.querySelectorAll('.element')) {
      const badges=make('div','prototype-badges');
      for(const m of markers.filter(m=>m.value===Number(cell.dataset.coordinates))) {
        const badge=make('span','',m.name);badge.style.color=m.color;badges.append(badge);
      }
      cell.append(badges);
    }
  } else arrowLayer(grid,variant==='C'?[markers.filter(m=>m.name===focus)]:groups,variant==='A');
}
function render() {
  observer?.disconnect();state.snapshot=state.liveSnapshot=snapshot();
  state.history=[state.snapshot];state.historyIndex=0;
  actions.variables('locals',state.snapshot.variables.filter(v=>!v.data),'—');
  actions.variables('globals',[],'—');
  actions.renderData();
  const card=document.querySelector('[data-structure="a"]');card.classList.add('prototype-array');
  card.style.setProperty('--prototype-cell',cellSize+'px');
  card.querySelectorAll('.index-pointer').forEach(marker=>marker.remove());card.querySelector('.index-hints')?.remove();
  card.querySelectorAll('.element.indexed').forEach(cell=>cell.classList.remove('indexed'));
  card.querySelector('.multi-index-controls')?.remove();
  if(!markers.some(m=>m.name===focus))focus='mid';
  if(variant==='C') {
    const rail=make('div','prototype-focus');
    for(const m of markers){ const button=make('button','',`${m.name} = ${m.value}`);button.style.setProperty('--index-color',m.color);button.setAttribute('aria-pressed',String(m.name===focus));button.onclick=()=>{focus=m.name;render();};rail.append(button); }
    card.querySelector('.structure-scroll').before(rail);
  }
  actions.syncStage();
  explanation.textContent=plans[variant][1];
  $('position').textContent=`第 ${24+step} 步 · 下一条：第 7 行`;
  $('history-count').textContent=`原型状态 ${step+1}`;
  stateView.replaceChildren(make('strong','',`当前状态：${$('prototype-scene').selectedOptions[0].text} · 格宽 ${cellSize}px`));
  const vals=make('div','prototype-values');
  for(const m of markers) {const v=make('span','',`${m.name} = ${m.value}`);v.style.color=m.color;vals.append(v);}stateView.append(vals);
  for(const b of switcher.querySelectorAll('[data-variant]'))b.setAttribute('aria-pressed',String(b.dataset.variant===variant));
  const url=new URL(location.href);url.searchParams.set('variant',variant);history.replaceState(null,'',url);
  draw();observer=new ResizeObserver(draw);observer.observe(card.querySelector('.structure-scroll'));
}
function cycle(offset){const keys=Object.keys(plans);variant=keys[(keys.indexOf(variant)+offset+keys.length)%keys.length];render();}
$('prototype-prev').onclick=()=>cycle(-1);$('prototype-next').onclick=()=>cycle(1);
for(const b of switcher.querySelectorAll('[data-variant]'))b.onclick=()=>{variant=b.dataset.variant;render();};
document.addEventListener('keydown',event=>{if(event.target.closest('input,textarea,select,[contenteditable]'))return;if(['ArrowLeft','ArrowRight'].includes(event.key)){event.preventDefault();cycle(event.key==='ArrowLeft'?-1:1);}});
$('prototype-scene').onchange=()=>{scene=$('prototype-scene').value;step=0;state.dataSettings.clear();render();};
$('prototype-width').oninput=()=>{cellSize=Number($('prototype-width').value);$('prototype-width-value').textContent=cellSize+'px';render();};
$('prototype-reset').onclick=()=>{step=0;focus='mid';render();};
$('next').onclick=()=>{step++;render();};
render();$('layout-B').click();
document.documentElement.dataset.ready='true';
