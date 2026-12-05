const puppeteer = require('puppeteer');
(async () => {
  const browser = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'] });
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  await page.goto('file:///Users/mymac/tt/periodic-table.html', { waitUntil: 'domcontentloaded' });
  await new Promise(r => setTimeout(r, 600));

  // locate NaN occurrences per tab with element path
  for (const tab of ['table','trends','chem','eng','mats','phys','tools','data']) {
    await page.evaluate(t => document.querySelector('.tab[data-tab="'+t+'"]').click(), tab);
    await new Promise(r => setTimeout(r, 300));
    const hits = await page.evaluate(() => {
      const out = [];
      document.querySelectorAll('#'+state.tab+'-view *').forEach(el => {
        if (el.children.length === 0 && /\bNaN\b|\bundefined\b|\bInfinity\b/.test(el.textContent)) out.push(el.className + ' :: ' + el.textContent.slice(0,120));
      });
      return out;
    });
    if (hits.length) console.log('TAB', tab, '->', JSON.stringify(hits, null, 1));
  }

  // every dossier scanned for bad values
  const dossierIssues = await page.evaluate(() => {
    const bad = [];
    for (const e of ELEMENTS) {
      showDetail(e);
      const txt = document.getElementById('dp').innerText;
      const m = txt.match(/NaN|undefined|Infinity|null\b/g);
      if (m) bad.push(e.s + ': ' + m.join(','));
    }
    closeDetail();
    return bad;
  });
  console.log('DOSSIER ISSUES:', dossierIssues.length, JSON.stringify(dossierIssues.slice(0, 40)));

  // compare mode with all elements
  const cmpIssues = await page.evaluate(() => {
    state.compare = [1, 8, 26, 79, 118];
    renderCompare();
    document.getElementById('cp').classList.add('active');
    const txt = document.getElementById('cpanel').innerText;
    return (txt.match(/NaN|undefined|Infinity/g) || []).slice(0,20);
  });
  console.log('COMPARE ISSUES:', cmpIssues);

  // shells correctness spot check
  const shells = await page.evaluate(() => ELEMENTS.filter(e => ['H','He','Fe','Cu','La','U','Xe','Na','Cl','W','Pt'].includes(e.s)).map(e => e.s + ' ec=' + e.ec + ' shells=' + JSON.stringify(e.shells) + ' unpaired=' + e.unpaired + ' mu=' + e.mu_eff));
  console.log('SHELLS:', shells.join('\n  '));

  await browser.close();
  console.log('ERRORS:', errors);
})();
