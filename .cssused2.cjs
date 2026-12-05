const puppeteer = require('puppeteer');
(async () => {
  const b = await puppeteer.launch({ headless:'new', args:['--no-sandbox'] });
  const p = await b.newPage();
  await p.goto('file:///Users/mymac/tt/periodic-table.html', { waitUntil:'domcontentloaded' });
  await new Promise(r=>setTimeout(r,700));
  // trigger many states
  await p.evaluate(() => {
    state.compare=[1,26]; renderCompare(); document.getElementById('cp').classList.add('active');
    document.querySelector('.compareBtn').classList.add('on');
    state.search='metal'; renderTable();
    state.colorBy='category'; state.cellValue='rho'; renderTable();
    ['block','phase','rho','mp'].forEach(c=>{state.colorBy=c; renderLegend(); renderTable();});
    state.filter='alkali'; renderTable();
    state.saved=['fe-cu','gas']; renderSaved();
    document.body.classList.add('print'); renderTable();
    ELEMENTS.slice(0,40).forEach(e=>showDetail(e));
  });
  await new Promise(r=>setTimeout(r,500));
  const arr = await p.evaluate(()=>{const s=new Set();document.querySelectorAll('[class]').forEach(el=>el.classList.forEach(c=>s.add(c)));return [...s];});
  const cssClasses = await p.evaluate(()=>{const s=new Set();for(const sh of document.styleSheets)for(const r of sh.cssRules){if(r.selectorText)(r.selectorText.match(/\.[A-Za-z0-9_-]+/g)||[]).forEach(c=>s.add(c.slice(1)));}return [...s];});
  console.log('still unused:', cssClasses.filter(c=>!new Set(arr).has(c)).join(', '));
  await b.close();
})();
