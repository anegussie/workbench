const puppeteer = require('/Users/mymac/node_modules/puppeteer');
(async () => {
  const b = await puppeteer.launch({headless: 'new', args: ['--no-sandbox']});
  const p = await b.newPage();
  const errs = [];
  p.on('pageerror', e => errs.push('pageerror: ' + e.message));
  p.on('console', m => { if (m.type() === 'error') errs.push('console: ' + m.text()); });
  await p.goto('file:///Users/mymac/tt/periodic-table.html', {waitUntil: 'networkidle0'});

  /* --- full-text sweep of every tab and every dossier with a strict token regex --- */
  const rx = /(^|[^A-Za-z])(NaN|undefined|Infinity|null)([^A-Za-z]|$)/;
  const sweep = await p.evaluate(rxSrc => {
    const rx = eval(rxSrc);
    const bad = [];
    for (const t of TABS) {
      switchTab(t);
      const txt = document.getElementById(t + '-view').textContent;
      let i = txt.search(rx);
      if (i >= 0) bad.push({tab: t, context: txt.slice(Math.max(0, i - 70), i + 70).replace(/\s+/g, ' ')});
    }
    return bad;
  }, String(rx));
  console.log('tab text sweep:', sweep.length ? JSON.stringify(sweep) : 'clean');

  /* --- dossier sweep, all 118, exact tokens --- */
  const dos = await p.evaluate(() => {
    const rx = /(^|[^A-Za-z])(NaN|undefined|Infinity|null)([^A-Za-z]|$)/;
    const bad = [];
    for (let z = 1; z <= 118; z++) {
      showDetail(elByZ(z));
      const h = document.getElementById('db').textContent;
      const i = h.search(rx);
      if (i >= 0) bad.push(elByZ(z).s + ': ' + h.slice(Math.max(0, i - 60), i + 60).replace(/\s+/g, ' '));
    }
    closeDetail();
    return bad;
  });
  console.log('dossier sweep (118 elements):', dos.length ? dos.join('\n') : 'clean');

  /* --- tooltips for a sample of unusual elements --- */
  await p.evaluate(() => switchTab('table'));
  for (const s of ['H','C','Fe','U','Og','F','Pt','Sn','Tc','Re']) {
    const tt = await p.evaluate(s => { showTT(BY_S.get(s), document.querySelector('.cell[data-z="' + BY_S.get(s).z + '"]')); const t = document.getElementById('tt'); return t.textContent.replace(/\s+/g, ' '); }, s);
    console.log('  tooltip ' + s + ': ' + tt.slice(0, 220));
  }

  /* --- CSV export captured to disk and checked line by line --- */
  const csv = await p.evaluate(async () => {
    switchTab('data');
    const real = HTMLAnchorElement.prototype.click;
    let href = null;
    HTMLAnchorElement.prototype.click = function(){ if (this.href.startsWith('blob:')) href = this.href; };
    exportCSV();
    HTMLAnchorElement.prototype.click = real;
    const txt = await (await fetch(href)).text();
    return {name: href, text: txt};
  });
  require('fs').writeFileSync('/Users/mymac/tt/export_check.csv', csv.text);
  const lines = csv.text.split('\n');
  const header = lines[0].split(',');
  const csvRx = /(^|[^A-Za-z])(NaN|undefined|Infinity)([^A-Za-z]|$)/;
  const badLines = lines.map((l, i) => [i, l]).filter(([i, l]) => csvRx.test(l));
  console.log('CSV: ' + lines.length + ' lines, ' + header.length + ' columns, dup cols: ' + (header.filter((c, i, a) => a.indexOf(c) > i).join(',') || 'none') + ', bad rows: ' + badLines.length);
  console.log('CSV header first 200 chars: ' + header.slice(0, 40).join(','));
  console.log('CSV field count per line consistent?', lines.every(l => {
    // crude CSV-aware count: quoted fields may contain commas
    let n = 1, inQ = false;
    for (const ch of l) { if (ch === '"') inQ = !inQ; else if (ch === ',' && !inQ) n++; }
    return n === header.length;
  }));
  console.log('last line ends with newline?', csv.text.endsWith('\n'), 'trailing empty lines:', lines[lines.length-1] === '');

  /* --- real keystroke navigation --- */
  await p.evaluate(() => { switchTab('table'); state.compare = []; renderTable(); });
  await p.keyboard.press('/');
  console.log('key "/" focuses search:', await p.evaluate(() => document.activeElement.id === 'search'));
  await p.keyboard.type('Og');
  await p.keyboard.press('Enter');
  console.log('  after typing "Og", count:', await p.evaluate(() => document.getElementById('count').textContent));
  await p.evaluate(() => { document.getElementById('search').value = ''; document.getElementById('search').dispatchEvent(new Event('input')); document.querySelector('.cell[data-z="92"]').focus(); });
  await p.keyboard.press('Enter');
  const d0 = await p.evaluate(() => document.getElementById('dc').textContent.slice(0, 30));
  await p.keyboard.press('ArrowRight');
  const d1 = await p.evaluate(() => document.getElementById('dc').textContent.slice(0, 30));
  await p.keyboard.press('ArrowLeft');
  const d2 = await p.evaluate(() => document.getElementById('dc').textContent.slice(0, 30));
  console.log('  dossier nav U -> Pu? ', d0, '| next:', d1, '| prev:', d2);
  await p.keyboard.press('Escape');
  console.log('  Escape closes dossier:', await p.evaluate(() => !document.getElementById('dp').classList.contains('active')));
  // arrow-key tab switching works only when a tab button has focus (div role=tab)
  await p.evaluate(() => document.querySelectorAll('.tab')[2].focus());
  await p.keyboard.press('ArrowRight');
  console.log('  tab arrow moves tabs:', await p.evaluate(() => document.querySelector('.tab.active').dataset.tab));
  // grid arrow walking
  await p.evaluate(() => document.querySelector('.cell[data-z="26"]').focus());
  const walk = [];
  for (const k of ['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp']) { await p.keyboard.press(k); walk.push(await p.evaluate(() => document.activeElement.dataset.z)); }
  console.log('  grid walk from Fe (26):', walk.join(' -> '));

  /* --- filter dropdown interaction --- */
  await p.evaluate(() => { document.getElementById('search').value = 'metal'; document.getElementById('search').dispatchEvent(new Event('input')); });
  const filterSel = await p.evaluate(() => {
    const sel = document.querySelector("#filter");
    const out = [];
    for (const opt of sel.options) {
      sel.value = opt.value;
      sel.dispatchEvent(new Event('change'));
      out.push([opt.value || '(all)', document.getElementById('count').textContent]);
    }
    sel.value = ''; sel.dispatchEvent(new Event('change'));
    return out;
  });
  console.log('filter dropdown with query "metal":', filterSel.map(x => x[0] + '=' + x[1]).join('  '));

  /* --- URL hash round trip incl. filters, trends, compare --- */
  const hashCases = [
    '#q=mp%3E500%20density%3E10',
    '#f=transition&q=rho%3C8&v=mohs&T=K',
    '#tr=list&t=trends&cp=26,79',
    '#q=superconducting&f=noble',
    '{"q":"lanthanide"}',
    '#q=name=copper',
    '#q=bandgap%3E1&s=cost&order=desc'
  ];
  for (const h of hashCases) {
    const r = await p.evaluate(h => {
      location.hash = h; restoreHash(); renderTable();
      if (state.tab !== 'table') switchTab(state.tab);
      return {q: state.search, filter: state.filter, colorBy: state.colorBy, tempUnit: state.tempUnit, sortCol: state.sortCol, sortDir: state.sortDir, trendMode: state.trendMode, compare: state.compare, tab: state.tab, encoded: location.hash};
    }, h);
    console.log('  hash ' + h + ' -> ' + JSON.stringify(r));
  }

  /* --- responsive layouts, including the compare panel --- */
  await p.evaluate(() => { location.hash = ''; restoreHash(); state.compare = [26, 79, 78]; document.getElementById('cp').classList.add('active'); renderCompare(); positionCompare(); switchTab('table'); renderTable(); });
  for (const w of [1600, 1440, 1280, 1100, 980, 900, 760, 620, 480, 380]) {
    await p.setViewport({width: w, height: 900});
    const o = await p.evaluate(() => {
      const pt = document.getElementById('pt').getBoundingClientRect();
      const cp = document.getElementById('cp').getBoundingClientRect();
      return {vw: window.innerWidth, scrollW: document.documentElement.scrollWidth, gridW: Math.round(pt.width), gridRight: Math.round(pt.right), cpLeft: Math.round(cp.left), cpRight: Math.round(cp.right), cpVisible: getComputedStyle(document.getElementById('cp')).display !== 'none', bodyPad: getComputedStyle(document.body).paddingRight, cell: getComputedStyle(document.documentElement).getPropertyValue('--cell').trim(), headerWrap: document.querySelector('.controls').getBoundingClientRect().height};
    });
    const overlap = o.cpVisible && o.gridRight > o.cpLeft;
    console.log(`  ${w}px: scrollW=${o.scrollW} grid=${o.gridW} compare[${o.cpVisible ? o.cpLeft + '..' + o.cpRight : 'hidden'}]${overlap ? ' <-- OVERLAP' : ''}`);
    await p.screenshot({path: '/Users/mymac/tt/qa_r_' + w + '.png'});
  }

  /* --- print view --- */
  try { await p.emulate({media: 'print'}); } catch (e) { console.log('  emulateMedia unsupported:', e.message); }
  const printInfo = await p.evaluate(() => ({
    media: matchMedia('print').matches,
    hidden: ['#count', '#legend', '#tt', '#ibar', '#cp', '.tabs', '.controls'].map(sel => { const n = document.querySelector(sel); return sel + '=' + (n ? getComputedStyle(n).display : 'absent'); }),
    gridCols: getComputedStyle(document.getElementById('pt')).gridTemplateColumns,
    bg: getComputedStyle(document.body).backgroundColor,
    fg: getComputedStyle(document.body).color
  }));
  console.log('print media:', JSON.stringify(printInfo));
  try { await p.pdf({path: '/Users/mymac/tt/qa_print.pdf', format: 'A4'}); console.log('  pdf written'); } catch (e) { console.log('  pdf failed:', e.message); }
  await p.emulate({media: 'screen'});

  console.log('\npage errors:', errs.length ? errs.join('\n') : 'none');
  await b.close();
})();
