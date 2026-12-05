/* Full end-to-end QA pass over periodic-table.html */
const puppeteer = require('/Users/mymac/node_modules/puppeteer');

const P = [];  // problems found
function flag(area, msg){ P.push(area + ': ' + msg); }

(async () => {
  const browser = await puppeteer.launch({headless: 'new', args: ['--no-sandbox']});
  const page = await browser.newPage();
  const consoleErrors = [];
  page.on('pageerror', e => consoleErrors.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error') consoleErrors.push('console: ' + m.text()); });

  await page.goto('file:///Users/mymac/tt/periodic-table.html', {waitUntil: 'networkidle0'});

  /* ---------- A. every tab renders cleanly ---------- */
  const tabs = await page.evaluate(() => TABS.map(t => { switchTab(t); return t; }));
  for (const t of tabs) {
    const info = await page.evaluate(t => {
      const v = document.getElementById(t + '-view');
      const txt = v.textContent;
      return {
        len: txt.length,
        bad: (txt.match(/.{0,45}(NaN|undefined|Infinity|\[object Object\]|null(?![a-z]))/g) || []).slice(0, 6),
        svgs: [...v.querySelectorAll('svg')].map(s => s.outerHTML).filter(h => /NaN|undefined|Infinity/.test(h)).length,
        brokenImgTags: v.querySelectorAll('img').length
      };
    }, t);
    if (info.len < 200) flag('tab ' + t, 'renders almost no content (' + info.len + ' chars)');
    if (info.bad.length) flag('tab ' + t, 'bad tokens: ' + JSON.stringify(info.bad));
    if (info.svgs) flag('tab ' + t, info.svgs + ' svg(s) contain NaN/undefined coordinates');
    console.log('  tab ' + t + ': ' + info.len + ' chars text, ' + info.bad.length + ' bad tokens');
  }

  /* ---------- B. dossier for all 118 elements ---------- */
  await page.evaluate(() => switchTab('table'));
  const dossier = await page.evaluate(() => {
    const bad = [], emptySections = [];
    for (let z = 1; z <= 118; z++) {
      showDetail(elByZ(z));
      const html = document.getElementById('db').innerHTML;
      const txt = document.getElementById('db').textContent;
      const m = txt.match(/.{0,40}(NaN|undefined|Infinity|\[object Object\])/g);
      if (m) bad.push([z, m.slice(0, 3)]);
      const svgBad = (html.match(/(?:d|x|y|width|height|cx|cy)="[^"]*(?:NaN|undefined)[^"]*"/g) || []);
      if (svgBad.length) bad.push([z, 'svg ' + svgBad[0]]);
      const secs = [...document.querySelectorAll('#db .ds h3')].map(h => h.textContent.trim());
      if (!secs.length) emptySections.push(z);
    }
    closeDetail();
    return {bad, emptySections};
  });
  if (dossier.bad.length) flag('dossier', 'NaN/undefined found in ' + dossier.bad.length + ' element dossiers: ' + JSON.stringify(dossier.bad.slice(0, 10)));
  if (dossier.emptySections.length) flag('dossier', 'elements with an entirely empty dossier: ' + dossier.emptySections.join(','));
  console.log('  dossier scan: ' + dossier.bad.length + ' problem elements, ' + dossier.emptySections.length + ' empty dossiers');

  /* what does a dossier look like - field coverage */
  const coverage = await page.evaluate(() => {
    const z = 26; showDetail(elByZ(z));
    return [...document.querySelectorAll('#db .ds h3')].map(h => h.textContent.trim());
  });
  console.log('  Fe dossier sections:', coverage.join(' | '));

  /* ---------- C. tooltip ---------- */
  const ttSamples = await page.evaluate(() => {
    const out = [];
    for (const z of [1, 8, 26, 43, 84, 98, 118, 117]) {
      showTT(elByZ(z), 200, 200);
      out.push(elByZ(z).s + ' :: ' + document.getElementById('tt').textContent.replace(/\s+/g, ' '));
    }
    hideTT();
    return out;
  });
  ttSamples.forEach(s => { if (/NaN|undefined/.test(s)) flag('tooltip', s); console.log('  tt ' + s); });

  /* ---------- D. search: fuzz a realistic query set ---------- */
  const queries = [
    'Fe2O3', 'steel', 'conductor', 'wire', 'refractory', 'catalyst', 'battery', 'toxic',
    'mp>1500', 'bp<500', 'density between 8 and 20', 'risk>=6', 'group 12', 'period 6',
    'block p', 'phase liquid', 'cas 7440-44-0', 'cas 1332-10-1', 'sym=Xx', 'name=Iron',
    'lanthanide mp<1200', 'superconducting', 'ferromagnetic curie>300', 'semiconductor',
    'high thermal conductivity low density', 'abundant cheap', 'isotope half life > 1e6',
    'oxide', 'halide', 'alloy', 'strong light', 'neutron', 'electron config', 'discovered',
    '', '   ', '>', '<=', '=', 'and', 'the', 'qqqq', '138', '0', '-5'
  ];
  const qres = await page.evaluate(qs => qs.map(q => {
    state.search = q;
    const r = ELEMENTS.filter(matches).length;
    const parsed = parseQuery(q);
    return {q, hits: r, conds: parsed.conds, words: parsed.words};
  }), queries);
  await page.evaluate(() => { state.search = ''; renderTable(); });
  const zero = qres.filter(r => r.hits === 0 && r.q.trim() !== '');
  console.log('  queries returning 0 hits: ' + zero.map(r => JSON.stringify(r.q) + ' [' + r.words.join('|') + ']').join(', '));

  /* UI-level search: type into the box and confirm count updates */
  await page.evaluate(() => {
    const inp = document.getElementById('search');
    inp.value = 'mp>1800';
    inp.dispatchEvent(new Event('input'));
  });
  const c1 = await page.evaluate(() => document.getElementById('count').textContent);
  const hash1 = await page.evaluate(() => location.hash);
  await page.evaluate(() => { document.getElementById('resetBtn').click(); });
  const c2 = await page.evaluate(() => document.getElementById('count').textContent);
  console.log('  search via input -> ' + c1 + ', hash=' + hash1 + ', after reset ' + c2);

  /* ---------- E. URL state round trip ---------- */
  const roundTrip = await page.evaluate(() => {
    state.search = 'risk>=6'; state.filter = 'metal'; state.colorBy = 'rho'; state.cellValue = 'risk';
    state.tempUnit = 'C'; state.units = 'US'; state.compare = [26, 78]; state.trendProp = 'young';
    switchTab('tools'); renderTable();
    const h = location.hash;
    const saved = {search: state.search, filter: state.filter, colorBy: state.colorBy, cellValue: state.cellValue, tempUnit: state.tempUnit, units: state.units, compare: state.compare.slice(), trendProp: state.trendProp, tab: state.tab};
    // simulate reload by restoring from the hash into a clean state
    state.search = ''; state.filter = ''; state.colorBy = 'category'; state.cellValue = 'en';
    state.tempUnit = 'K'; state.units = 'SI'; state.compare = []; state.trendProp = 'en'; state.tab = 'table';
    restoreHash();
    return {hash: h, before: saved, after: {search: state.search, filter: state.filter, colorBy: state.colorBy, cellValue: state.cellValue, tempUnit: state.tempUnit, units: state.units, compare: state.compare, trendProp: state.trendProp, tab: state.tab}};
  });
  const keys = ['search', 'filter', 'colorBy', 'cellValue', 'tempUnit', 'units', 'compare', 'trendProp', 'tab'];
  const mismatch = keys.filter(k => JSON.stringify(roundTrip.before[k]) !== JSON.stringify(roundTrip.after[k]));
  if (mismatch.length) flag('url state', 'round-trip lost: ' + mismatch.map(k => k + '=' + roundTrip.before[k] + ' -> ' + roundTrip.after[k]).join(', '));
  console.log('  url round trip:', roundTrip.hash, mismatch.length ? 'MISMATCH ' + mismatch : 'ok');

  /* deep links actually applied on load */
  const deep = await browser.newPage();
  await deep.goto('file:///Users/mymac/tt/periodic-table.html#q=rho%3E10&c=rho&v=rho&T=F&t=data&tr=rho&cp=26-78', {waitUntil: 'networkidle0'});
  const deepState = await deep.evaluate(() => ({tab: state.tab, q: document.getElementById('search').value, cb: state.colorBy, cv: state.cellValue, T: state.tempUnit, tr: state.trendProp, cp: state.compare, activeTab: document.querySelector('.tab.active').dataset.tab, shown: document.getElementById('count').textContent}));
  console.log('  deep link state:', JSON.stringify(deepState));
  if (deepState.activeTab !== 'data') flag('deep link', 'tab from hash not activated (got ' + deepState.activeTab + ')');
  if (deepState.cp.length !== 2) flag('deep link', 'compare list not restored');
  await deep.close();

  /* ---------- F. trends tab ---------- */
  const trends = await page.evaluate(() => {
    switchTab('trends');
    const problems = [];
    for (const k of numProps()) {
      state.trendProp = k; renderTrends();
      const note = document.querySelector('.trend-note');
      const cells = document.querySelectorAll('.mini-cell').length;
      const hasData = ELEMENTS.filter(e => isNum(e[k])).length;
      const logFlag = note && /logarithmic/.test(note.textContent);
      const loOk = note.textContent.indexOf('Min: ') >= 0;
      if (cells !== 118) problems.push([k, 'grid cells ' + cells]);
      // verify the colour scale is monotonic w.r.t. value
      const samples = [...document.querySelectorAll('.mini-cell')].map(c => ({z: +c.dataset.z, bg: c.style.background, v: elByZ(+c.dataset.z)[k]}));
      const withVal = samples.filter(s => isNum(s.v)).sort((a, b) => a.v - b.v);
      let inversions = 0;
      for (let i = 1; i < withVal.length; i++) {
        const pa = rgbOf(withVal[i-1].bg), pb = rgbOf(withVal[i].bg);
        const lum = c => 0.299*c[0] + 0.587*c[1] + 0.114*c[2];
        if (lum(pb) < lum(pa) - 25) inversions++;
      }
      if (inversions > 3) problems.push([k, 'colour ramp not monotonic (' + inversions + ' inversions)']);
      void logFlag; void loOk;
    }
    return problems;
  });
  if (trends.length) flag('trends', JSON.stringify(trends));
  console.log('  trends sweep problems:', trends.length ? trends : 'none');

  /* trend mode persistence */
  const modeTest = await page.evaluate(() => {
    switchTab('trends');
    document.getElementById('trendMode').value = 'list';
    renderTrends();
    const wasList = !!document.querySelector('#trends-view table.sortable');
    document.getElementById('trendProp').value = 'mp';
    renderTrends();
    const stillList = !!document.querySelector('#trends-view table.sortable');
    return {wasList, stillList};
  });
  if (modeTest.wasList && !modeTest.stillList) flag('trends', 'display mode resets to grid when the property changes');
  console.log('  trend display mode:', JSON.stringify(modeTest));

  /* ---------- G. data tab sorting ---------- */
  const sorting = await page.evaluate(() => {
    switchTab('data');
    const res = [];
    for (const col of ['z', 's', 'n', 'cat', 'rho', 'en', 'i1', 'res', 'ppm', 'prod', 'half_y', 'mohs', 'phase', 'cas', 'natural']) {
      const ths = [...document.querySelectorAll('#dataTable th')];
      const idx = ths.findIndex(t => t.dataset.col === col);
      if (idx < 0) { res.push([col, 'column missing']); continue; }
      ths[idx].click();               // first click: should sort ascending
      const rows = [...document.querySelectorAll('#dataTable tbody tr')];
      const vals = rows.map(r => r.children[idx].textContent.trim());
      const nums = vals.map(v => parseFloat(String(v).replace(/,/g, '').match(/-?\d+(?:\.\d+)?(?:e-?\d+)?/)?.[0] ?? NaN));
      let okAsc = true;
      if (nums.every(n => !isNaN(n))) for (let i = 1; i < nums.length; i++) if (nums[i] < nums[i-1]) { okAsc = false; break; }
      else for (let i = 1; i < vals.length; i++) if (vals[i] < vals[i-1]) { okAsc = false; break; }
      res.push([col, okAsc ? 'asc ok' : 'ASCENDING SORT WRONG: ' + vals.slice(0, 6).join('/')]);
    }
    return res;
  });
  sorting.forEach(r => { if (r[1] !== 'asc ok') flag('data tab', r[0] + ' -> ' + r[1]); console.log('  data sort ' + r[0] + ': ' + r[1]); });

  /* ---------- H. CSV export ---------- */
  const csvInfo = await page.evaluate(async () => {
    const realClick = HTMLAnchorElement.prototype.click;
    let href = null, name = null;
    HTMLAnchorElement.prototype.click = function () { if (this.href.startsWith('blob:')) { href = this.href; name = this.download; } };
    exportCSV();
    HTMLAnchorElement.prototype.click = realClick;
    if (!href) return null;
    const txt = await (await fetch(href)).text();
    const lines = txt.split('\n');
    const header = lines[0].split(',');
    return {lines: lines.length, cols: header.length, dupCols: header.filter((c, i, a) => a.indexOf(c) > i), firstRow: lines[1].slice(0, 120), badTokens: (txt.match(/NaN|undefined|null|Infinity/g) || []).slice(0, 5), downloadName: name, commasUnquoted: lines.filter(l => l.split(',').length !== header.length).slice(0, 3)};
  });
  console.log('  CSV:', JSON.stringify(csvInfo));
  if (!csvInfo) flag('CSV export', 'could not capture the blob');
  else {
    if (csvInfo.lines !== 119) flag('CSV export', 'expected 119 lines (header + 118), got ' + csvInfo.lines);
    if (csvInfo.dupCols.length) flag('CSV export', 'duplicate columns: ' + csvInfo.dupCols.join(','));
    if (csvInfo.badTokens.length) flag('CSV export', 'bad tokens in output: ' + csvInfo.badTokens.join(','));
    if (csvInfo.commasUnquoted.length) flag('CSV export', 'rows with field-count mismatch: ' + csvInfo.commasUnquoted.length);
  }

  /* ---------- I. calculators ---------- */
  const calc = await page.evaluate(() => {
    switchTab('tools');
    const ids = ['formulaOut','solOut','gasOut','phaseOut','heatOut','actOut','htOut','phOut','alloyOut','vpOut','galOut','subOut','partOut','wireOut','insOut','percentOut','unitOut','goalOut','cellOut'];
    const missing = ids.filter(i => !document.getElementById(i));
    const bad = ids.filter(i => { const t = document.getElementById(i).textContent; return /NaN|undefined|Infinity|-\.000/.test(t); }).map(i => i + '=' + document.getElementById(i).textContent.slice(0, 60));
    return {missing, bad};
  });
  if (calc.missing.length) flag('calculators', 'missing output elements: ' + calc.missing.join(','));
  if (calc.bad.length) flag('calculators', 'bad default output: ' + calc.bad.join(' | '));
  console.log('  calculator defaults:', calc.missing.length ? 'missing ' + calc.missing : 'all present', calc.bad.length ? calc.bad : 'no NaN/undefined');

  /* numeric spot checks against hand-computed values */
  const spot = await page.evaluate(() => {
    tools.formula = 'Ca(OH)2'; formulaReport();
    const f = document.getElementById('formulaOut').textContent;
    tools.gFormula = 'CO2'; tools.gT = 298.15; tools.gTUnit = 'K'; tools.gP = 1; tools.gPUnit = 'atm'; tools.gMass = 44; gasReport();
    const g = document.getElementById('gasOut').textContent;
    tools.pEl = 'Fe'; tools.pT = 1000; tools.pTUnit = 'K'; phaseReport();
    const ph = document.getElementById('phaseOut').textContent;
    tools.wireM = 'Cu'; tools.wireAwg = 12; tools.wireL = 10; tools.wireI = 10; wireReport();
    const w = document.getElementById('wireOut').textContent;
    tools.phSpecies = 'CH3COOH'; tools.phC = 0.1; phReport();
    const pH = document.getElementById('phOut').textContent;
    tools.aIso = 'Co-60'; tools.aTime = 1; tools.aTimeUnit = 'y'; activityReport();
    const a = document.getElementById('actOut').textContent;
    return {formula: f.slice(0, 120), gas: g.slice(0, 220), phase: ph.slice(0, 160), wire: w.slice(0, 180), pH: pH.slice(0, 180), activity: a.slice(0, 180)};
  });

  console.log('  calculator spot checks:\n    ' + JSON.stringify(spot, null, 1).slice(0, 1200));

  /* keyboard nav */
  await page.evaluate(() => switchTab('table'));
  const nav = await page.evaluate(() => {
    const o = {};
    const key = k => document.dispatchEvent(new KeyboardEvent('keydown', {key: k}));
    key('/'); o.slash = document.activeElement.id;
    document.querySelector('.cell[data-z="26"]').focus();
    key('Enter'); o.opened = document.getElementById('dp').classList.contains('active');
    const before = document.getElementById('dc').textContent.slice(0, 30);
    key('ArrowRight'); const after = document.getElementById('dc').textContent.slice(0, 30);
    o.arrowSteps = before !== after;
    key('Escape'); o.closed = !document.getElementById('dp').classList.contains('active');
    const tab = document.querySelector('.tab[data-tab="table"]'); tab.focus(); key('ArrowRight');
    o.tabArrows = document.querySelector('.tab.active').dataset.tab;
    return o;
  });
  console.log('  keyboard:', JSON.stringify(nav));
  if (nav.slash !== 'search') flag('keyboard', 'slash key does not focus the search box');
  if (!nav.opened) flag('keyboard', 'Enter on a focused cell did not open the dossier');
  if (!nav.arrowSteps) flag('keyboard', 'arrow keys do not step through the dossier');
  if (nav.tabArrows !== 'trends') flag('keyboard', 'tab arrow navigation went to ' + nav.tabArrows);

  /* accessibility-ish basics */
  const a11y = await page.evaluate(() => ({
    imgsWithoutAlt: [...document.querySelectorAll('img')].filter(i => !i.alt).length,
    svgsWithoutAria: [...document.querySelectorAll('svg')].filter(s => !s.getAttribute('aria-label') && !s.getAttribute('role')).length,
    liveRegions: [...document.querySelectorAll('[aria-live]')].length,
    buttonsWithoutLabel: [...document.querySelectorAll('button')].filter(b => !b.textContent.trim() && !b.getAttribute('aria-label')).map(b => b.id)
  }));
  console.log('  a11y:', JSON.stringify(a11y));
  if (a11y.svgsWithoutAria > 0) flag('a11y', a11y.svgsWithoutAria + ' svg plots without aria-label');
  if (a11y.buttonsWithoutLabel.length) flag('a11y', 'buttons with no label: ' + a11y.buttonsWithoutLabel.join(','));

  /* ---------- J. responsive screenshots ---------- */
  await page.evaluate(() => switchTab('table'));
  for (const w of [420, 600, 720, 900, 1100, 1280, 1600]) {
    await page.setViewport({width: w, height: 900});
    const overlap = await page.evaluate(() => {
      const pt = document.getElementById('pt');
      const r = pt.getBoundingClientRect();
      const controls = document.querySelector('.controls').getBoundingClientRect();
      const legend = document.getElementById('legend').getBoundingClientRect();
      const ibar = document.querySelector('.ibar').getBoundingClientRect();
      const docW = Math.max(document.body.scrollWidth, document.documentElement.scrollWidth);
      return {grid: Math.round(r.width), viewport: window.innerWidth, bodyScrollW: docW, barBottom: Math.round(controls.bottom), legendTop: Math.round(legend.top), legendBottom: Math.round(legend.bottom), ibarBottom: Math.round(ibar.bottom), docBottom: document.body.scrollHeight};
    });
    const overflowing = overlap.bodyScrollW > overlap.viewport + 2;
    if (overflowing) flag('layout ' + w + 'px', 'horizontal page overflow: scrollWidth ' + overlap.bodyScrollW + ' > ' + overlap.viewport);
    console.log('  ' + w + 'px: grid ' + overlap.grid + ', page width ' + overlap.bodyScrollW);
    await page.screenshot({path: '/Users/mymac/tt/qa_' + w + '.png'});
  }
  await page.setViewport({width: 1280, height: 900});
  for (const t of TABS) { await page.evaluate(t => switchTab(t), t); await page.screenshot({path: '/Users/mymac/tt/qa_tab_' + t + '.png'}); }
  await page.evaluate(() => { switchTab('table'); showDetail(elByZ(26)); });
  await page.screenshot({path: '/Users/mymac/tt/qa_dossier.png'});
  await page.evaluate(() => { closeDetail(); state.compare = [26, 78, 79]; document.getElementById('cp').classList.add('active'); renderCompare(); positionCompare(); });
  await page.screenshot({path: '/Users/mymac/tt/qa_compare.png'});

  /* ---------- K. print rendering ---------- */
  await page.evaluate(() => { closeDetail(); switchTab('table'); });
  await page.emulateMedia({media: 'print'});
  const printInfo = await page.evaluate(() => {
    const vis = id => getComputedStyle(document.getElementById(id)).display;
    return {count: vis('count'), legend: vis('legend'), table: vis('pt'), tt: vis('tt'), cellW: getComputedStyle(document.getElementById('pt')).gridTemplateColumns};
  });
  console.log('  print media:', JSON.stringify(printInfo));
  await page.emulateMedia({media: 'screen'});

  console.log('\n=== console/page errors: ' + (consoleErrors.length ? consoleErrors.join('\n') : 'none'));
  console.log('\n=== PROBLEMS (' + P.length + ') ===');
  P.forEach(p => console.log(' * ' + p));
  await browser.close();
})().catch(e => { console.error('QA script failed:', e.message); process.exit(1); });
