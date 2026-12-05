const puppeteer = require('/Users/mymac/node_modules/puppeteer');
(async () => {
  const b = await puppeteer.launch({headless: 'new', args: ['--no-sandbox']});
  const p = await b.newPage();
  const errs = [];
  p.on('pageerror', e => errs.push('pageerror: ' + e.message));
  p.on('console', m => { if (m.type() === 'error') errs.push('console: ' + m.text()); });
  await p.goto('file:///Users/mymac/tt/periodic-table.html', {waitUntil: 'networkidle0'});

  /* ---- real keystroke navigation ---- */
  console.log('--- keyboard (real keystrokes) ---');
  await p.keyboard.press('/');
  console.log('  "/" focuses:', await p.evaluate(() => document.activeElement.id));
  await p.keyboard.type('Fe');
  console.log('  typed Fe -> count:', await p.evaluate(() => document.getElementById('count').textContent), 'hash:', await p.evaluate(() => location.hash));
  await p.evaluate(() => { document.getElementById('search').value = ''; document.getElementById('search').dispatchEvent(new Event('input')); document.querySelector('.cell[data-z="26"]').focus(); });
  await p.keyboard.press('Enter');
  console.log('  Enter opens dossier:', await p.evaluate(() => document.getElementById('dp').classList.contains('active')), 'title:', await p.evaluate(() => document.getElementById('dc').textContent.slice(0, 40)));
  await p.keyboard.press('ArrowRight');
  const after = await p.evaluate(() => document.getElementById('dc').textContent.slice(0, 40));
  console.log('  ArrowRight dossier now:', after);
  await p.keyboard.press('Escape');
  console.log('  Escape closes:', await p.evaluate(() => !document.getElementById('dp').classList.contains('active')));
  await p.evaluate(() => document.querySelector('.tab[data-tab="phys"]').focus());
  await p.keyboard.press('ArrowRight');
  console.log('  tab arrow -> active tab:', await p.evaluate(() => document.querySelector('.tab.active').dataset.tab));
  await p.evaluate(() => document.querySelector('.cell[data-z="3"]')?.focus());
  await p.keyboard.press('ArrowDown');
  console.log('  grid arrow down lands on z:', await p.evaluate(() => document.activeElement.dataset.z));
  // shift-click compare
  await p.evaluate(() => switchTab('table'));
  await p.keyboard.down('Shift');
  await p.click('.cell[data-z="26"]'); await p.click('.cell[data-z="78"]');
  await p.keyboard.up('Shift');
  console.log('  shift-click compare:', await p.evaluate(() => state.compare), 'panel visible:', await p.evaluate(() => document.getElementById('cp').classList.contains('active')));
  console.log('  compare panel position:', await p.evaluate(() => { const r = document.getElementById('cp').getBoundingClientRect(); return {left: Math.round(r.left), top: Math.round(r.top), width: Math.round(r.width)}; }));
  console.log('  table area vs panel:', await p.evaluate(() => { const t = document.getElementById('pt').getBoundingClientRect(); const c = document.getElementById('cp').getBoundingClientRect(); return {tableRight: Math.round(t.right), panelLeft: Math.round(c.left), overlap: t.right > c.left}; }));

  /* ---- no-results state ---- */
  await p.evaluate(() => { state.search = 'zzzz'; document.getElementById('search').value = 'zzzz'; renderTable(); });
  console.log('  no-results note:', await p.evaluate(() => ({count: document.getElementById('count').textContent, noteShown: !document.getElementById('emptyNote').hidden, noteText: document.getElementById('emptyNote').textContent})));
  await p.evaluate(() => document.getElementById('resetBtn').click());

  /* ---- presets ---- */
  const presetRes = await p.evaluate(() => {
    const out = [];
    document.querySelectorAll('#presets .chip').forEach(chip => {
      state.search = chip.dataset.q;
      const hits = ELEMENTS.filter(matches).length;
      out.push([chip.textContent, chip.dataset.q, hits]);
    });
    state.search = ''; renderTable();
    return out;
  });
  console.log('--- presets ---');
  presetRes.forEach(([label, q, hits]) => console.log(`  ${label.padEnd(22)} [${q}] -> ${hits}${hits === 0 ? '  <-- ZERO RESULTS' : ''}`));

  /* ---- saved filters survive a reload ---- */
  await p.evaluate(() => {
    state.search = 'bandgap>1'; document.getElementById('search').value = state.search; renderTable();
    document.getElementById('saveName').value = 'semiconductors';
    document.getElementById('saveFilter').click();
  });
  const p2 = await b.newPage();
  await p2.goto('file:///Users/mymac/tt/periodic-table.html', {waitUntil: 'networkidle0'});
  console.log('--- saved filter persistence ---');
  console.log('  localStorage:', await p2.evaluate(() => localStorage.getItem('ptSavedFilters')));
  console.log('  chips rendered:', await p2.evaluate(() => [...document.querySelectorAll('#savedChips .chip')].map(c => c.textContent)));
  await p2.evaluate(() => document.querySelector('#savedChips .chip[data-i]').click());
  console.log('  after clicking chip: search=', await p2.evaluate(() => state.search), 'count=', await p2.evaluate(() => document.getElementById('count').textContent), 'hash=', await p2.evaluate(() => location.hash));
  await p2.close();

  /* ---- tooltip behaviour ---- */
  await p.evaluate(() => switchTab('table'));
  await p.hover('.cell[data-z="26"]');
  const tt = await p.evaluate(() => { const t = document.getElementById('tt'); const r = t.getBoundingClientRect(); return {visible: t.style.display, text: t.textContent.replace(/\s+/g, ' '), right: Math.round(r.right), bottom: Math.round(r.bottom), viewportW: window.innerWidth}; });
  console.log('--- tooltip ---', JSON.stringify(tt));
  if (tt.right > tt.viewportW) console.log('  WARNING: tooltip can overflow the right edge');
  await p.mouse.move(5, 5);
  console.log('  hidden after mouseout:', await p.evaluate(() => document.getElementById('tt').style.display));

  /* ---- narrow viewport with compare panel ---- */
  for (const w of [900, 700, 500]) {
    await p.setViewport({width: w, height: 900});
    const o = await p.evaluate(() => {
      const cp = document.getElementById('cp'), pt = document.getElementById('pt');
      const cr = cp.getBoundingClientRect(), pr = pt.getBoundingClientRect();
      return {vw: window.innerWidth, cpDisplay: getComputedStyle(cp).display, cpLeft: Math.round(cr.left), cpWidth: Math.round(cr.width), tableRight: Math.round(pr.right), bodyPadRight: getComputedStyle(document.body).paddingRight, scrollW: document.documentElement.scrollWidth, wrapOverflowX: getComputedStyle(document.querySelector('.table-wrap')).overflowX};
    });
    console.log(`  ${w}px compare/table layout:`, JSON.stringify(o));
    await p.screenshot({path: '/Users/mymac/tt/qa_cmp_' + w + '.png'});
  }
  await p.setViewport({width: 1280, height: 900});

  /* ---- strict NaN scan over all views and dossiers ---- */
  const strictScan = await p.evaluate(() => {
    const bad = [];
    const rx = /(^|[^A-Za-z])(NaN|undefined|Infinity)([^A-Za-z]|$)/;
    for (const t of TABS) {
      switchTab(t);
      const txt = document.getElementById(t + '-view').textContent;
      const m = txt.match(rx);
      if (m) bad.push([t, txt.substr(Math.max(0, txt.indexOf(m[0]) - 60), 120)]);
    }
    for (let z = 1; z <= 118; z++) {
      showDetail(elByZ(z));
      const html = document.getElementById('db').innerHTML;
      const m = html.match(rx);
      if (m) bad.push(['dossier ' + elByZ(z).s, html.substr(Math.max(0, html.indexOf(m[0]) - 80), 160)]);
    }
    closeDetail();
    return bad;
  });
  console.log('--- strict NaN/undefined scan ---', strictScan.length ? JSON.stringify(strictScan, null, 1) : 'clean');

  /* ---- derived numbers sanity: spot-check a few computed values ---- */
  const derivedCheck = await p.evaluate(() => {
    const NA = 6.02214076e23;
    const checks = [];
    // molar volume = m / rho  (cm3/mol)
    for (const s of ['Fe', 'Al', 'Cu', 'Au', 'H']) {
      const e = BY_S.get(s);
      if (isNum(e.mvol) && isNum(e.m) && isNum(e.rho)) {
        const expect = e.m / e.rho;
        if (Math.abs(expect - e.mvol) / expect > 0.02) checks.push([s, 'mvol', e.mvol, expect]);
      }
    }
    // cond = 1/res (S/m vs ohm-m)
    for (const s of ['Cu', 'Ag', 'Al', 'Fe']) {
      const e = BY_S.get(s);
      if (isNum(e.res) && isNum(e.cond)) {
        const expect = 1 / e.res;
        if (Math.abs(expect - e.cond) / expect > 0.02) checks.push([s, 'cond', e.cond, expect]);
      }
    }
    // spec = young / rho (GPa/(g/cm3))
    for (const s of ['Al', 'Ti', 'Steel'.slice(0)]) {}
    for (const s of ['Al', 'Ti', 'Mg', 'C']) {
      const e = BY_S.get(s);
      if (isNum(e.young) && isNum(e.rho) && isNum(e.spec)) {
        const expect = e.young / e.rho;
        if (Math.abs(expect - e.spec) / expect > 0.05) checks.push([s, 'spec', e.spec, expect]);
      }
    }
    // tdiff = tc / (rho * cp_g * 1000)?  check units
    for (const s of ['Cu', 'Al', 'Fe']) {
      const e = BY_S.get(s);
      if (isNum(e.tdiff) && isNum(e.tc) && isNum(e.rho) && isNum(e.hc)) {
        const expect = e.tc / (e.rho * e.hc);      // J/(mol K) * 1e3? compute both
        const expect2 = e.tc * 1000 / (e.rho * e.hc);
        if (Math.abs(expect - e.tdiff) / expect > 0.05 && Math.abs(expect2 - e.tdiff) / expect2 > 0.05) checks.push([s, 'tdiff', e.tdiff, expect, expect2]);
      }
    }
    // vhc = rho * cp per volume
    for (const s of ['Fe', 'Cu']) {
      const e = BY_S.get(s);
      if (isNum(e.vhc) && isNum(e.rho) && isNum(e.hc)) {
        const expect = e.rho * e.hc / 100;  // depends on convention
        void expect;
        const expectJ = e.rho * (e.hc / 0.0602214) * 0; // skip
        void expectJ;
      }
    }
    return checks;
  });
  console.log('--- derived-value consistency (mvol, cond, spec, tdiff) ---', derivedCheck.length ? JSON.stringify(derivedCheck) : 'all consistent');

  console.log('\nerrors:', errs.length ? errs.join('\n') : 'none');
  await b.close();
})();
