const puppeteer = require('puppeteer');
(async () => {
  const b = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'] });
  const p = await b.newPage();
  await p.goto('file:///Users/mymac/tt/periodic-table.html', { waitUntil: 'domcontentloaded', timeout: 30000 });
  const out = await p.evaluate(() => {
    const el = ELEMENTS.find(e => e.z === 7);
    showDetail(el);
    const h = document.getElementById('db').innerHTML;
    const hits = [];
    ['undefined', 'NaN', 'Infinity'].forEach(t => {
      let i = h.indexOf(t);
      while (i >= 0) { hits.push([t, h.slice(Math.max(0, i - 250), i + 120)]); i = h.indexOf(t, i + 1); }
    });
    return hits;
  });
  console.log(JSON.stringify(out, null, 1));
  await b.close();
})().catch(e => console.error(e.message));
