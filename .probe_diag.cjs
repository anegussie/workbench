const puppeteer = require('puppeteer');
(async () => {
  const browser = await puppeteer.launch({headless: 'new', args: ['--no-sandbox']});
  const page = await browser.newPage();
  page.on('pageerror', e => console.log('PAGEERROR:', e.message, '\n', e.stack));
  page.on('console', m => console.log('[' + m.type() + ']', m.text()));
  await page.goto('file:///Users/mymac/tt/periodic-table.html', {waitUntil: 'networkidle0'});
  const names = ['ELEMENTS','PROPS','POS','CAT_COLORS','DERIVED','computeDerived','renderTable','PRESETS','state','ISOTOPES','init','matches','fmtVal'];
  const t = await page.evaluate(n => typeof n, ...[]);
  for (const n of names) {
    const v = await page.evaluate(x => typeof window[x] === 'undefined' ? 'undef/lexical' : typeof window[x], n);
    console.log(n, v);
  }
  await browser.close();
})();
