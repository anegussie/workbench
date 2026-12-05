/* Comprehensive E2E verification of periodic-table.html */
const puppeteer = require('/Users/mymac/node_modules/puppeteer');

const ERRORS = [];
function log(...a){ console.log(...a); }

(async () => {
  const browser = await puppeteer.launch({headless: 'new', args: ['--no-sandbox']});
  const page = await browser.newPage();
  page.on('pageerror', e => ERRORS.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error') ERRORS.push('console.error: ' + m.text()); });

  await page.goto('file:///Users/mymac/tt/periodic-table.html', {waitUntil: 'networkidle0'});

  /* ---------- 1. baseline ---------- */
  const base = await page.evaluate(() => ({
    count: document.getElementById('count').textContent,
    cells: document.querySelectorAll('.cell').length,
    props: numProps().length,
    tabs: [...document.querySelectorAll('.tab')].map(t => t.dataset.tab),
    views: TABS.map(t => !!document.getElementById(t + '-view')),
    filterOpts: [...document.getElementById('filter').options].map(o => o.value),
    colorOpts: [...document.getElementById('colorBy').options].length,
    cellOpts: [...document.getElementById('cellValue').options].length,
    dupPropKeys: numProps().filter((k,i,a) => a.indexOf(k) > i),
    casMissing: ELEMENTS.filter(e => !e.cas).map(e => e.s),
    badCas: ELEMENTS.filter(e => !/^\d+-\d+-\d+$/.test(e.cas || '')).map(e => e.s + ':' + e.cas),
    known: [
      ['Fe','mp',1811],['Fe','rho',7.874],['Cu','res',1.68e-8],['W','mp',3695],
      ['C','bp',3900],['He','bp',4.22],['Au','rho',19.3],['Si','bandgap',1.12],
      ['Fe','i1',7.874],['Na','mp',373.4],['Ca','cas','7440-12-2'],['H','cas','12385-13-6'],
      ['Os','rho',22.59],['La','cat','lanthanide'],['Ac','cat','actinide'],
    ].map(([s,k,v]) => { const e = BY_S.get(s); return [s+'.'+k, String(e[k]), String(v), String(e[k]) === String(v)]; })
      .filter(r => !r[3])
  }));
  log('[1] baseline:', base.count, '|', base.cells, 'cells |', base.props, 'numeric props | tabs', base.tabs.join(','));
  log('[1] PROPS duplicate keys:', base.dupPropKeys.length ? base.dupPropKeys : 'none');
  log('[1] CAS missing/malformed:', base.casMissing.length ? base.casMissing : 'none', base.badCas.length ? base.badCas : '');
  log('[1] data spot-check mismatches:', base.known.length ? base.known : 'all match');

  /* ---------- 2. PROPS min/max consistency with actual data (legend + colour scale) ---------- */
  const propRanges = await page.evaluate(() => {
    const out = [];
    for(const k of numProps()){
      const p = PROPS[k];
      const vals = ELEMENTS.map(e => e[k]).filter(v => typeof v === 'number' && isFinite(v));
      if(!vals.length){ out.push([k, 'no data', p.min, p.max]); continue; }
      const lo = Math.min(...vals), hi = Math.max(...vals);
      const badLo = p.min == null || Math.abs(p.min - lo) > 1e-9 * Math.max(1, Math.abs(lo));
      const badHi = p.max == null || Math.abs(p.max - hi) > 1e-9 * Math.max(1, Math.abs(hi));
      if(badLo || badHi) out.push([k, lo + ' .. ' + hi, p.min + ' .. ' + p.max]);
    }
    return out;
  });
  log('[2] props whose declared min/max do not match the data:', propRanges.length ? propRanges : 'none');

  /* ---------- 3. search parsing ---------- */
  const queries = [
    'Fe', 'cu', 'iron', 'alkaline earth', 'rare earth', 'mp>1500', 'mp > 1500', 'MP > 1500',
    'melting point > 1000', 'density < 5', 'risk>=6', 'bandgap>1', 'z>100', 'half-life > 1000',
    'mp>1500, transition', 'cas 7440-12-2', 'cas 1332-10-1', 'cas=7439-26-0', 'group 17',
    'period 2', 'block d', 'phase gas', 'superconductor', 'refractory', 'battery', 'wire',
    'strong', 'work function', 'high melting point', 'liquid at 25 C', 'best conductor',
    'magnet', 'isotope', 'toxic', 'cheap', 'recyclable', 'bcc', 'fcc', 'hcp',
    'young modulus > 100', 'between 500 and 1000 mp', 'mp between 500 and 1000',
    'atomic number 8', 'specific heat', 'thermal conductivity > 100', 'supply risk >= 6',
    'halogen', 'noble gas', 'metalloid', 'post-transition', 'semiiconductor', 'zzzz',
    '==', '>><', '', ' ', '1', '118', 'H2O', 'gold price', 'discovered 1800'
  ];
  const qResults = await page.evaluate(qs => qs.map(q => {
    state.search = q;
    const r = ELEMENTS.filter(matches).length;
    const parsed = parseQuery(q);
    return [q, r, parsed.conds.length, parsed.words.length];
  }), queries);
  log('[3] query -> hits (conds, words):');
  for(const [q, r, c, w] of qResults) log('    ' + JSON.stringify(q) + ' -> ' + r + '  (conds ' + c + ', words ' + w + ')');
  await page.evaluate(() => { state.search = ''; renderTable(); });

  /* ---------- 4. filter dropdown vs search flags ---------- */
  const filterCheck = await page.evaluate(() => {
    const sel = document.getElementById('filter');
    const out = [];
    for(const opt of sel.options){
      const v = opt.value;
      if(!v) { continue; }
      sel.value = v;
      sel.dispatchEvent(new Event('change'));
      out.push([v, document.getElementById('count').textContent]);
    }
    sel.value = ''; sel.dispatchEvent(new Event('change'));
    return out;
  });
  log('[4] filter dropdown counts:', filterCheck.map(x => x[0] + '=' + x[1]).join(', '));

  /* ---------- 5. URL hash round trip ---------- */
  const hashCases = [
    '#q=rho%3E5&c=rho&v=rho&T=C&U=US&cp=26-78-79&tr=young&t=trends',
    '#f=metal&q=noble&c=block',
    '#t=data&tr=rho&v=mohs&T=F&U=US',
    '{"q":"superconductor","c":"category","T":"C"}',   // legacy JSON blob
    '#q=&c=bogusprop&v=nope&T=X&tr=nope&cp=999-1-300',
    '#nonsense=1'
  ];
  const hashRes = [];
  for(const h of hashCases){
    await page.evaluate(hh => { history.replaceState(null, '', location.pathname + hh); restoreHash(); renderTable(); if(state.tab !== 'table') switchTab(state.tab); }, h);
    const st = await page.evaluate(() => ({
      tab: state.tab, q: document.getElementById('search').value, f: document.getElementById('filter').value,
      c: state.colorBy, v: state.cellValue, T: state.tempUnit, U: state.units, tr: state.trendProp,
      cp: state.compare.slice(), hits: document.getElementById('count').textContent,
      cpActive: document.getElementById('cp').classList.contains('active'),
      newHash: location.hash
    }));
    hashRes.push([h, st]);
  }
  log('[5] hash round trip:');
  for(const [h, st] of hashRes) log('    ' + h + '\n       -> ' + JSON.stringify(st));

  /* ---------- 6. controls update the hash ---------- */
  await page.evaluate(() => { history.replaceState(null, '', location.pathname); state.tab='table'; renderTable(); });
  const ctrlHash = await page.evaluate(() => {
    document.getElementById('search').value = 'mp>1800'; document.getElementById('search').dispatchEvent(new Event('input'));
    document.getElementById('colorBy').value = 'mp'; document.getElementById('colorBy').dispatchEvent(new Event('change'));
    document.getElementById('cellValue').value = 'mp'; document.getElementById('cellValue').dispatchEvent(new Event('change'));
    document.getElementById('tempUnit').value = 'C'; document.getElementById('tempUnit').dispatchEvent(new Event('change'));
    document.getElementById('unitsSys').value = 'US'; document.getElementById('unitsSys').dispatchEvent(new Event('change'));
    return location.hash;
  });
  log('[6] hash after UI interaction:', ctrlHash);

  /* ---------- 7. saved filters ---------- */
  const saved = await page.evaluate(() => {
    document.getElementById('saveName').value = 'refractories';
    document.getElementById('saveFilter').click();
    const chips = [...document.querySelectorAll('#savedChips .chip')].map(c => c.textContent);
    document.getElementById('resetBtn').click();
    document.querySelector('#savedChips .chip[data-i]').click();
    return {chips, restoredSearch: document.getElementById('search').value, count: document.getElementById('count').textContent, ls: localStorage.getItem('ptSavedFilters')};
  });
  log('[7] saved filters:', JSON.stringify(saved));

  /* ---------- 8. trends tab: every property, log-scale flag, mode persistence ---------- */
  const trends = await page.evaluate(() => {
    switchTab('trends');
    const problems = [];
    const logs = [];
    for(const k of numProps()){
      state.trendProp = k;
      renderTrends();
      const txt = document.getElementById('trends-view').textContent;
      if(/NaN|undefined|Infinity|null/.test(txt)) problems.push([k, (txt.match(/.{0,60}(NaN|undefined|Infinity|null).{0,60}/)||[''])[0]]);
      const note = document.querySelector('.trend-note');
      if(note && /logarithmic/.test(note.textContent)) logs.push(k);
      const cells = document.querySelectorAll('.mini-cell').length;
      if(cells !== 118 && k !== 'z') problems.push([k, 'grid cells ' + cells]);
    }
    // does list mode survive a property change?
    state.trendProp = 'en'; renderTrends();
    document.getElementById('trendMode').value = 'list';
    renderTrends();
    const wasList = !!document.querySelector('.qr-table.sortable');
    document.getElementById('trendProp').value = 'rho';
    renderTrends();
    const stillList = !!document.querySelector('.qr-table.sortable');
    return {problems: problems.slice(0, 20), logScaleProps: logs, trendModeSticky: wasList && stillList, wasList, stillList};
  });
  log('[7b/8] trends problems:', trends.problems.length ? trends.problems : 'none');
  log('[8] properties rendered on a log scale:', trends.logScaleProps.join(', '));
  log('[8] trend display mode after changing property:', trends.wasList ? 'list selected' : 'grid', '-> still list?', trends.stillList, '(sticky:', trends.trendModeSticky + ')');

  /* ---------- 9. data tab sorting ---------- */
  const dataSort = await page.evaluate(() => {
    switchTab('data');
    const res = [];
    for(const col of ['z', 'rho', 'en', 'name', 'n', 'cas', 'mohs', 'res', 'prod', 'phase']){
      const th = document.querySelector('#dataTable th[data-col="' + col + '"]');
      if(!th){ res.push([col, 'missing column']); continue; }
      th.click();
      const first = document.querySelector('#dataTable tbody tr').children[[...document.querySelectorAll('#dataTable th')].findIndex(x => x.dataset.col === col)].textContent;
      th.click();
      const last = document.querySelector('#dataTable tbody tr').children[[...document.querySelectorAll('#dataTable th')].findIndex(x => x.dataset.col === col)].textContent;
      res.push([col, 'asc-first=' + first, 'desc-last=' + last]);
    }
    return {rows: document.querySelectorAll('#dataTable tbody tr').length, cols: document.querySelectorAll('#dataTable th').length, res};
  });
  log('[9] data tab:', dataSort.rows, 'rows x', dataSort.cols, 'cols');
  for(const r of dataSort.res) log('    ', r.join(' | '));

  /* ---------- 10. CSV export ---------- */
  const csv = await page.evaluate(async () => {
    const origClick = HTMLAnchorElement.prototype.click;
    let href = null;
    HTMLAnchorElement.prototype.click = function(){ if(this.href.startsWith('blob:')) href = this.href; };
    exportCSV();
    HTMLAnchorElement.prototype.click = origClick;
    if(!href) return null;
    const r = await fetch(href);
    const txt = await r.text();
    const lines = txt.split('\n');
    const header = lines[0].split(',');
    const badTokens = [];
    lines.forEach((l, i) => { if(/NaN|undefined|Infinity|null/.test(l)) badTokens.push(i + ': ' + l.slice(0, 80)); });
    return {lines: lines.length, columns: header.length, dupCols: header.filter((c,i,a)=>a.indexOf(c)>i), header: header.join(','), badTokens: badTokens.slice(0, 5), filename: 'periodic-table-data.csv'};
  });
  log('[10] CSV export:', JSON.stringify(csv));

  /* ---------- 11. compare panel + its CSV ---------- */
  const cmp = await page.evaluate(async () => {
    state.compare = [26, 78, 79, 3];
    document.getElementById('cp').classList.add('active');
    renderCompare();
    const txt = document.getElementById('cc').textContent;
    const origClick = HTMLAnchorElement.prototype.click;
    let href = null;
    HTMLAnchorElement.prototype.click = function(){ if(this.href.startsWith('blob:')) href = this.href; };
    document.getElementById('cmpExport').click();
    HTMLAnchorElement.prototype.click = origClick;
    const body = href ? await (await fetch(href)).text() : '';
    return {bad: /NaN|undefined|Infinity/.test(txt) ? txt.match(/.{0,40}(NaN|undefined|Infinity).{0,40}/) : null, rows: body.split('\n').length, csvCols: body.split('\n')[0].split(',').length, sample: body.split('\n').slice(0,4)};
  });
  log('[11] compare panel:', JSON.stringify(cmp));

  /* ---------- 12. dossier for every element ---------- */
  const dossier = await page.evaluate(() => {
    const bad = [], svgBad = [], missing = [];
    for(let z = 1; z <= 118; z++){
      showDetail(elByZ(z));
      const db = document.getElementById('db');
      const txt = db.textContent;
      const m = txt.match(/.{0,45}(NaN|undefined|Infinity|null).{0,45}/g);
      if(m) bad.push([z, m[0]]);
      const html = db.innerHTML;
      const nums = html.match(/(?:x|y|width|height|cx|cy|d)="[^"]*(?:NaN|undefined|Infinity)[^"]*"/g);
      if(nums) svgBad.push([z, nums.slice(0, 2)]);
      // sections that should exist for some elements
      const has = s => html.includes(s);
      if(!has('Failure modes')) missing.push([z, 'failure section']);
      if(/\bbars\b/.test('')) {}
    }
    closeDetail();
    return {bad: bad.slice(0, 25), badCount: bad.length, svgBad: svgBad.slice(0, 10), plots: {
      iePlots: ELEMENTS.filter(e => (e.ies||[]).length >= 3).length,
      vpPlots: ELEMENTS.filter(e => (e.vp||[]).length >= 2).length,
      ionRadii: ELEMENTS.filter(e => ION_RADII[e.s]).length,
      redox: ELEMENTS.filter(e => (e.redox||[]).length).length
    }};
  });
  log('[12] dossier NaN/undefined occurrences:', dossier.badCount);
  if(dossier.bad.length) dossier.bad.forEach(b => log('     z=' + b[0], b[1]));
  log('[12] malformed SVG attrs:', dossier.svgBad.length ? dossier.svgBad : 'none');
  log('[12] coverage:', JSON.stringify(dossier.plots));

  /* tooltip sanity across a few odd elements */
  const tt = await page.evaluate(() => {
    const out = [];
    for(const z of [1, 8, 26, 43, 84, 118, 98]){
      showTT(elByZ(z), 100, 100);
      out.push(elByZ(z).s + ': ' + document.getElementById('tt').textContent.replace(/\s+/g, ' '));
    }
    hideTT();
    return out;
  });
  log('[12b] tooltip samples:'); tt.forEach(t => log('     ', t));

  /* ---------- 13. tools / calculators ---------- */
  const tools = await page.evaluate(() => {
    switchTab('tools');
    const reportFns = Object.keys(window).filter(k => /[A-Za-z]+Report$/.test(k) && typeof window[k] === 'function');
    const thrown = [];
    reportFns.forEach(f => { try { window[f](); } catch(e){ thrown.push(f + ': ' + e.message); } });
    const txt = document.getElementById('tools-view').textContent;
    return {count: reportFns.length, thrown, nan: (txt.match(/.{0,50}(NaN|undefined|Infinity).{0,50}/g) || []).slice(0, 8)};
  });
  log('[13] calculator reports:', tools.count, 'thrown:', tools.thrown.length ? tools.thrown : 'none', 'NaN in output:', tools.nan.length ? tools.nan : 'none');

  const edge = await page.evaluate(() => {
    tools.formula = ''; tools.gasP = 0; tools.gasV = 0; tools.gasT = 0; tools.phaseT = -5; tools.vpT = 0;
    tools.heatM = ''; tools.cellA = ''; tools.cellB = ''; tools.ph = 0; tools.part = '';
    tools.wireAwg = 0; tools.wireL = 0; tools.insD = 0; tools.pct = ''; tools.alloy = ''; tools.unit = '';
    tools.subProp = 'vickers'; tools.galA = ''; tools.galB = '';
    Object.keys(window).filter(k => /[A-Za-z]+Report$/.test(k) && typeof window[k] === 'function').forEach(f => { try { window[f](); } catch(e) {} });
    const txt = document.getElementById('tools-view').textContent;
    return (txt.match(/.{0,40}(NaN|undefined|Infinity).{0,40}/g) || []).slice(0, 10);
  });
  log('[13b] NaN with blank/zero inputs:', edge.length ? edge : 'none');

  /* spot-check a few calculations against hand computation */
  const calcCheck = await page.evaluate(() => {
    tools.formula = 'Fe2O3'; formulaReport();
    tools.gasP = 1; tools.gasV = 22.414; tools.gasT = 273.15; gasReport();
    tools.phaseT = 300; phaseReport();
    tools.cellA = 1.2; tools.cellB = 0.3; cellReport();
    tools.ph = 7; phReport();
    tools.wireAwg = 12; tools.wireL = 10; wireReport();
    const grab = id => document.getElementById(id) ? document.getElementById(id).textContent.trim() : '';
    return {formulaText: document.getElementById('tools-view').textContent.match(/.{0,200}Fe2O3.{0,200}/)[0]};
  });
  log('[13c] formula calc snippet:', calcCheck.formulaText.replace(/\s+/g, ' ').slice(0, 240));

  /* ---------- 14. keyboard nav ---------- */
  await page.evaluate(() => { switchTab('table'); state.search = ''; renderTable(); });
  const kb = await page.evaluate(() => {
    const out = {};
    document.body.focus();
    const key = k => document.dispatchEvent(Object.assign(new KeyboardEvent('keydown', {key: k}), {}));
    key('/');
    out.slashFocus = document.activeElement.id;
    document.querySelector('.cell[data-z="26"]').focus();
    key('Enter');
    out.detailOpenAfterEnter = document.getElementById('dp').classList.contains('active');
    const before = document.getElementById('db').textContent.slice(0, 20);
    key('ArrowRight');
    const after = document.getElementById('db').textContent.slice(0, 20);
    out.stepChanged = before !== after;
    key('Escape');
    out.detailClosed = !document.getElementById('dp').classList.contains('active');
    // shift-click style compare via API
    onElementClick(elByZ(26), {shiftKey: true}); onElementClick(elByZ(78), {shiftKey: true});
    out.compare = state.compare.slice();
    out.cpActive = document.getElementById('cp').classList.contains('active');
    return out;
  });
  log('[14] keyboard/nav:', JSON.stringify(kb));

  /* ---------- 15. responsive: widths + overflow ---------- */
  const widths = [420, 600, 720, 900, 1024, 1280, 1600];
  for(const w of widths){
    await page.setViewport({width: w, height: 900});
    const info = await page.evaluate(() => {
      const pt = document.getElementById('pt');
      return {
        gridWidth: pt.getBoundingClientRect().width,
        viewport: window.innerWidth,
        overflow: pt.getBoundingClientRect().right > window.innerWidth,
        wrapScrollable: getComputedStyle(document.querySelector('.table-wrap')).overflowX,
        headerOverflow: [...document.querySelectorAll('.controls')].map(c => c.getBoundingClientRect().width)
      };
    });
    log('[15] width', w, '-> grid', Math.round(info.gridWidth), 'viewport overflow:', info.overflow, 'wrap scrollable:', info.wrapScrollable);
    await page.screenshot({path: '/Users/mymac/tt/vfy_' + w + '.png', fullPage: false});
  }

  /* screenshots of each tab at 1280 */
  await page.setViewport({width: 1280, height: 900});
  for(const tab of TABS){
    await page.evaluate(t => switchTab(t), tab);
    await page.screenshot({path: '/Users/mymac/tt/vfy_tab_' + tab + '.png'});
  }
  await page.evaluate(() => { switchTab('table'); state.compare = [26, 78]; document.getElementById('cp').classList.add('active'); renderCompare(); positionCompare(); showDetail(elByZ(26)); });
  await page.screenshot({path: '/Users/mymac/tt/vfy_detail.png'});
  await page.screenshot({path: '/Users/mymac/tt/vfy_compare.png'});

  /* print CSS probe */
  const printCss = await page.evaluate(() => {
    const rules = [...document.querySelectorAll('style')].map(s => s.textContent).join('\n');
    const m = rules.match(/@media print[\s\S]*?\}/g);
    return m ? m.join('\n').slice(0, 600) : 'none';
  });
  log('[16] print CSS:\n', printCss);

  log('\n[errors]', ERRORS.length ? ERRORS : 'none');
  await browser.close();
})().catch(e => { console.error('verify failed:', e.message); process.exit(1); });
