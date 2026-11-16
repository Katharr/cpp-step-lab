// 标准动效下，下标不变时不抖动，变化时直接落在新格子上。
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const base = process.env.CODE_LAB_URL || 'http://127.0.0.1:8765';
(async () => {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.CODE_LAB_BROWSER || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe' });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  let step = 0;
  const snapshot = () => ({ runId: 'index-stability', status: 'paused', step, line: 1, output: {},
    frames: [{ id: 'f0', level: 0, function: 'main', user: true }], indexAssociations: { a: ['i'] },
    variables: [
      { id: 'i', name: 'i', type: 'int', kind: 'local', frame: 0, visible: true, state: 'ok', value: step < 2 ? '4' : '5', indexColor: 0 },
      { id: 'a', name: 'a', type: 'int [12]', kind: 'local', frame: 0, visible: true, state: 'ok', value: 'array',
        data: { kind: 'array', shape: [12], lowerBounds: [0], total: 12, offset: 0, limit: 12, hidden: 0, state: 'ok',
          elements: Array.from({ length: 12 }, (_, i) => ({ index: i, coordinates: [i], state: 'ok', value: String(i) })) } }
    ] });
  await page.route('**/api/**', route => {
    const endpoint = new URL(route.request().url()).pathname;
    if (endpoint === '/api/command') step++;
    return route.fulfill({ json: endpoint === '/api/health' ? { status: 'ready' } : snapshot() });
  });
  // 在动画启动处记录关键帧，避免等 click 返回时已错过瞬间抖动。
  await page.addInitScript(() => {
    localStorage.setItem('code-lab:motion:v1', 'standard');
    window.indexAnimations = [];
    const animate = Element.prototype.animate;
    Element.prototype.animate = function (frames, options) {
      if (this.matches('.index-pointer')) window.indexAnimations.push(frames);
      return animate.call(this, frames, options);
    };
  });
  try {
    await page.goto(base);
    await page.locator('#start').click();
    const card = page.locator('[data-structure="a"]');
    await card.locator('.index-pointer').waitFor();
    await card.locator('.structure-scroll').evaluate(n => n.scrollLeft = 180);
    const initial = await card.locator('.index-pointer text').boundingBox();
    for (let s = 1; s <= 2; s++) {
      await page.locator('#next').click();
      await page.waitForFunction(s => document.querySelector('#position').textContent.includes(`第 ${s} 步`), s);
      assert.deepEqual(await page.evaluate(() => window.indexAnimations), [], '单步刷新不应让下标播放位移动画（包括下标值不变时）');
      assert.equal(await card.locator('.index-pointer').getAttribute('data-position'), s < 2 ? '4' : '5');
      const samples = await card.evaluate(async card => {
        const samples = [];
        for (let i = 0; i < 20; i++) {
          await new Promise(requestAnimationFrame);
          const pointer = card.querySelector('.index-pointer');
          const cell = card.querySelector(`[data-coordinates="${pointer.dataset.position}"]`).getBoundingClientRect();
          const layer = card.querySelector('svg').getBoundingClientRect();
          const tip = Number(pointer.querySelector('path').getAttribute('d').match(/L ([\d.-]+) [\d.-]+/)[1]);
          samples.push({ x: pointer.querySelector('text').getBoundingClientRect().x,
            error: layer.left + tip - cell.left - cell.width / 2 });
        }
        return samples;
      });
      assert.ok(samples.every(sample => Math.abs(sample.error) < 1), '每帧箭头都应对准当前格子');
      assert.ok(Math.max(...samples.map(sample => sample.x)) - Math.min(...samples.map(sample => sample.x)) < 1, '刷新后标签不能往返跳动');
      if (s === 1) assert.ok(samples.every(sample => Math.abs(sample.x - initial.x) < 1), '下标值不变时保持原位');
    }
    console.log('通过：标准动效下，下标保持静止或直接更新到当前格子，无瞬间位移');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
