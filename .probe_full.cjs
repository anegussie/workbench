const puppeteer = require('puppeteer');

(async () => {
  const browser = await puppeteer.launch({headless: 'new', args: ['--no-sandbox']});
  const page = await browser.newPage();
  const errors = [];
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', e => errors.push('PAGEERROR: ' + e.message));
  await page.goto('file:///Users/mymac/tt/periodic-table.html', {waitUntil: 'networkidle0'});

  const results = {};

  // ---- 1. global sanity ----
  results.count = await page.evaluate(() => ({
    elements: ELEMENTS.length, props: numProps().length,
    missingPos: ELEMENTS.filter(e => !POS[e.z]).map(e => e.s),
    dupSym: [...new Set(ELEMENTS.map(e => e.s))].length,
    undefinedText: document.body.textContent.match(/undefined|NaN|Infinity/g) || []
  }));
  results.dataIssues = await page.evaluate(() => {
    const out = [];
    for (const e of ELEMENTS) {
      const bad = [];
      // derived sanity
      if (e.ve === null) bad.push('valence null');
      if (e.ie_tot && Math.abs(e.ie_tot - (e.i1+e.i2+e.i3+e.i4)) > 0.1) bad.push('ie_tot mismatch');
      if (isNum(e.cond) && isNum(e.res) && Math.abs(e.cond - 1/e.res) / e.cond > 0.02) bad.push('cond vs res: ' + e.cond + ' ' + e.res);
      if (isNum(e.tdiff) && isNum(e.tc) && isNum(e.rho) && isNum(e.hc)) {
        const d = e.tc / (e.rho * 1000 * e.hc / e.m);
        if (Math.abs(d - e.tdiff) / e.tdiff > 0.5) bad.push('tdiff ' + e.tdiff + ' vs computed ' + d.toFixed(5));
      }
      if (e.phase === 'gas' && isNum(e.bp) && e.bp > 1000) bad.push('gas with bp ' + e.bp);
      if (isNum(e.mp) && isNum(e.bp) && e.mp > e.bp) bad.push('mp>bp');
      if (isNum(e.crit_k) && isNum(e.bp) && e.crit_k < e.bp) bad.push('crit<bp');
      if (e.stable === false && !e.half_y && !e.half) bad.push('radioactive no half-life');
      if (e.ov && e.ov.length && !e.ov_rare && e.ov.length > 6) bad.push('too many states ' + e.ov.join(','));
      if (isNum(e.en) && (e.en < 0.5 || e.en > 4.5)) bad.push('EN ' + e.en);
      if (isNum(e.mohs) && (e.mohs <= 0 || e.mohs > 10)) bad.push('mohs ' + e.mohs);
      if (isNum(e.bandgap) && e.bandgap < 0) bad.push('bandgap<0');
      if (isNum(e.i1) && e.i1 < 3) bad.push('IE1 suspiciously low ' + e.i1);
      if (e.natural === 'synthetic' && e.ppm !== null) bad.push('synthetic with crust abundance');
      if (isNum(e.effus) && e.effus > 20000) bad.push('effusivity ' + e.effus);
      if (isNum(e.sound) && (e.sound < 100 || e.sound > 25000)) bad.push('sound ' + e.sound);
      if (bad.length) out.push(e.s + ': ' + bad.join(' | '));
    }
    return out;
  });

  // ---- 2. search query engine ----
  const queries = ['Fe', 'iron', '26', 'steel', 'refractory', 'mp>1500', 'density<5', 'bandgap>1',
                   'ferromagnetic', 'CAS 7440-41-7', 'semiconductor', 'liquid', 'i1<6', 'young>200',
                   'ppm>1000', 'en>3', 'superconductor', 'radioactive', 'photo', 'oxide', 'zzzz',
                   'Tc 98', 'halogen', 'diamond'];
  results.search = {};
  for (const q of queries) {
    const n = await page.evaluate(q => {
      state.search = q; renderTable();
      return document.querySelectorAll('#pt .cell:not(.empty)').length;
    });
    results.search[q] = n;
  }
  await page.evaluate(() => { state.search = ''; renderTable(); });

  // ---- 3. colorBy / cellValue across all options ----
  results.colorModes = await page.evaluate(() => {
    const out = {};
    for (const opt of Array.from(document.getElementById('colorBy').options)) {
      state.colorBy = opt.value; renderTable(); renderLegend();
      const cells = document.querySelectorAll('#pt .cell:not(.empty)');
      out[opt.value] = {cells: cells.length, legend: document.getElementById('legend').children.length,
        sample: document.querySelector('#pt .cell.cat-alkali, #pt .cell') ? null : 0};
    }
    return out;
  });
  results.cellValues = await page.evaluate(() => {
    const out = {};
    for (const opt of Array.from(document.getElementById('cellValue').options)) {
      state.cellValue = opt.value; renderTable();
      const vals = Array.from(document.querySelectorAll('#pt .cell .val')).map(v => v.textContent);
      out[opt.value] = {nonempty: vals.filter(v => v).length, sample: vals.slice(0, 3)};
    }
    return out;
  });
  results.filters = await page.evaluate(() => {
    const out = {};
    for (const opt of document.getElementById('filter').options) {
      state.filter = opt.value; renderTable();
      out[opt.value] = document.querySelectorAll('#pt .cell:not(.empty)').length;
    }
    return out;
  });
  results.tempUnits = await page.evaluate(() => {
    const out = {};
    for (const u of ['K', 'C', 'F']) {
      state.cellValue = 'mp'; state.tempUnit = u; renderTable(); renderLegend();
      out[u] = document.querySelector('#pt .cell .val').textContent + ' | legend items ' + document.querySelectorAll('.legend-item').length;
    }
    return out;
  });

  // ---- 4. dossiers for every element ----
  results.dossiers = await page.evaluate(() => {
    const bad = [];
    for (const el of ELEMENTS) {
      try {
        showDetail(el);
        const html = document.getElementById('db').innerHTML;
        if (/undefined|NaN|Infinity|\[object/.test(html)) bad.push(el.s + ': ' + (html.match(/.{0,40}(undefined|NaN|Infinity|\[object Object\]).{0,40}/) || [''])[0]);
        if (!html.includes(el.n)) bad.push(el.s + ': name missing');
      } catch (err) { bad.push(el.s + ' THREW ' + err.message); }
    }
    return bad;
  });

  // ---- 5. vapor pressure calculator inside dossier ----
  results.vapor = await page.evaluate(() => {
    const out = [];
    for (const sym of ['Fe', 'W', 'H2O'.slice(0,1), 'Hg', 'C', 'He', 'U', 'Og']) {
      const el = ELEMENTS.find(e => e.s === sym);
      if (!el) continue;
      showDetail(el);
      const r = vpAt(el, 298.15);
      out.push(sym + ' vp@298K = ' + r);
    }
    return out;
  });

  // ---- 6. tabs ----
  const tabs = ['trends', 'chem', 'eng', 'phys', 'tools', 'data'];
  results.tabs = {};
  for (const t of tabs) {
    await page.evaluate(t => switchTab(t), t);
    try { results.tabs[t] = await page.evaluate(tab => {
      const v = document.getElementById(tab + '-view');
      const txt = v.textContent;
      return {
        length: txt.length,
        bad: /undefined|NaN|Infinity|\[object Object\]/.test(txt) ? (txt.match(/.{0,60}(undefined|NaN|Infinity|\[object Object\]).{0,60}/) || [''])[0] : null,
        tables: v.querySelectorAll('table').length,
        sections: v.querySelectorAll('.qr-section, .calc, .rule, .ind-card').length,
        emptyCells: Array.from(v.querySelectorAll('td')).filter(td => td.textContent.trim() === '').length
      };
    }); } catch (e) { results.tabs[t] = {error: String(e)}; }
  }

  // ---- 7. trends: property selector + list mode ----
  results.trends = await page.evaluate(() => {
    switchTab('trends');
    const props = Array.from(document.getElementById('trendProp').options).map(o => o.value);
    let minShown = 1e9, bad = [];
    for (const p of props) {
      state.trendProp = p; renderTrends();
      const n = document.querySelectorAll('#trends-view .mini-cell').length;
      if (n < minShown) minShown = n;
      if (!document.getElementById('trendProp')) bad.push('select lost for ' + p);
    }
    // list mode
    const modeSel = document.getElementById('trendMode');
    modeSel.value = 'list'; renderTrends();
    const listMode = document.querySelectorAll('#trends-view table tr').length;
    return {props: props.length, minCells: minShown, bad, listModeRows: listMode};
  });

  // ---- 8. calculators edge cases ----
  results.calc = await page.evaluate(() => {
    switchTab('tools');
    const out = {};
    const set = (id, v) => { const el = document.getElementById(id); if (!el) return false; el.value = v; };
    // formula
    const formulas = ['Fe2O3', 'Ca(OH)2', 'CuSO4.5H2O', 'Al2(SO4)3', 'C6H12O6', 'NaCl', '(NH4)2SO4',
      'CaCO3', 'H2O', 'badFormula', 'X9', '', 'Fe2O3.2H2O', 'K[Fe(CN)6]', 'CH3CH2OH', 'NaOH'];
    for (const f of formulas) {
      tools.formula = f; formulaReport();
      out['formula_' + f] = (document.getElementById('formulaOut').textContent.slice(0, 60));
    }
    // parse check for a hydrate with leading multiplier
    out.parse_2H2O = JSON.stringify(parseFormula('2H2O.5H2O'));
    out.parse_nested = JSON.stringify(parseFormula('Ca(Mg(SiO3)2)2'));
    // solution
    tools.solFormula = 'NaCl'; tools.solM = 0.5; tools.solV = 2; solutionReport();
    out.solution = document.getElementById('solOut').textContent.slice(0, 120);
    // gas
    tools.gFormula = 'CO2'; tools.gMass = 44; tools.gT = 298.15; tools.gP = 1; gasReport();
    out.gas = document.getElementById('gasOut').textContent.slice(0, 150);
    tools.gT = -5; gasReport();
    out.gas_negT = document.getElementById('gasOut').textContent.slice(0, 60);
    // phase
    tools.pEl = 'Fe'; tools.pT = 1800; tools.pP = 1; phaseReport();
    out.phase = document.getElementById('phaseOut').textContent.slice(0, 140);
    tools.pEl = 'C'; tools.pT = 4000; tools.pP = 1; phaseReport();
    out.phase_C = document.getElementById('phaseOut').textContent.slice(0, 140);
    // heat
    tools.hEl = 'Al'; tools.hMass = 100; tools.hT1 = 25; tools.hT2 = 1000; heatReport();
    out.heat = document.getElementById('heatOut').textContent.slice(0, 200);
    tools.hEl = 'Cl'; tools.hT1 = 250; tools.hT2 = 300; heatReport();
    out.heat_gas = document.getElementById('heatOut').textContent.slice(0, 120);
    // activity
    tools.aIso = 'Co-60'; tools.aMass = 1; tools.aTime = 5; activityReport();
    out.activity = document.getElementById('actOut').textContent.slice(0, 200);
    // pH
    tools.phSpecies = 'CH3COOH'; tools.phC = 0.1; tools.phBase = 0.05; phReport();
    out.ph = document.getElementById('phOut').textContent.slice(0, 100);
    // percent composition
    tools.pct = 'C 40, H 6.7, O 53.3'; percentReport();
    out.percent = document.getElementById('pctOut').textContent.slice(0, 120);
    // unit conversion
    for (const g of Object.keys(UNITS)) {
      tools.uGroup = g; tools.uValue = 1; tools.uFrom = Object.keys(UNITS[g].u)[0];
      unitReport();
      out['unit_' + g] = document.getElementById('unitOut').textContent.slice(0, 80);
    }
    // cell
    tools.cellCat = 'Cu²⁺ + 2 e⁻ = Cu(s)'; tools.cellAn = 'Zn²⁺ + 2 e⁻ = Zn(s)'; cellReport();
    out.cell = document.getElementById('cellOut').textContent.slice(0, 200);
    // selector
    tools.sel = {cat: 'transition', minMp: '1500', maxRho: '', minYoung: '', minTc: '', sort: 'mp'};
    selectorReport();
    out.selector = document.getElementById('selOut').textContent.slice(0, 100);
    return out;
  });

  // ---- 9. sorting on data table + attachSort ----
  results.sorting = await page.evaluate(() => {
    switchTab('data');
    const first = document.querySelector('#dataTable tbody tr').children[0].textContent;
    document.querySelectorAll('#dataTable th')[0].click();
    const after = document.querySelector('#dataTable tbody tr').children[0].textContent;
    return {first, after, cols: document.querySelectorAll('#dataTable th').length, rows: document.querySelectorAll('#dataTable tbody tr').length};
  });

  // ---- 10. CSV export sanity ----
  results.csv = await page.evaluate(() => {
    const cols = DATA_COLS.concat(numProps());
    const uniq = [...new Set(cols)];
    const lines = [uniq.join(',')];
    for (const e of ELEMENTS) lines.push(uniq.map(c => { let v = e[c]; if (v == null) return ''; if (Array.isArray(v)) v = v.join('; '); return String(v); }).join(','));
    return {cols: uniq.length, lines: lines.length, dupes: cols.length - uniq.length, headerSample: uniq.slice(0, 5)};
  });

  // ---- 11. compare feature ----
  results.compare = await page.evaluate(() => {
    state.selected = null; state.compare = [];
    toggleCompare(26); toggleCompare(8); toggleCompare(79);
    const cp = document.getElementById('cp');
    const rows = cp.querySelectorAll('.ct tr').length;
    const hi = cp.querySelectorAll('td.hi').length;
    toggleCompare(79);
    toggleCompare(26);
    return {rowsAfter3: rows, highlights: hi, compareList: state.compare, panelActive: cp.classList.contains('active')};
  });

  results.errors = errors;
  console.log(JSON.stringify(results, null, 1));
  await browser.close();
})();
