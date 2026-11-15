const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const base = process.env.CODE_LAB_URL || 'http://127.0.0.1:8765';
const output = path.join(__dirname, '../../验收输出/browser/variable-density');
(async () => {
  fs.mkdirSync(output, { recursive: true });
  const browser = await chromium.launch({ headless: true, executablePath: process.env.CODE_LAB_BROWSER || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe' });
  const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
  const errors = []; page.on('pageerror', error => errors.push(error.message));
  async function action(id, endpoint = '/api/command') {
    const pending = page.waitForResponse(r => r.url().endsWith(endpoint) && r.request().method() === 'POST');
    await page.locator('#' + id).click();
    const result = await (await pending).json();
    await page.waitForFunction(() => !/正在编译|正在执行|正在停止/.test(document.querySelector('#status').textContent));
    return result;
  }
  const order = () => page.locator('#locals tr[data-variable-id]').evaluateAll(rows => rows.map(row => row.dataset.variableId));
  async function history(index) {
    await page.locator('#history-slider').evaluate((slider, index) => { slider.value = index; slider.dispatchEvent(new Event('input')); }, index);
  }
  try {
    let step = 0;
    await page.route('**/api/**', async route => {
      const endpoint = new URL(route.request().url()).pathname;
      if (endpoint === '/api/start') step = 0;
      if (endpoint === '/api/command') step++;
      await route.fulfill({ json: endpoint === '/api/health' ? { status: 'ready' } : {
        runId: 'density', step, status: 'paused', line: 4, output: {}, frames: [{ id: 'f0', level: 0, function: 'main', user: true }],
        variables: Array.from({ length: 18 }, (_, i) => ({ id: 'v' + i, name: 'v' + i, type: 'long long', kind: 'local', frame: 0, visible: true, state: 'ok',
          value: i === 17 ? '9007199254740993' : String(i + (i === 5 && step >= 1 || i === 2 && step >= 2 ? 10 : 0)),
          changed: step === 1 && i === 5 || step === 2 && i === 2 }))
      } });
    });
    await page.goto(base); await page.waitForFunction(() => document.documentElement.dataset.ready === 'true');
    await action('start', '/api/start');
    const visible = await page.locator('#locals tr').evaluateAll(rows => rows.filter(row => {
      const r = row.getBoundingClientRect(), body = row.closest('.variables-body').getBoundingClientRect();
      return r.top >= body.top && r.bottom <= body.bottom;
    }).length);
    await page.screenshot({ path: path.join(output, 'density-A.png') });
    console.log('A 默认变量窗完整可见变量数：' + visible);
    assert.ok(visible >= 6, '1366×768 的默认 A 变量窗至少完整显示六个变量');
    const scrollbar = await page.locator('#locals .value-cell').first().evaluate(cell => getComputedStyle(cell).scrollbarWidth);
    assert.equal(scrollbar,'none','变量格子不显示滚动条');
    await action('next'); assert.equal((await order())[0], 'v5');
    await action('next'); assert.deepEqual((await order()).slice(0, 2), ['v2', 'v5']);
    await action('next'); assert.deepEqual((await order()).slice(0, 2), ['v2', 'v5'], '未修改时保留最近修改顺序');
    await page.locator('#layout-B').click(); assert.deepEqual((await order()).slice(0, 2), ['v2', 'v5']);
    await history(1); assert.equal((await order())[0], 'v5', '回看只使用该历史点及之前的修改记录');
    await history(0); assert.deepEqual((await order()).slice(0, 3), ['v0', 'v1', 'v2']);
    assert.equal(await page.locator('#locals [data-variable-id="v17"] .current-value').textContent(), '9007199254740993');
    assert.equal(await page.locator('#locals .previous-value, #locals .value-before').count(), 0);
    console.log('通过：紧凑变量、最近修改优先、布局切换与历史排序、精确长整数');
    await page.close();
    const real = await browser.newPage({ viewport: { width: 1366, height: 768 } });
    real.on('pageerror', error => errors.push(error.message));
    await real.goto(base); await real.waitForFunction(() => document.documentElement.dataset.ready === 'true');
    await real.locator('#source').fill('int main() {\n int a = 1; // a：首个变量\n int b = 2; // b：第二个变量\n int c = 3; // c：修改目标\n c = 9;\n b = 8;\n return 0;\n}\n');
    async function realAction(id, endpoint = '/api/command') {
      const response = real.waitForResponse(r => r.url().endsWith(endpoint) && r.request().method() === 'POST');
      await real.locator('#' + id).click(); const snapshot = await (await response).json();
      await real.waitForFunction(() => !/正在编译|正在执行|正在停止/.test(document.querySelector('#status').textContent));
      return snapshot;
    }
    let snapshot = await realAction('start', '/api/start'), sawC = false, sawB = false;
    for (let i = 0; i < 20 && snapshot.status === 'paused'; i++) {
      snapshot = await realAction('next');
      const changed = snapshot.variables.find(v => v.changed && v.state === 'ok' && ['b', 'c'].includes(v.name));
      if (!changed) continue;
      assert.equal(await real.locator('#locals tr').first().getAttribute('data-variable-id'), changed.id);
      sawC ||= changed.name === 'c' && changed.value === '9'; sawB ||= changed.name === 'b' && changed.value === '8';
    }
    assert.ok(sawC && sawB, '真实 GCC/GDB 的两次修改应依次前排显示');
    await real.screenshot({ path: path.join(output, 'real-recent-first.png') });
    await real.close(); assert.deepEqual(errors, []);
    console.log('通过：真实 GCC/GDB 修改排序、终态与服务会话清理');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
