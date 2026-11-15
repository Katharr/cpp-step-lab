const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const base = process.env.CODE_LAB_URL || 'http://127.0.0.1:8765';
const output = path.join(__dirname, '../../验收输出/browser/stage');
(async () => {
 fs.mkdirSync(output,{recursive:true});
 const browser = await chromium.launch({headless:true, executablePath:process.env.CODE_LAB_BROWSER || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'});
 const page = await browser.newPage({viewport:{width:1440,height:900}});
 const errors=[]; page.on('pageerror', e=>errors.push(e.message));
 let commands=0; page.on('request', r=>{if(r.method()==='POST' && /\/api\/(command|start|window)$/.test(r.url())) commands++;});
 const rect = selector => page.locator(selector).boundingBox();
 async function action(id, endpoint='/api/command') {
  const response = page.waitForResponse(r=>r.url().endsWith(endpoint) && r.request().method()==='POST');
  await page.locator('#'+id).click(); const snapshot=await (await response).json();
  await page.waitForFunction(()=>! /正在编译|正在执行|正在停止/.test(document.querySelector('#status').textContent));
  return snapshot;
 }
 async function history(index) {await page.locator('#history-slider').evaluate((n,i)=>{n.value=i;n.dispatchEvent(new Event('input'));},index);}
 async function geometry() {
  const boxes = await page.locator('.stage-window:visible, .data-panel').evaluateAll(ns=>ns.map(n=>{const r=n.getBoundingClientRect(); return {x:r.x,y:r.y,right:r.right,bottom:r.bottom};}));
  assert.equal(boxes.length,5);
  for(let i=0;i<boxes.length;i++) for(let j=i+1;j<boxes.length;j++) {
   const a=boxes[i], b=boxes[j]; assert.ok(a.right<=b.x+1||b.right<=a.x+1||a.bottom<=b.y+1||b.bottom<=a.y+1,'默认窗口与数据不重叠');
  }
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
 }
 try {
  await page.goto(base); await page.waitForFunction(()=>document.documentElement.dataset.ready==='true');
  await page.locator('#source').fill('错误代码'); await action('start','/api/start');
  assert.equal(await page.locator('.lab.stage-mode').count(),0); assert.equal(await page.locator('#source').isEditable(),true);
  await page.locator('#source').fill('#include <iostream>\nusing namespace std;\nint main() {\n int x; // x：输入值\n int a[3] = {1, 2, 3}; // a：数组\n cin >> x;\n x += a[1];\n cout << x;\n return 0;\n}\n');
  await page.locator('#stdin').fill('9\n');
  let snapshot=await action('start','/api/start');
  await page.waitForSelector('.lab.stage-mode');
  assert.equal(await page.locator('#layout-A').getAttribute('aria-pressed'),'true'); await geometry();
  console.log('通过：编译失败留准备区，真实启动进入 A 舞台与四窗');
  for (const size of [{width:1440,height:900},{width:1366,height:768}]) {
   await page.setViewportSize(size); await page.waitForTimeout(80);
   for(const layout of ['A','B','C']) {await page.locator('#layout-'+layout).click();await geometry();
    if(layout==='B') assert.ok((await rect('.variables-panel')).x<(await rect('.data-panel')).x);
    await page.screenshot({path:path.join(output,`${size.width}-${layout}.png`)});
   }
  }
  await page.locator('#layout-A').click();
  const before=commands;
  const head=page.locator('.follow-panel .panel-head'); await head.focus(); await head.press('ArrowUp'); await head.press('Shift+ArrowRight');
  const moved=await rect('.follow-panel');
  await page.locator('[aria-label="最小化代码"]').click(); assert.equal(await page.locator('.follow-panel').isVisible(),false);
  await page.locator('#layout-B').click();await page.locator('#layout-A').click();assert.equal(await page.locator('.follow-panel').isVisible(),false);
  await page.locator('#show-code').click(); assert.deepEqual(await rect('.follow-panel'),moved);
  await page.locator('#stage-fill').click(); await page.locator('#stage-fill').click();
  await page.locator('#full-code').click(); assert.equal(await page.locator('#source').isEditable(),false);await page.locator('#close-full-code').click();
  assert.equal(commands,before,'布局与完整代码不请求执行或数组采集');
  const states=[];
  for(let i=0;i<30 && snapshot.status==='paused';i++) {
   snapshot=await action('next');states.push(snapshot);
   assert.deepEqual(await rect('.follow-panel'),moved,'单步不重置几何');
   const x=snapshot.variables.find(v=>v.name==='x'&&v.visible);
   if(x?.state==='ok') assert.equal(await page.locator('#locals [data-variable="x"] .current-value').textContent(),x.value);
   assert.ok(await page.locator('#follow-code .follow-line').count()<=5);
  }
  assert.equal(snapshot.status,'completed');assert.equal((await page.locator('#stdout').textContent()).trim(),'11');
  assert.equal(await page.locator('#follow-code .current').count(),0);
  assert.equal(await page.locator('.lab.stage-mode').count(),1);
  for(let i=0;i<states.length;i++) {await history(i+1);const x=states[i].variables.find(v=>v.name==='x'&&v.visible);if(x?.state==='ok') assert.equal(await page.locator('#locals [data-variable="x"] .current-value').textContent(),x.value);}
  assert.equal(await page.locator('#locals .previous-value, #locals .value-before, #locals .variable-change').count(),0);
  await page.locator('#stage-reset').click();await geometry();
  await page.locator('#end-stage').click(); if(await page.locator('#history-latest').isEnabled()) await page.locator('#history-latest').click();
  assert.equal(await page.locator('#source').isEditable(),true);
  await action('start','/api/start');await page.locator('#end-stage').click();
  await page.waitForFunction(()=>!document.querySelector('.lab').classList.contains('stage-mode'));
  assert.match(await page.locator('#status').textContent(),/停止/);
  console.log('通过：三布局、键盘几何、最小化恢复、记忆、完整代码、真实 I/O 与历史、终态和结束停止');
  assert.deepEqual(errors,[]);
 } finally { await page.close(); await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1;});
