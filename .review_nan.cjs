const puppeteer = require('puppeteer');
(async () => {
  const b = await puppeteer.launch({args:['--no-sandbox']});
  const p = await b.newPage();
  await p.goto('file://'+process.cwd()+'/periodic-table.html', {waitUntil:'networkidle0'});
  const res = await p.evaluate(() => {
    const out = {};
    for (const tab of ['chem','data','tools','eng','phys','mats','trends']) {
      document.querySelector('.tab[data-tab="'+tab+'"]').click();
      const v = document.getElementById(tab+'-view');
      const hits = [];
      v.querySelectorAll('*').forEach(n => {
        if (n.children.length===0 && /NaN|undefined|Infinity/.test(n.textContent)) {
          hits.push({tag:n.tagName, cls:n.className, text:n.textContent.slice(0,80), ctx:(n.closest('.qr-section,.calc,.rule,.ind-card,.ds')? (n.closest('.qr-section,.calc,.rule,.ind-card,.ds')).querySelector('h4,h3')?.textContent||'' : '')});
        }
      });
      out[tab]=hits.slice(0,20);
    }
    return out;
  });
  console.log(JSON.stringify(res, null, 1));
  await b.close();
})();
