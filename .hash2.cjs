const puppeteer = require('puppeteer');
(async () => {
  const b = await puppeteer.launch({ headless:'new', args:['--no-sandbox']});
  const p = await b.newPage();
  const errs=[]; p.on('pageerror',e=>errs.push(e.message));
  await p.goto('file:///Users/mymac/tt/periodic-table.html#q=dense%20than%2010&c=rho&T=F&v=mp&t=table',{waitUntil:'domcontentloaded',timeout:30000});
  const st = await p.evaluate(() => ({search: state.search, colorBy: state.colorBy, cellValue: state.cellValue, tempUnit: state.tempUnit, tab: state.tab, hits: document.getElementById('count').textContent, searchInput: document.getElementById('search').value, colorInput: document.getElementById('colorBy').value, tempInput: document.getElementById('tempUnit').value, sampleVal: (document.querySelector('.cell .val')||{}).textContent}));
  console.log('DEEP LINK:', JSON.stringify(st));
  // compare through real shift-clicks
  await p.goto('file:///Users/mymac/tt/periodic-table.html',{waitUntil:'domcontentloaded',timeout:30000});
  for(const z of [26,47,79]){
    const c = await p.$(`.cell[data-z="${z}"]`);
    await c.click({shift:true});
  }
  const cmp = await p.evaluate(() => { const cp=document.getElementById('cp'); const r=cp.getBoundingClientRect(); return {comparing: document.body.classList.contains('comparing'), compare: state.compare, width: Math.round(r.width), visible: getComputedStyle(cp).display, rows: cp.querySelectorAll('tr').length}; });
  console.log('COMPARE:', JSON.stringify(cmp));
  // tooltip on hover
  await p.mouse.move(200,200);
  const tt = await p.evaluate(() => { const c=document.querySelector('.cell[data-z="26"]'); showTT(ELEMENTS.find(e=>e.z===26), 100, 100); return document.getElementById('tt').textContent.slice(0,200); });
  console.log('TOOLTIP:', tt);
  console.log('ERRORS:', errs);
  await b.close();
})().catch(e=>console.error('FAIL', e.message));
