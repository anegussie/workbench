const puppeteer = require('puppeteer');
(async () => {
  const b = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'] });
  const p = await b.newPage();
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto('file:///Users/mymac/tt/periodic-table.html', { waitUntil: 'domcontentloaded', timeout: 30000 });
  const out = await p.evaluate(() => {
    const hits = [];
    for (const el of ELEMENTS) {
      try { showDetail(el); } catch (e) { hits.push([el.s, 'THREW: ' + e.message]); continue; }
      const h = document.getElementById('db').innerHTML;
      for (const t of ['undefined', 'NaN', 'Infinity']) {
        let i = h.indexOf(t);
        while (i >= 0) { hits.push([el.s, t, h.slice(Math.max(0, i - 90), i + 40)]); i = h.indexOf(t, i + 1); }
      }
    }
    return { count: hits.length, hits };
  });
  console.log(out.count);
  out.hits.slice(0, 40).forEach(h => console.log(h.join(' | ')));
  console.log('errors:', errs);
  await b.close();
})().catch(e => console.error(e.message));
