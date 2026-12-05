const puppeteer = require('puppeteer');
(async () => {
  const b = await puppeteer.launch({ headless:'new', args:['--no-sandbox'] });
  const p = await b.newPage();
  await p.goto('file:///Users/mymac/tt/periodic-table.html', { waitUntil:'domcontentloaded' });
  await new Promise(r=>setTimeout(r,700));
  for(const t of ['table','trends','chem','eng','mats','phys','tools','data']) {
    await p.evaluate(t=>document.querySelector('.tab[data-tab="'+t+'"]').click(), t);
    await new Promise(r=>setTimeout(r,400));
  }
  const usedArr = await p.evaluate(() => {
    const set = new Set();
    const harvest = () => document.querySelectorAll('[class]').forEach(el => el.classList.forEach(c=>set.add(c)));
    harvest();
    state.compare=[1,26,79]; renderCompare(); document.getElementById('cp').classList.add('active'); harvest();
    for(const e of ELEMENTS){ showDetail(e); harvest(); }
    closeDetail(); harvest();
    state.trendMode='scatter'; renderTrends(); harvest();
    return [...set];
  });
  const used = new Set(usedArr);
  const cssClasses = await p.evaluate(() => {
    const set = new Set();
    for(const sheet of document.styleSheets) for(const rule of sheet.cssRules){
      if(rule.selectorText)(rule.selectorText.match(/\.[A-Za-z0-9_-]+/g)||[]).forEach(c=>set.add(c.slice(1)));
    }
    return [...set];
  });
  console.log('CSS classes never present in DOM:\n  ' + cssClasses.filter(c=>!used.has(c)).join(', '));
  await b.close();
})();
