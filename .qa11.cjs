const puppeteer = require('puppeteer');
(async () => {
  const b = await puppeteer.launch({headless:'new', args:['--no-sandbox']});
  const p = await b.newPage();
  await p.setViewport({width:1600, height:1000});
  await p.goto('file:///Users/mymac/tt/periodic-table.html', {waitUntil:'networkidle0'});
  for(const tab of ['chem','eng','phys','data','tools','trends']){
    const res = await p.evaluate(tab => {
      const v = document.getElementById(tab+'-view');
      const hits = [];
      v.querySelectorAll('td, th, div, p, h2, h3, h4, li').forEach(n => {
        const t = n.textContent;
        if(/NaN|undefined|Infinity|\[object/.test(t) && n.children.length === 0) hits.push(t.slice(0,120));
      });
      return hits.slice(0,20);
    }, tab);
    console.log(tab, res.length, JSON.stringify(res).slice(0,1200));
  }
  // wide tables
  const wide = await p.evaluate(() => {
    const out = [];
    document.querySelectorAll('.view table, .mini-pt').forEach(t => {
      const w = t.getBoundingClientRect().width;
      const parent = t.closest('.view') ? t.closest('.view').querySelector('.qr-grid, .calc-grid, .scroll-x') : null;
      out.push([t.className, w, t.closest('.scroll-x') ? 'wrapped' : 'NOT wrapped']);
    });
    return out.filter(x => x[1] > 900);
  });
  console.log('WIDE TABLES', wide);
  await b.close();
})();
