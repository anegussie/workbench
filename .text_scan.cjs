const puppeteer = require('puppeteer');
(async () => {
  const b = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'] });
  const p = await b.newPage();
  const errs = [];
  p.on('pageerror', e => errs.push(e.message));
  await p.goto('file:///Users/mymac/tt/periodic-table.html', { waitUntil: 'networkidle0' });
  const bad = await p.evaluate(() => {
    const out = [];
    // every dossier
    for (const el of ELEMENTS) {
      showDetail(el);
      const txt = document.getElementById('db').textContent;
      if (/undefined|NaN|\bnull\b/.test(txt)) out.push('dossier ' + el.s + ': ' + txt.match(/.{0,60}(undefined|NaN|null).{0,60}/)[0]);
    }
    // tooltips
    for (const el of ELEMENTS) {
      showTT(el, 100, 100);
      const t = document.getElementById('tt').textContent;
      if (/undefined|NaN|null/.test(t)) out.push('tooltip ' + el.s + ': ' + t.slice(0, 80));
    }
    // compare table for all-z pairs sampled
    state.compare = [1, 26, 79, 92];
    document.getElementById('cp').classList.add('active');
    renderCompare();
    const cmp = document.getElementById('cc').textContent;
    if (/undefined|NaN|null/.test(cmp)) out.push('compare: ' + cmp.match(/.{0,60}(undefined|NaN|null).{0,60}/)[0]);
    return out;
  });
  console.log(bad.length ? bad.join('\n') : 'no bad values in dossiers/tooltips/compare');
  console.log('errors:', errs);
  await b.close();
})();
