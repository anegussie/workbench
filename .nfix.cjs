const puppeteer = require('puppeteer');
(async () => {
  const b = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'] });
  const p = await b.newPage();
  await p.goto('file:///Users/mymac/tt/periodic-table.html', { waitUntil: 'domcontentloaded', timeout: 30000 });
  const out = await p.evaluate(() => {
    const el = ELEMENTS.find(e => e.z === 7);
    showDetail(el);
    const h = document.getElementById('db').innerHTML;
    const i = h.indexOf('undefined');
    return { found: i >= 0, snippet: h.slice(Math.max(0, i - 400), i + 250) };
  });
  console.log(out.found, '\n', out.snippet);
  await b.close();
})().catch(e => console.error(e.message));
