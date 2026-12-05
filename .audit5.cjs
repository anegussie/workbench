const puppeteer = require('puppeteer');
(async () => {
  const b = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'] });
  const p = await b.newPage();
  await p.goto('file:///Users/mymac/tt/periodic-table.html', { waitUntil: 'domcontentloaded' });
  await new Promise(r => setTimeout(r, 600));
  for (const tab of ['chem','data','eng','phys','tools','mats','trends']) {
    const res = await p.evaluate(t => {
      document.querySelector('.tab[data-tab="'+t+'"]').click();
      const v = document.getElementById(t+'-view');
      const hits = [];
      const walk = el => {
        if (!el) return;
        if (el.children.length === 0 && /NaN|undefined|Infinity/.test(el.textContent)) hits.push(el.outerHTML.slice(0,200));
        [...el.children].forEach(walk);
      };
      walk(v);
      return hits;
    }, tab);
    if (res.length) console.log('== ' + tab + ' ==\n' + res.join('\n'));
  }
  await b.close();
})();
