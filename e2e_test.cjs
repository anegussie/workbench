/* E2E regression test for periodic-table.html (puppeteer) */
const puppeteer = require('/Users/mymac/node_modules/puppeteer');

const QUERIES = [
  ['fe', 7], ['iron', 4], ['oxygen', 2], ['O', 3], ['26', null],
  ['mp>1500', 40], ['melting point > 1500', null], ['density<5', null],
  ['refractory', null], ['ferromagnetic', null], ['risk>=6', null],
  ['group=1', null], ['group 17', null], ['period=2', null], ['block=d', null],
  ['sym=Fe', null], ['name=iron', null], ['cas=7440-42-9', null], ['cas 7440-42-9', null],
  ['cat=noble gas', null], ['mag=ferromagnetic', null], ['phase=liquid', null],
  ['curie>500', null], ['bandgap>1', null], ['bcc', null], ['fcc', null], ['hcp', null],
  ['fe mp>1500', null], ['refractory fe', null], ['atomic mass > 55', null],
  ['ve=3', null], ['unpaired=4', null], ['lat>500', null], ['tdiff>100', null],
  ['superconducting>10', null], ['half_y>1e9', null], ['epot>0.5', null],
  ['sound>10000', null], ['wf>5', null], ['poisson>0.3', null], ['tc>200', null],
  ['mvol<10', null], ['fermi>10', null], ['kalpha>8', null], ['nneu>50', null],
  ['steels', null], ['isotope', null], ['steel', null], ['glass', null],
  ['xyzzy', 0], ['mp<0', 0]
];

