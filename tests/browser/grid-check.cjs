// 真实单步中的不等长矩阵、同值写入、指向与历史。
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const base = process.env.CODE_LAB_URL || 'http://127.0.0.1:8765';
(async () => {
  const browser = await chromium.launch({headless: true, executablePath: process.env.CODE_LAB_BROWSER || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'});
  const page = await browser.newPage({hasTouch: true, viewport: {width: 1440, height: 1000}});
  page.setDefaultTimeout(6000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const card = page.locator('[data-structure="a"]');
  const cell = coords => card.locator(`[data-coordinates="${coords}"]`);
  const next = async () => {
    await page.locator('#next').click();
    await page.locator('#next:enabled').waitFor();
  };
  try {
    await page.goto(base);
    await page.locator('#source').fill(`#include <vector>
int main() {
    std::vector<std::vector<long long>> a = {{-12, 0, 9007199254740993LL}, {8}, {}}; // a：不等长表
    int i = 0, j = 1; // i：行，j：列
    a[i][j] = a[i][j];
    a[1].resize(251);
    a[1].resize(1);
    return 0;
}`);
    await page.locator('#start').click();
    await page.locator('#next:enabled').waitFor();
    for (let step = 0; step < 8 && !await cell('0,1').count(); step++) await next();
    assert.equal(await card.locator('.element').count(), 4);
    assert.equal(await card.getByText('空行', {exact:true}).count(), 1);
    assert.equal(await cell('1,1').count(), 0);
    const first = cell('0,0'), last = cell('0,2');
    await first.tap();
    const output = card.locator('.grid-inspect');
    assert.equal(await output.textContent(), 'a[0][0] = -12');
    await last.hover();
    assert.equal(await output.textContent(), 'a[0][2] = 9007199254740993');
    assert.deepEqual(await card.locator('.axis-active').allTextContents(), ['[2]', '[0]']);
    await page.mouse.move(0, 0);
    assert.equal(await output.textContent(), 'a[0][0] = -12');
    await last.focus();
    assert.equal(await output.textContent(), 'a[0][2] = 9007199254740993');
    await next();
    assert.equal(await output.textContent(), '');
    for (let step = 0; step < 4 && !await cell('0,1').getAttribute('data-access'); step++) await next();
    assert.equal(await cell('0,1').getAttribute('data-access'), 'read-write');
    const before = await cell('0,1').evaluate(n => getComputedStyle(n).backgroundColor);
    await card.locator('.range-options summary').click();
    await card.getByLabel('a 有效范围行终点').fill('2');
    await card.getByLabel('a 有效范围列终点').fill('j');
    await card.getByText('应用有效范围').click();
    assert.equal(await cell('0,1').getAttribute('data-range-state'), 'outside');
    assert.equal(await cell('0,1').evaluate(n => getComputedStyle(n).backgroundColor), before);
    await next();
    assert.equal(await cell('1,1').getAttribute('data-range-state'), 'inside');
    assert.equal(await cell('1,0').getAttribute('data-range-state'), 'outside');
    assert.equal(await card.locator('[data-access]').count(), 0);
    await next();
    await page.locator('#history-prev').click();
    await card.locator('.window-options summary').click();
    await card.getByLabel('a 列起点', {exact:true}).fill('250');
    await card.getByRole('button', {name:'跳转'}).click();
    assert.equal(await cell('1,250').innerText(), '未记录');
    assert.equal(await cell('0,250').count(), 0);
    await page.locator('#history-latest').click();
    assert.equal(await cell('1,250').count(), 0);
    assert.deepEqual(errors, []);
    console.log('通过：真实二维向量、空行、精度、指向与点选、同值写入及历史');
  } finally {
    await page.locator('#stop:enabled').click({timeout:1000}).catch(()=>{});
    await browser.close();
  }
})().catch(e => { console.error(e); process.exitCode = 1; });
