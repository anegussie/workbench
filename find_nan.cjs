const puppeteer = require('/Users/mymac/node_modules/puppeteer');
(async () => {
  const b = await puppeteer.launch({args:['--no-sandbox']});
  const p = await b.newPage();
  await p.goto('file:///Users/mymac/tt/periodic-table.html', {waitUntil:'networkidle0'});
  const res = await p.evaluate(() => {
    const out = {};
    for (const t of ['chem','data','phys']) {
      switchTab(t);
      const view = document.getElementById(t + '-view');
      const hits = [];
      view.querySelectorAll('td,th,div,span,li').forEach(n => {
        if ((n.textContent||'').includes('NaN')) hits.push(n.outerHTML.slice(0,200));
      });
      out[t] = hits.slice(0,6);
    }
    return out;
  });
  for (const [t,h] of Object.entries(res)) { console.log('==',t); h.forEach(x=>console.log('  ',x)); }
  await b.close();
})();
