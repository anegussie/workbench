const puppeteer = require('puppeteer');
(async () => {
  const browser = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'] });
  const page = await browser.newPage();
  page.on('pageerror', e => console.log('PAGEERROR:', e.message));
  await page.goto('file:///Users/mymac/tt/periodic-table.html', { waitUntil: 'networkidle0' });

  const tabs = ['trends','chem','eng','mats','phys','data'];
  for (const t of tabs) {
    await page.evaluate(t => switchTab(t), t);
    await new Promise(r => setTimeout(r, 400));
    const r = await page.evaluate(() => {
      const txt = document.querySelector('.view').textContent;
      const tables = [...document.querySelectorAll('table')].length;
      const svgs = [...document.querySelectorAll('svg')].length;
      return { tables, svgs, len: txt.length, bad: (txt.match(/NaN|undefined|Infinity|null/g)||[]).slice(0,5) };
    });
    console.log(t, JSON.stringify(r));
  }

  // data tab: check every row renders numeric columns and CSV export content
  await page.evaluate(() => switchTab('data'));
  const csv = await page.evaluate(() => {
    const cols = DATA_COLS;
    const rows = ELEMENTS.map(e => cols.map(c => String(e[c] === null || e[c] === undefined ? '' : e[c])).join(','));
    return { header: cols.join(','), sample: rows[0], badRows: rows.filter(r => /undefined|NaN/.test(r)).length };
  });
  console.log('CSV sample:', csv.sample.slice(0, 300));
  console.log('rows containing undefined/NaN:', csv.badRows);

  // keyboard shortcuts: does '/' focus search, Esc close dossier, etc.
  const shortcuts = await page.evaluate(() => {
    const src = document.querySelector('script').textContent;
    return (src.match(/if\(e\.key === '[^']+'/g) || []).join(', ');
  });
  console.log('keyboard handlers:', shortcuts);

  await browser.close();
})();
