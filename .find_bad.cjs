const puppeteer = require('puppeteer');
(async () => {
  const b = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'] });
  const p = await b.newPage();
  await p.goto('file:///Users/mymac/tt/periodic-table.html', { waitUntil: 'networkidle0' });
  await new Promise(r => setTimeout(r, 400));
  const hits = await p.evaluate(() => {
    const out = [];
    document.querySelector('.tab[data-tab="chem"]').click();
    document.querySelectorAll('#chem-view table').forEach((tb, i) => {
      const t = tb.textContent;
      if (/NaN|undefined/.test(t)) out.push('chem table ' + i + ': ' + t.slice(0, 60).replace(/\s+/g,' '));
    });
    document.querySelector('.tab[data-tab="data"]').click();
    const dt = document.getElementById('dataTable').textContent;
    const idx = dt.search(/NaN|undefined/);
    if (idx >= 0) out.push('data: ' + JSON.stringify(dt.slice(Math.max(0, idx-80), idx+60)));
    showDetail(1);
    const dbHtml = document.getElementById('db').innerHTML;
    const i2 = dbHtml.indexOf('undefined');
    out.push('dossier html around undefined: ' + JSON.stringify(dbHtml.slice(Math.max(0, i2-120), i2+80)));
    return out;
  });
  console.log(hits.join('\n'));
  await b.close();
})();
