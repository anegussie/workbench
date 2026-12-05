const puppeteer = require('puppeteer');
(async () => {
  const browser = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'] });
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  await page.goto('file:///Users/mymac/tt/periodic-table.html', { waitUntil: 'domcontentloaded' });
  await new Promise(r => setTimeout(r, 800));

  // 1. tab coverage + bad-value scan
  const tabs = await page.evaluate(() => [...document.querySelectorAll('.tab')].map(t => t.dataset.tab));
  const tabIssues = {};
  for (const t of tabs) {
    await page.evaluate(tab => document.querySelector('.tab[data-tab="'+tab+'"]').click(), t);
    await new Promise(r => setTimeout(r, 400));
    const txt = await page.evaluate(() => document.body.innerText);
    const bad = (txt.match(/NaN|undefined|Infinity|null/g) || []).slice(0, 20);
    if (bad.length) tabIssues[t] = bad;
  }
  console.log('TAB BAD-VALUES:', JSON.stringify(tabIssues));

  // 2. duplicate ids
  const dupIds = await page.evaluate(() => {
    const seen = {}; const dup = [];
    document.querySelectorAll('[id]').forEach(el => { seen[el.id] = (seen[el.id]||0)+1; });
    for (const k in seen) if (seen[k] > 1) dup.push(k + ' x' + seen[k]);
    return dup;
  });
  console.log('DUPLICATE IDS:', dupIds);

  // 3. unused CSS classes across full UI
  await page.evaluate(() => { document.querySelector('.tab[data-tab="table"]').click(); });
  const usedClasses = await page.evaluate(() => {
    const set = new Set();
    document.querySelectorAll('*').forEach(el => el.classList.forEach(c => set.add(c)));
    document.querySelectorAll('.cell').forEach(el => { /* inline styles */ });
    // open every dossier
    window.ELEMENTS.forEach(e => { try { showDetail(e); } catch (err) {} });
    document.querySelectorAll('*').forEach(el => el.classList.forEach(c => set.add(c)));
    return [...set];
  });
  const cssClasses = await page.evaluate(() => {
    const set = new Set();
    for (const sheet of document.styleSheets) {
      for (const rule of sheet.cssRules) {
        if (rule.selectorText) (rule.selectorText.match(/\.[A-Za-z0-9_-]+/g) || []).forEach(c => set.add(c.slice(1)));
      }
    }
    return [...set];
  });
  console.log('UNUSED CLASSES:', cssClasses.filter(c => !usedClasses.has(c)).join(', '));

  // 4. search behaviour matrix
  const queries = [
    ['gas', 1], ['metalloid', 6], ['transition metal', 0], ['group 17', 7], ['block d', 0],
    ['boiling below 300', 0], ['melting point above 1500', 0], ['hardness 7', 0], ['mp between 500 and 1000', 0],
    ['atomic number 26', 1], ['z 26', 1], ['number 26', 1], ['not metal', 0], ['nonmetal', 0],
    ['half-life 4.5e9', 1], ['density about 8', 0], ['superconductor', 0], ['work function', 0],
    ['Cu Zn', 2], ['lanthanide', 15], ['actinide', 15], ['liquid', 2], ['gas', 1], ['solid', 0],
    ['phase gas', 11], ['period 3', 8], ['radioactive', 0], ['stable', 0], ['abundant crust', 0],
    ['Crust 10000 ppm', 1], ['teffus 5', 0], ['thermal diffusivity above 100', 0], ['Fermi level above 5', 0],
    ['lattice 5.4', 1], ['poisson 0.3', 0], ['curie 1000', 1], ['spin 1/2', 0], ['cas 7440', 1],
    ['Hf', 1], ['hafnium', 1], ['Os', 1], ['unpair 4', 0], ['oxide -2', 0], ['discovery 1800', 0],
    ['1913 Moseley', 1], ['GPa', 0], ['ppm', 0], ['approx density 11', 0], ['bp ~ 3000', 0], ['~5.4', 0]
  ];
  const results = [];
  for (const [q, exp] of queries) {
    await page.evaluate(() => document.querySelector('.tab[data-tab="table"]').click());
    const n = await page.evaluate(q => { state.search = q; renderTable(); return document.querySelectorAll('.cell').length; }, q);
    results.push([q, n, exp]);
  }
  console.log('SEARCH MATRIX (query, got, expect):');
  results.forEach(r => console.log('  ' + r[0] + ' -> ' + r[1] + (exp !== undefined ? ' (expected ~' + exp + ')' : '')));
  await browser.close();
  console.log('PAGE ERRORS:', errors);
})();
