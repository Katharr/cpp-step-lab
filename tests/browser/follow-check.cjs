const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const base = process.env.CODE_LAB_URL || 'http://127.0.0.1:8765';
(async () => {
  const browser = await chromium.launch({headless:true, executablePath:process.env.CODE_LAB_BROWSER || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'});
  const page = await browser.newPage({viewport:{width:1050,height:950}});
  page.setDefaultTimeout(5000);
  let step = 0;
  const offsets = {a:0, b:0};
  const ids = Object.keys(offsets);
  const snapshot = () => ({
    runId:'follow', step, status:'paused', line:1, output:{},
    frames:[{id:'f0', level:0, function:'main', user:true}],
    arrayAccess: {line:1, reads:ids.map(variableId=>({variableId,coordinates:[1]})), writes:ids.map(variableId=>({variableId,coordinates:[499]}))},
    variables:[
      {id:step===4?'other':'i',name:'i',type:'int',frame:0,kind:'local',state:'ok',visible:true,value:String([2,3,302,501,12,302][step])},
      ...ids.map((id,i)=>({
        id,name:id,type:i?'std::vector<int>':'int [500]',frame:0,kind:'local',state:'ok',visible:true,value:'500',
        data:{kind:i?'vector':'array',shape:[500],lowerBounds:[0],total:500,offset:offsets[id],limit:50,hidden:450,state:'ok',
          elements:Array.from({length:Math.min(50,500-offsets[id])},(_,n)=>{
            const index=n+offsets[id];
            return {index,coordinates:[index],state:'ok',value:String(index)};
          })}
      }))
    ]
  });
  await page.route('**/api/**',route=>{
    const endpoint = new URL(route.request().url()).pathname;
    if(endpoint==='/api/command') step++;
    if(endpoint==='/api/window') {
      const {variableId,offset}=route.request().postDataJSON();
      offsets[variableId]=offset;
    }
    return route.fulfill({json:endpoint==='/api/health'?{status:'ready'}:snapshot()});
  });
  const cards=ids.map(id=>page.locator(`[data-structure="${id}"]`));
  const visible = (card,n)=>card.locator(`[data-coordinates="${n}"]`).evaluate(el=>{
    const rect=el.getBoundingClientRect(), parent=el.closest('.structure-scroll').getBoundingClientRect();
    return rect.left>=parent.left && rect.right<=parent.right;
  });
  const next=async()=>{
    await page.locator('#next').click();
    await page.locator('#next:enabled').waitFor();
  };
  try {
    await page.goto(base);
    await page.locator('#start').click();
    await page.locator('#next:enabled').waitFor();
    for(const card of cards) {
      assert.ok(await visible(card,499));
      await card.locator('.index-trigger').click();
      await card.getByLabel('固定下标 i',{exact:true}).click();
      await card.getByLabel('跟随 i',{exact:true}).click();
      await page.locator('#next:enabled').waitFor();
      assert.ok(await visible(card,2));
      await page.keyboard.press('Escape');
    }
    const scroll = card => card.locator('.structure-scroll').evaluate(n=>n.scrollLeft);
    const before = await Promise.all(cards.map(scroll));
    await next();
    for(const card of cards) {
      assert.ok(await visible(card,3));
      assert.equal(await scroll(card),before[cards.indexOf(card)]);
    }
    await next();
    for(const card of cards) {
      assert.ok(await visible(card,302));
      await card.getByText('定位读写',{exact:true}).click();
      await page.locator('#next:enabled').waitFor();
      assert.ok(await visible(card,499));
      await card.getByText('定位读取 [1]',{exact:true}).click();
      await page.locator('#next:enabled').waitFor();
      assert.ok(await visible(card,1));
      assert.match(await card.locator('.follow-stop').innerText(),/跟随 i/);
    }
    await next();
    for(const card of cards) assert.match(await card.locator('.follow-stop').innerText(),/暂停.*501.*越界/);
    await next();
    for(const card of cards) assert.match(await card.locator('.follow-stop').innerText(),/暂停.*离开作用域/);
    await next();
    for(const card of cards) {
      assert.ok(await visible(card,302));
      await card.locator('.follow-stop').click();
      await page.locator('#next:enabled').waitFor();
      assert.ok(await visible(card,499));
    }
    console.log('通过：静态数组与向量独立跟随、读写跳转、越界和同名变量暂停、恢复及停止');
  } finally { await browser.close(); }
})().catch(error=>{console.error(error);process.exitCode=1;});
