const assert = require('node:assert/strict');
const fs = require('node:fs');
const { chromium } = require('playwright');
const base = process.env.CODE_LAB_URL || 'http://127.0.0.1:8765';

(async () => {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.CODE_LAB_BROWSER || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe' });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1100 } });
  const names = ['i', 'j', 'k', 'l', 'm', 'p', 'long_index_identifier_that_exceeds_the_cell_width'];
  let step = 0;
  const array = (name, kind, record = false) => ({
    id: name, name, type: record ? 'Entry [12]' : 'int [12]', kind: 'local', frame: 0, visible: true, state: 'ok', value: name,
    data: { kind, shape: kind === 'matrix' ? [2, 6] : [12], lowerBounds: kind === 'matrix' ? [0, 0] : [0], total: 12, offset: 0, limit: 12, hidden: 0, state: 'ok',
      ...(record && { recordFields: ['x', 'y'] }),
      elements: Array.from({ length: 12 }, (_, index) => ({ index, coordinates: kind === 'matrix' ? [Math.floor(index / 6), index % 6] : [index], state: 'ok', value: String(index + 1), ...(record && { fieldValues: [String(index + 1), '42'] }) }))
    }
  });
  const snapshot = () => ({ runId: 'array-badges', status: 'paused', step, line: 1, output: {},
    frames: [{ id: 'f0', level: 0, function: 'main', user: true }], indexAssociations: { a: names, vec: names, stu: names },
    variables: [array('a', 'array'), array('vec', 'vector'), array('stu', 'array', true), array('mat', 'matrix'),
      ...names.map((name, index) => ({ id: name, name, type: 'int', kind: 'local', frame: 0, visible: true, state: 'ok', value: String(step && index > 1 ? 2 : 1), indexColor: index }))]
  });
  await page.route('**/api/**', route => {
    const endpoint = new URL(route.request().url()).pathname;
    if (endpoint === '/api/command') step++;
    return route.fulfill({ json: endpoint === '/api/health' ? { status: 'ready' } : snapshot() });
  });
  const card = name => page.locator(`[data-structure="${name}"]`);
  const badges = (name, position) => card(name).locator(`[data-position="${position}"] .index-badge`);
  async function checkLayout(name, position, expected) {
    assert.deepEqual(await badges(name, position).allTextContents(), expected);
    const geometry = await badges(name, position).evaluateAll(nodes => {
      const group = nodes[0].parentElement;
      const cell = group.nextElementSibling.getBoundingClientRect();
      return nodes.map(badge => {
        const rect = badge.getBoundingClientRect();
        const range = document.createRange();
        range.selectNodeContents(badge);
        return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom,
          inside: rect.left >= cell.left - 1 && rect.right <= cell.right + 1 && rect.bottom <= cell.top,
          textFits: [...range.getClientRects()].every(text => text.left >= rect.left && text.right <= rect.right && text.top >= rect.top && text.bottom <= rect.bottom),
          color: getComputedStyle(badge).backgroundColor };
      });
    });
    assert.ok(geometry.every(badge => badge.inside && badge.textFits), '徽章与全文应完整落在对应格子上方');
    for (const [index, badge] of geometry.entries()) {
      for (const other of geometry.slice(index + 1)) {
        assert.ok(badge.right <= other.left || other.right <= badge.left || badge.bottom <= other.top || other.bottom <= badge.top, '徽章不能重叠');
      }
    }
    assert.equal(new Set(geometry.map(badge => badge.color)).size, expected.length);
    return new Set(geometry.map(badge => badge.top)).size;
  }
  try {
    await page.goto(base);
    await page.locator('#start').click();
    await card('mat').getByLabel('mat 行下标').selectOption('i');
    await card('mat').getByLabel('mat 列下标').selectOption('j');
    const design = (name, position) => card(name).locator(`[data-coordinates="${position}"]`).evaluate(cell => {
      const header = cell.parentElement.querySelector('.element-index');
      const style = getComputedStyle(header);
      return [style.backgroundColor, style.fontFamily, style.fontSize, style.minHeight, style.borderBottomWidth, header.getBoundingClientRect().top >= cell.getBoundingClientRect().bottom];
    });
    assert.deepEqual(await design('a', '1'), await design('stu', '1'));
    assert.equal((await design('a', '1')).at(-1), true);
    assert.equal((await design('mat', '1,1')).at(-1), false);
    assert.deepEqual(await design('mat', '1,1'), await design('vec', '1'));
    assert.equal(await card('vec').locator('.index-status').count(), 0, 'vector 不保留旧的空下标状态行');
    for (const [width, theme] of [[1440, 'light'], [600, 'dark']]) {
      await page.setViewportSize({ width, height: 1100 });
      await page.evaluate(theme => document.documentElement.dataset.theme = theme, theme);
      assert.ok(await checkLayout('a', '1', names) > 1);
      assert.ok(await checkLayout('vec', '1', names) > 1);
      assert.ok(await checkLayout('stu', '1', names) > 1);
      await checkLayout('mat', '1,1', ['i', 'j']);
      if (width === 600) assert.ok(await card('stu').locator('.structure-scroll').evaluate(scroll => scroll.scrollWidth > scroll.clientWidth));
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      fs.mkdirSync('验收输出/browser/indices', { recursive: true });
      await card('stu').screenshot({ path: `验收输出/browser/indices/array-badges-${theme}.png` });
    }
    await page.locator('#next').click();
    await page.waitForFunction(() => document.querySelector('#position').textContent.includes('第 1 步'));
    for (const name of ['a', 'vec', 'stu']) {
      await checkLayout(name, '1', ['i', 'j']);
      assert.ok(await checkLayout(name, '2', names.slice(2)) > 1);
    }
    console.log('通过：三类数组同款格子，密集徽章与长下标在窄屏完整显示，单步更新位置');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
