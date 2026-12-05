const puppeteer = require('puppeteer');
const sleep = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  const browser = await puppeteer.launch({ headless: 'new' });
  const page = await browser.newPage();
  const errors = [];
  page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') errors.push(m.text()); });
  page.on('pageerror', e => errors.push('PAGEERROR: ' + e.message));
  await page.goto('file:///Users/mymac/tt/periodic-table.html', { waitUntil: 'domcontentloaded' });

  console.log('=== structure ===');
  const dupIds = await page.evaluate(() => {
    const ids = [...document.querySelectorAll('[id]')].map(e => e.id);
    const seen = {}; ids.forEach(i => seen[i] = (seen[i] || 0) + 1);
    return Object.entries(seen).filter(([k, v]) => v > 1).map(([k, v]) => k + ' x' + v);
  });
  console.log('duplicate ids:', dupIds.length ? dupIds.join(', ') : 'none');
  console.log('aria panels:', JSON.stringify(await page.evaluate(() =>
    [...document.querySelectorAll('.view')].map(p => p.getAttribute('role') + '/' + p.getAttribute('aria-hidden')))));

  // grid cell keyboard behaviour
  const kb = await page.evaluate(() => {
    const cells = document.querySelectorAll('#pt .cell');
    const focusable = [...cells].filter(c => c.hasAttribute('tabindex'));
    return { cells: cells.length, focusable: focusable.length, firstAttrs: cells[0].getAttribute('role') + ' ' + cells[0].getAttribute('aria-label') };
  });
  console.log('grid:', JSON.stringify(kb));

  console.log('=== tabs ===');
  for (const t of ['table', 'trends', 'chem', 'eng', 'mats', 'phys', 'tools', 'data']) {
    await page.click('.tab[data-tab="' + t + '"]');
    await sleep(250);
    const r = await page.evaluate(t => {
      const view = document.getElementById(t + '-view');
      const txt = view.textContent;
      return {
        len: txt.length,
        bad: (txt.match(/NaN|undefined|Infinity|\bnull\b/g) || []).slice(0, 6),
        tables: view.querySelectorAll('table').length,
        selects: view.querySelectorAll('select').length
      };
    }, t);
    console.log(t + ': chars ' + r.len + ', tables ' + r.tables + ', bad tokens ' + (r.bad.length ? r.bad.join(',') : 'none'));
  }

  console.log('=== search overrides vs visible dropdowns ===');
  await page.click('.tab[data-tab="table"]');
  const searches = ['mp>1500', 'risk>6', 'transition metal', 'recycl', 'gas', 'supply=scarce', 'bandgap>1', 'ferromagnetic', 'refractory', 'byproduct', 'nonsense-xyz', 'Fe Ni Cu', 'i1>5 i1<7', 'liquid'];
  for (const q of searches) {
    const r = await page.evaluate(q => {
      const s = document.getElementById('search');
      s.value = q; s.dispatchEvent(new Event('input'));
      return {
        count: document.getElementById('count').textContent,
        note: document.getElementById('query-note') ? document.getElementById('query-note').textContent.slice(0, 80) : '',
        colorSel: document.getElementById('colorBy').value,
        stateColor: state.colorBy,
        cellSel: document.getElementById('cellValue').value,
        stateCell: state.cellValue
      };
    }, q);
    console.log('"' + q + '" -> ' + r.count + ' | sel=' + r.colorSel + '/state=' + r.stateColor + ' | cell sel=' + r.cellSel + '/state=' + r.stateCell);
  }
  await page.evaluate(() => { document.getElementById('search').value = ''; document.getElementById('search').dispatchEvent(new Event('input')); });

  console.log('=== calculators edge cases ===');
  await page.click('.tab[data-tab="tools"]');
  const setVal = async (id, val) => page.evaluate(([id, val]) => {
    const n = document.getElementById(id);
    if (!n) return false;
    n.value = val;
    n.dispatchEvent(new Event(n.tagName === 'SELECT' ? 'change' : 'input'));
    return true;
  }, [id, val]);
  const cases = [
    ['formulaIn', 'Ca(OH)2'], ['formulaIn', 'abc'], ['formulaIn', 'CuSO4.5H2O'], ['formulaIn', '('], ['formulaIn', 'H2O2.H2O'],
    ['solM', 0], ['solV', 0], ['gasMass', 0], ['gasT', -5], ['gasP', 0],
    ['phaseEl', 'He'], ['phaseT', 5], ['phaseT', 400], ['phaseP', 1],
    ['heatEl', 'H'], ['heatT1', 20], ['heatT2', 3000], ['heatPower', 0],
    ['actIso', 'Co-60'], ['actMass', 1], ['actTime', 5], ['actTimeUnit', 'd'],
    ['htEl', 'W'], ['htT', 3000], ['htTUnit', 'K'],
    ['phSpecies', 'H2CO3'], ['phC', 0.1], ['phBase', 0],
    ['alloyIn', 'Fe 50'], ['alloyIn', 'Cu 60, Zn 40'], ['alloyIn', 'foo bar'],
    ['vpEl', 'Re'], ['vpT', 2000], ['vpTUnit', 'C'],
    ['galA', 'Al'], ['galB', 'Cu'],
    ['subEl', 'Pt'], ['subProp', 'spec'],
    ['partM', 'CFRP, unidirectional'], ['pL', 100], ['pW', 100], ['pT', 5],
    ['wireM', 'Al'], ['wireAwg', '24'], ['wireL', 50], ['wireI', 3],
    ['insM', 'Aerogel'], ['insD', 20], ['insA', 2], ['insDT', 25],
    ['unitGroup', 'power'], ['unitFrom', 'hp'], ['unitVal', 100],
    ['selMp', 2000], ['selRho', 10], ['selSort', 'tdiff']
  ];
  let badCount = 0;
  for (const [id, val] of cases) {
    await setVal(id, val);
    const out = await page.evaluate(() => document.getElementById('tools-view').textContent);
    const bad = out.match(/NaN|undefined|Infinity|\bnull\b/g);
    if (bad) { badCount++; console.log('BAD after ' + id + '=' + val + ': ' + bad.join(',')); }
  }
  console.log('calculator bad outputs:', badCount);

  console.log('=== unit conversions spot check ===');
  const conv = await page.evaluate(() => {
    const out = [];
    for (const g of Object.keys(UNITS)) {
      const from = Object.keys(UNITS[g].u)[0];
      out.push(g + ': ' + fmtConv(convertUnit(g, 1, from)[0][1]));
    }
    return out;
  });
  console.log(conv.join('\n'));

  console.log('=== derived value spot checks ===');
  const spot = await page.evaluate(() => {
    const g = s => elOf(s);
    return {
      Cu: { effus: g('Cu').effus, tdiff: g('Cu').tdiff, cond: g('cond' ? 'Cu' : 'Cu').cond, wfk: g('Cu').wfk, tc: g('Cu').tc, fermi: g('Cu').fermi },
      Al: { effus: g('Al').effus, tdiff: g('Al').tdiff },
      Fe: { effus: g('Fe').effus, mu_eff: g('Fe').mu_eff, unpaired: g('Fe').unpaired },
      C: { mvol: g('C').mvol, spec: g('C').spec, kalpha: g('C').kalpha },
      U: { specact: g('U').specact, half: g('U').half },
      Og: Object.keys(g('Og')).filter(k => g('Og')[k] !== null).length
    };
  });
  console.log(JSON.stringify(spot, null, 1));

  console.log('=== console errors ===');
  console.log(errors.length ? errors.join('\n') : 'none');
  await browser.close();
})();
