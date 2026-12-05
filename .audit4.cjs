const puppeteer = require('puppeteer');
(async () => {
  const b = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'] });
  const p = await b.newPage();
  await p.goto('file:///Users/mymac/tt/periodic-table.html', { waitUntil: 'domcontentloaded' });
  await new Promise(r => setTimeout(r, 600));
  const out = await p.evaluate(() => {
    document.querySelector('.tab[data-tab="chem"]').click();
    const nodes = [...document.querySelectorAll('#chem-view *')].filter(e => !e.children.length && /NaN/.test(e.textContent));
    return nodes.map(n => ({ tag: n.tagName, cls: n.className, html: n.outerHTML.slice(0,200), parent: n.parentElement.outerHTML.slice(0,400) }));
  });
  console.log(JSON.stringify(out, null, 1));
  // data tab NaN cell locations
  const d = await p.evaluate(() => {
    document.querySelector('.tab[data-tab="data"]').click();
    const rows = [...document.querySelectorAll('#data-view tbody tr')];
    const res = [];
    rows.forEach(r => {
      const z = r.dataset.z;
      r.children.forEach((c, i) => { if (/NaN/.test(c.textContent)) res.push({ z, col: DATA_COLS[i], val: c.textContent }); });
    });
    return res;
  });
  console.log('DATA NaN cells:', JSON.stringify(d));
  await b.close();
})();
