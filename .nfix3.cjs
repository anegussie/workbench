const puppeteer = require('puppeteer');
(async () => {
  const b = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'] });
  const p = await b.newPage();
  await p.goto('file:///Users/mymac/tt/periodic-table.html', { waitUntil: 'domcontentloaded', timeout: 30000 });
  const out = await p.evaluate(() => {
    showDetail(ELEMENTS.find(e => e.z === 7));
    const h = document.getElementById('db').innerHTML;
    const i = h.indexOf('NaN');
    return h.slice(Math.max(0, i - 120), i + 220);
  });
  console.log(out);
  await b.close();
})().catch(e => console.error(e.message));
