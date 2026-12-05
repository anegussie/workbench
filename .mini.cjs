const puppeteer = require('puppeteer');
(async () => {
  const b = await puppeteer.launch({ headless:'new', args:['--no-sandbox']});
  const p = await b.newPage();
  await p.goto('file:///Users/mymac/tt/periodic-table.html',{waitUntil:'domcontentloaded',timeout:30000});
  const r = await p.evaluate(() => {
    state.trendProp='en'; state.trendMode='grid'; renderTrends();
    const nodes = [...document.querySelectorAll('#trends-view .mini-cell, #trends-view .cell')].slice(0,3);
    return nodes.map(n => ({html: n.outerHTML.slice(0,400), text: n.textContent.replace(/\s+/g,' ').trim()}));
  });
  console.log(JSON.stringify(r,null,1));
  await b.close();
})().catch(e=>console.error('FAIL', e.message));
