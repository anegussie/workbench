const puppeteer = require('puppeteer');
(async () => {
  const b = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'] });
  const p = await b.newPage();
  const errs = [];
  p.on('pageerror', e => errs.push(e.message));
  await p.goto('file:///Users/mymac/tt/periodic-table.html', { waitUntil: 'networkidle0' });
  const res = await p.evaluate(() => {
    const bad = [];
    const scan = (label, html) => {
      const h = String(html);
      if (h.includes('undefined') || h.includes('NaN') || h.includes('Infinity')) bad.push([label, h.slice(0, 200)]);
    };
    for (const el of ELEMENTS) {
      try { showDetail(el); scan('dossier ' + el.s, document.getElementById('db').innerHTML); } catch (e) { scan('err ' + el.s, e.message); }
    }
    return { count: bad.length, sample: bad.slice(0, 30) };
  });
  console.log(JSON.stringify(res, null, 1).slice(0, 4000));
  console.log('errors:', errs);
  await b.close();
})().catch(e => console.error(e));
