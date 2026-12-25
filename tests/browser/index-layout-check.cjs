const assert = require('node:assert/strict');
const fs = require('node:fs');
const { chromium } = require('playwright');
const base = process.env.CODE_LAB_URL || 'http://127.0.0.1:8765';

(async () => {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.CODE_LAB_BROWSER || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe' });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1100 } });
  const names = ['i', 'j', 'k', 'l', 'm', 'p', 'long_index_identifier_that_exceeds_the_cell_width'];
  page.setDefaultTimeout(4000);
  let step = 0;
  const array = (name, kind, record = false) => ({
    id: name, name, type: record ? 'Entry [12]' : 'int [12]', kind: 'local', frame: 0, visible: true, state: 'ok', value: name,
    data: { kind, shape: kind === 'matrix' ? [2, 6] : [12], lowerBounds: kind === 'matrix' ? [0, 0] : [0], total: 12, offset: 0, limit: 12, hidden: 0, state: 'ok',
      ...(record && { recordFields: ['x', 'y'] }),
      elements: Array.from({ length: 12 }, (_, index) => ({ index, coordinates: kind === 'matrix' ? [Math.floor(index / 6), index % 6] : [index], state: 'ok', value: String(index + 1), ...(record && { fieldValues: [String(index + 1), '42'] }) }))
    }
  });
  const snapshot = () => ({ runId: 'array-badges', status: 'paused', step, line: 1, output: {},
    frames: [{ id: 'f0', level: 0, function: 'main', user: true }], indexAxes: {mat: [['i'], names.slice(1,6)]}, indexAssociations: { a: names, vec: names, stu: names },
    variables: [array('a', 'array'), array('vec', 'vector'), array('stu', 'array', true), array('mat', 'matrix'),
      ...names.map((name, index) => ({ id: name, name, type: 'int', kind: 'local', frame: 0, visible: true, state: 'ok', value: String(step === 1 && index > 1 ? index - 1 : 1), indexColor: index }))]
  });
  await page.route('**/api/**', route => {
    const endpoint = new URL(route.request().url()).pathname;
    if (endpoint === '/api/command') step++;
    return route.fulfill({ json: endpoint === '/api/health' ? { status: 'ready' } : snapshot() });
  });
  const card = name => page.locator(`[data-structure="${name}"]`);
  const marker = (name, position, axis = 0) => card(name).locator(`.index-pointer[data-axis="${axis}"][data-position="${position}"]`);
  const geometry = () => page.locator('.element[data-coordinates], .axis-label').evaluateAll(nodes =>
    nodes.map(node => { const {x,y,width,height} = node.getBoundingClientRect(); return [x,y,width,height]; }));
  try {
    await page.goto(base);
    await page.locator('#start').click();
    await card('mat').waitFor();
    assert.equal(await marker('mat', 1, 1).textContent(), 'j+4');
    assert.equal(await marker('mat', 1).textContent(), 'i');
    for (const name of ['a','vec','stu']) assert.equal(await marker(name, 1).textContent(), 'i+6');
    const panel = card('mat').locator('.index-panel');
    await marker('mat', 1, 1).press('Enter');
    assert.match(await panel.innerText(), /同一位置/);
    assert.equal(await panel.locator('.index-choice').count(), 5);
    await panel.getByText('本轴全部变量').click();
    await panel.getByPlaceholder('搜索变量').fill('long_');
    await panel.getByText('固定', {exact:true}).click();
    assert.equal(await marker('mat', 1, 1).textContent(), 'j+5');
    await panel.getByText('自动', {exact:true}).click();
    assert.equal(await marker('mat', 1, 1).textContent(), 'j+4');
    await panel.getByPlaceholder('搜索变量').fill('j');
    await panel.getByText('隐藏', {exact:true}).click();
    assert.equal(await marker('mat', 1, 1).textContent(), 'k+3');
    await panel.getByText('恢复本轴自动').click();
    assert.equal(await marker('mat', 1, 1).textContent(), 'j+4');
    assert.equal(await marker('mat', 1).textContent(), 'i');
    assert.equal(await marker('a', 1).textContent(), 'i+6');
    await panel.getByLabel('关闭下标设置').click();
    for (const [width, theme] of [[1440,'light'],[600,'dark']]) {
      await page.setViewportSize({width, height:1100});
      await page.evaluate(theme => document.documentElement.dataset.theme = theme, theme);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      fs.mkdirSync('验收输出/browser/indices', {recursive:true});
      await card('mat').screenshot({path: `验收输出/browser/indices/array-badges-${theme}.png`});
    }
    await page.setViewportSize({width:1440,height:1100});
    await page.locator('#next').focus();
    const initial = await geometry();
    for (const n of [1,2]) {
      await page.locator('#next').click();
      await page.waitForFunction(s => document.querySelector('#position').textContent.includes(`第 ${s} 步`), n);
      assert.deepEqual(await geometry(), initial, '汇合与分散不移动下方容器或轴号');
      if (n === 1) {
        assert.equal(await marker('mat', 1, 1).textContent(), 'jk');
        assert.equal(await marker('a', 5).textContent(), names.at(-1));
        assert.ok(await marker('a', 5).evaluate(n => n.scrollWidth <= n.clientWidth));
      } else assert.equal(await marker('mat', 1, 1).textContent(), 'j+4');
    }
    console.log('通过：行列独立、同格合并、长名、搜索与模式恢复、明暗窄屏及汇合稳定性');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
