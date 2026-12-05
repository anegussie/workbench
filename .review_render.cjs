const puppeteer = require('puppeteer');

(async () => {
  const browser = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'] });
  const page = await browser.newPage();
  const logs = [];
  page.on('console', m => { const t = m.text(); if (t && !logs.includes(`[${m.type()}] ${t}`)) logs.push(`[${m.type()}] ${t}`); });
  page.on('pageerror', e => logs.push('[pageerror] ' + e.message));
  await page.setViewport({ width: 1400, height: 900 });
  await page.goto('file://' + __dirname + '/periodic-table.html', { waitUntil: 'networkidle0' });

  console.log('=== console/errors ===');
  logs.forEach(l => console.log('  ' + l));

  const info = await page.evaluate(() => {
    const ids = [...document.querySelectorAll('[id]')].map(e => e.id);
    const dup = [];
    const seen = {};
    ids.forEach(i => { if (seen[i]) dup.push(i); seen[i] = 1; });
    const cells = [...document.querySelectorAll('#pt .cell')];
    const nonEmpty = cells.filter(c => !c.classList.contains('empty'));
    const missingGrid = cells.filter(c => !c.style.gridColumn || !c.style.gridRow).length;
    const imgsNoAlt = [...document.querySelectorAll('img')].filter(i => !i.alt).length;
    const ariaTabs = document.querySelectorAll('[role="tab"]').length;
    const tabpanels = document.querySelectorAll('[role="tabpanel"]').length;
    return {
      dupIds: dup,
      cells: cells.length,
      nonEmptyCells: nonEmpty.length,
      missingGrid,
      imgsNoAlt,
      ariaTabs,
      tabpanels,
      elementCount: (typeof ELEMENTS !== 'undefined') ? ELEMENTS.length : -1,
      countText: document.getElementById('count').textContent,
      legendItems: document.querySelectorAll('.legend-item').length,
    };
  });
  console.log('=== structure ===');
  console.log(JSON.stringify(info, null, 2));

  // data completeness
  const data = await page.evaluate(() => {
    const miss = {};
    ELEMENTS.forEach(e => {
      for (const k of ['z', 's', 'n', 'cat', 'blk', 'phase', 'per', 'grp', 'm', 'en', 'mp', 'bp', 'rho']) {
        if (e[k] === undefined || e[k] === null || e[k] === '') miss[k] = (miss[k] || 0) + 1;
      }
    });
    const badGrid = ELEMENTS.filter(e => !e.per || !e.grp).map(e => e.s);
    const noName = ELEMENTS.filter(e => !e.n).map(e => e.s);
    const keyCounts = {};
    ELEMENTS.forEach(e => Object.keys(e).forEach(k => keyCounts[k] = (keyCounts[k]||0)+1));
    const dupZ = [];
    const zs = ELEMENTS.map(e => e.z);
    if (new Set(zs).size !== zs.length) dupZ.push('duplicate z');
    return { missing: miss, badGrid: badGrid.slice(0, 20), noName, dupZ, keys: Object.keys(ELEMENTS[0]).length };
  });
  console.log('=== data ===');
  console.log(JSON.stringify(data, null, 2));

  // tab views
  for (const t of ['trends', 'chem', 'eng', 'mats', 'phys', 'tools', 'data']) {
    await page.evaluate(t => document.querySelector(`[data-tab="${t}"]`).click(), t);
    const r = await page.evaluate(t => {
      const v = document.getElementById(t + '-view');
      return { text: v.textContent.length, svg: v.querySelectorAll('svg').length, broken: /undefined|NaN|\[object Object\]/.test(v.textContent) };
    }, t);
    console.log(`tab ${t}: ${r.text} chars, ${r.svg} svg, nan/undefined=${r.broken}`);
  }

  // interactions
  await page.evaluate(() => document.querySelector('[data-tab="table"]').click());
  const searchTests = ['iron', '26', 'mp>1500', 'rho<5', 'bandgap>1', 'ferromagnetic', 'zzzz', 'transition'];
  for (const q of searchTests) {
    const r = await page.evaluate(q => {
      const inp = document.getElementById('search');
      inp.value = q; inp.dispatchEvent(new Event('input'));
      return { count: document.getElementById('count').textContent, matches: document.querySelectorAll('.cell.match').length };
    }, q);
    console.log(`search "${q}": ${r.count} | match cells ${r.matches}`);
  }

  const colorBy = await page.evaluate(() => [...document.getElementById('colorBy').options].map(o => o.value));
  console.log('colorBy options:', colorBy.join(', '));

  // open a detail modal for a tricky element (e.g. 118 Og, 99 Es, 8 Ac)
  for (const z of [1, 8, 26, 95, 118]) {
    const r = await page.evaluate(z => {
      const el = ELEMENTS.find(e => e.z === z);
      showDetail(el);
      const txt = document.getElementById('dc').textContent;
      return { z, len: txt.length, bad: /undefined|NaN|\[object Object\]|null/.test(txt) };
    }, z);
    console.log(`detail z=${r.z}: ${r.len} chars, suspicious=${r.bad}`);
  }

  await page.evaluate(() => closeDetail());
  await page.screenshot({ path: __dirname + '/.review_render_table.png', fullPage: false });

  console.log('=== errors after interactions ===');
  logs.forEach(l => console.log('  ' + l));
  await browser.close();
})();