async function main(){
  const browser = await puppeteer.launch({args:['--no-sandbox']});
  const page = await browser.newPage();
  const errors = [];
  page.on('console', m => { if(m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', e => errors.push('PAGEERROR: ' + e.message));
  await page.goto('file:///Users/mymac/tt/periodic-table.html', {waitUntil: 'networkidle0'});

  // ---- search matrix
  const results = await page.evaluate(qs => {
    const out = [];
    for(const q of qs){
      state.search = q;
      renderTable();
      out.push([q, ELEMENTS.filter(matches).length]);
    }
    state.search = '';
    renderTable();
    return out;
  }, QUERIES.map(q => q[0]));
  console.log('--- search ---');
  for(const [q, n] of results) console.log('  ' + q.padEnd(22) + ' -> ' + n);

  // ---- table integrity
  const table = await page.evaluate(() => {
    const cells = [...document.querySelectorAll('#pt .cell')];
    const bad = cells.filter(c => /NaN|undefined|Infinity/.test(c.textContent));
    const pos = new Set();
    let overlaps = 0;
    for(const c of cells){
      const r = c.getBoundingClientRect();
      const key = Math.round(r.left) + ',' + Math.round(r.top);
      if(pos.has(key)) overlaps++;
      pos.add(key);
    }
    return {cells: cells.length, bad: bad.map(b => b.textContent), overlaps};
  });
  console.log('--- table ---', JSON.stringify(table));

  // ---- colorBy + cellValue sweep
  const sweep = await page.evaluate(() => {
    const bad = [];
    for(const k of numProps()){
      state.colorBy = k; state.cellValue = k;
      renderTable();
      const cells = [...document.querySelectorAll('#pt .cell')];
      for(const c of cells){
        if(/NaN|undefined|Infinity|null/.test(c.textContent)) bad.push(k + ': ' + c.textContent.trim());
      }
    }
    state.colorBy = 'category'; state.cellValue = 'en'; renderTable();
    return [bad.slice(0, 20), bad.length];
  });
  console.log('--- colorBy/cellValue sweep: bad =', sweep[1], sweep[0]);

  // ---- all dossiers
  const dossiers = await page.evaluate(() => {
    const bad = [];
    for(const el of ELEMENTS){
      showDetail(el);
      const html = document.getElementById('db').innerHTML;
      if(/NaN|undefined|Infinity/.test(html)) bad.push(el.s + ': ' + (html.match(/.{0,40}(NaN|undefined|Infinity).{0,40}/) || [''])[0]);
    }
    closeDetail && closeDetail();
    return bad;
  });
  console.log('--- dossiers ---', dossiers.length, dossiers.slice(0, 10));

  // ---- tabs
  const tabs = await page.evaluate(() => {
    const bad = [];
    for(const t of TABS){
      switchTab(t);
      const v = document.getElementById(t + '-view');
      if(!v) { bad.push('missing view ' + t); continue; }
      const txt = v.textContent;
      if(/NaN|undefined|Infinity/.test(txt)) bad.push(t + ': ' + (txt.match(/.{0,60}(NaN|undefined|Infinity).{0,60}/) || [''])[0]);
    }
    switchTab('table');
    return bad;
  });
  console.log('--- tabs ---', tabs.length, tabs);

  // ---- calculators
  const calcs = await page.evaluate(() => {
    switchTab('tools');
    const out = {};
    formulaReport(); out.formula = document.getElementById('formulaOut').textContent;
    solutionReport(); out.sol = document.getElementById('solOut').textContent;
    gasReport(); out.gas = document.getElementById('gasOut').textContent;
    phaseReport(); out.phase = document.getElementById('phaseOut').textContent;
    heatReport(); out.heat = document.getElementById('heatOut').textContent;
    activityReport(); out.act = document.getElementById('actOut').textContent;
    partReport(); out.part = document.getElementById('partOut').textContent;
    wireReport(); out.wire = document.getElementById('wireOut').textContent;
    insReport(); out.ins = document.getElementById('insOut').textContent;
    unitReport(); out.unit = document.getElementById('unitOut').textContent;
    percentReport(); out.pct = document.getElementById('pctOut').textContent;
    alloyReport(); out.alloy = document.getElementById('alloyOut').textContent;
    subReport(); out.sub = document.getElementById('subOut').textContent;
    galReport(); out.gal = document.getElementById('galOut').textContent;
    cellReport(); out.cell = document.getElementById('cellOut').textContent;
    phReport(); out.ph = document.getElementById('phOut').textContent;
    selectorReport(); out.sel = document.getElementById('selOut').textContent.slice(0, 60);
    return out;
  });
  console.log('--- calculators ---');
  for(const [k, v] of Object.entries(calcs)) console.log('  ' + k + ': ' + v.slice(0, 160));

  // ---- vapour pressure calculator sanity
  const vp = await page.evaluate(() => {
    const bad = [];
    for(const el of ELEMENTS){
      if(!el.vp || el.vp.length < 2) continue;
      for(const T of [298.15, 500, 1000, el.bp, el.mp, 10000]){
        if(!isNum(T)) continue;
        const p = vpAt(el, T);
        if(p === null || !isFinite(p)) continue;
        if(p > 1e12) bad.push(el.s + ' ' + T + 'K -> ' + p);
      }
    }
    return bad;
  });
  console.log('--- vp extrapolations > 1e12 Pa ---', vp.length, vp.slice(0, 10));

  // ---- responsive
  for(const w of [1400, 1200, 1000, 900, 700, 500, 380]){
    await page.setViewport({width: w, height: 900});
    const r = await page.evaluate(() => ({
      inner: window.innerWidth,
      docW: document.documentElement.scrollWidth,
      tableW: document.getElementById('pt').getBoundingClientRect().width
    }));
    console.log('  viewport ' + w + ' -> doc ' + r.docW + ', table ' + Math.round(r.tableW));
  }

  await page.setViewport({width: 1400, height: 900});
  await page.screenshot({path: '/tmp/e2e_table.png'});
  console.log('--- console errors ---', errors.length, errors.slice(0, 5));
  await browser.close();
}
main().catch(e => { console.error('TEST FAILED', e); process.exit(1); });
