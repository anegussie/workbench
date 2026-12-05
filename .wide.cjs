const puppeteer = require('puppeteer');
(async () => {
  const b = await puppeteer.launch({headless:'new', args:['--no-sandbox']});
  const p = await b.newPage();
  await p.setViewport({width:1440, height:900});
  await p.goto('file:///Users/mymac/tt/periodic-table.html', {waitUntil:'networkidle0'});
  for(const tab of ['trends','chem','eng','phys','tools','data']){
    await p.click('.tab[data-tab="'+tab+'"]');
    const res = await p.evaluate(() => {
      const out=[];
      document.querySelectorAll('.view table, .view .mini-pt').forEach(t => {
        const par = t.parentElement;
        const pr = par.getBoundingClientRect(), tr = t.getBoundingClientRect();
        if(tr.width > pr.width + 2) out.push([t.className, par.className, Math.round(tr.width), Math.round(pr.width), (t.querySelector('th')||{}).textContent]);
      });
      return out;
    });
    console.log('==', tab); res.forEach(r=>console.log('  ', r.join(' | ')));
  }
  await b.close();
})();
