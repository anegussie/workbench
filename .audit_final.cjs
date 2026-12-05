const puppeteer = require('puppeteer');
(async () => {
  const browser = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'] });
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push('PAGEERROR: ' + e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push('CONSOLE: ' + m.text()); });
  await page.goto('file:///Users/mymac/tt/periodic-table.html', { waitUntil: 'networkidle0' });
  await new Promise(r => setTimeout(r, 400));

  const views = ['table','trends','chem','eng','mats','phys','tools','data'];
  const usedClasses = new Set();
  for (const v of views) {
    await page.click('.tab[data-tab="' + v + '"]');
    await new Promise(r => setTimeout(r, 350));
    const info = await page.evaluate(v => {
      const el = document.getElementById(v + '-view');
      const classes = [];
      document.querySelectorAll('[class]').forEach(n => n.classList.forEach(c => classes.push(c)));
      return {
        length: el.textContent.length,
        bad: (el.textContent.match(/NaN|undefined|Infinity|\bnull\b/g) || []).slice(0, 6),
        tables: el.querySelectorAll('table').length,
        classList: classes
      };
    }, v);
    info.classList.forEach(c => usedClasses.add(c));
    console.log(v.padEnd(7), 'chars', String(info.length).padStart(6), 'tables', String(info.tables).padStart(2), 'bad:', info.bad.length ? info.bad.join(', ') : 'none');
  }

  // dossier for every element: bad values only
  await page.click('.tab[data-tab="table"]');
  const dossierBad = await page.evaluate(() => {
    const out = [];
    ELEMENTS.forEach(e => {
      showDetail(e.z);
      const t = document.getElementById('db').textContent;
      const b = t.match(/NaN|undefined|Infinity|\bnull\b/);
      if (b) out.push(e.s + ': ' + t.slice(Math.max(0, t.indexOf(b[0]) - 25), t.indexOf(b[0]) + 10));
    });
    return out;
  });
  console.log('dossier bad values:', dossierBad.length ? JSON.stringify(dossierBad.slice(0, 10)) : 'none');

  // CSS rule-level duplicates
  const dupRules = await page.evaluate(() => {
    const sel = {};
    document.querySelectorAll('style').forEach(st => {
      st.textContent.replace(/([^\n{}]+)\{([^}]*)\}/g, (_, s, body) => {
        const key = s.trim();
        if (!key || key.startsWith('@') || key.includes('--')) return;
        sel[key] = (sel[key] || 0) + 1;
      });
    });
    return Object.entries(sel).filter(([k, n]) => n > 1);
  });
  console.log('duplicate selectors:', dupRules.map(([k,n]) => k+' x'+n).join(', '));

  // declared classes not present anywhere in DOM after full interaction
  const cssClasses = await page.evaluate(() => {
    const set = new Set();
    document.querySelectorAll('style').forEach(st => st.textContent.replace(/\.([a-zA-Z0-9_-]+)/g, (_, c) => set.add(c)));
    return [...set];
  });
  // also add classes created by interactions
  await page.evaluate(() => { state.compare=[1,8,26,79]; renderTable(); positionCompare(); });
  await page.evaluate(() => { state.trendMode='scatter'; state.tab='trends'; renderTrends(); });
  (await page.evaluate(() => { const s=[]; document.querySelectorAll('[class]').forEach(n=>n.classList.forEach(c=>s.push(c))); return s; })).forEach(c=>usedClasses.add(c));
  console.log('unused CSS classes:', cssClasses.filter(c => !usedClasses.has(c)).join(', '));

  console.log('JS errors during audit:', errors.length ? JSON.stringify(errors) : 'none');
  await browser.close();
})();
