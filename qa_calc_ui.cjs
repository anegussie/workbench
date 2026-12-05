const puppeteer = require('/Users/mymac/node_modules/puppeteer');
(async () => {
  const browser = await puppeteer.launch({headless:'new', args:['--no-sandbox']});
  const page = await browser.newPage();
  const errs = [];
  page.on('pageerror', e => errs.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error') errs.push('console: ' + m.text()); });
  await page.goto('file:///Users/mymac/tt/periodic-table.html', {waitUntil:'networkidle0'});

  /* --- where is the NaN in the dossier? --- */
  const nanDossier = await page.evaluate(() => {
    const out = [];
    for (let z = 1; z <= 118; z++) {
      showDetail(elByZ(z));
      const html = document.getElementById('db').innerHTML;
      const hits = html.match(/.{0,120}(NaN|undefined|Infinity).{0,60}/g);
      if (hits) out.push([elByZ(z).s, hits.slice(0,3)]);
    }
    closeDetail();
    return out;
  });
  console.log('dossier NaN details:', JSON.stringify(nanDossier, null, 1));

  /* --- CSV: locate the NaN token --- */
  const csvNan = await page.evaluate(async () => {
    const real = HTMLAnchorElement.prototype.click;
    let href = null;
    HTMLAnchorElement.prototype.click = function(){ if(this.href.startsWith('blob:')) href = this.href; };
    exportCSV();
    HTMLAnchorElement.prototype.click = real;
    const txt = await (await fetch(href)).text();
    const header = txt.split('\n')[0].split(',');
    const bad = [];
    txt.split('\n').slice(1).forEach((line, i) => {
      const cells = line.split(',');
      cells.forEach((c, j) => { if (/NaN|undefined|Infinity/.test(c)) bad.push([i+1, header[j] || ('col'+j), c]); });
    });
    return bad.slice(0, 20);
  });
  console.log('CSV bad cells:', JSON.stringify(csvNan));

  /* derived-property NaN in the data layer */
  const derived = await page.evaluate(() => {
    const bad = [];
    for (const k of numProps()) for (const e of ELEMENTS) { const v = e[k]; if (v !== null && v !== undefined && !isFinite(v)) bad.push([e.s, k, v]); }
    return bad.slice(0, 30);
  });
  console.log('non-finite derived values:', JSON.stringify(derived));

  /* --- calculators: defaults + edge inputs --- */
  const calcIds = await page.evaluate(() => { switchTab('tools'); return [...document.querySelectorAll('[id$="Out"]')].map(e => e.id); });
  const calcDefault = await page.evaluate(ids => ids.map(id => { const t = document.getElementById(id).textContent; return [id, /NaN|undefined|Infinity|-\s*0\.000/.test(t) ? t.slice(0,90) : 'ok']; }).filter(x => x[1] !== 'ok'), calcIds);
  console.log('calculator default problems:', JSON.stringify(calcDefault));

  const edge = await page.evaluate(() => {
    Object.assign(tools, {formula:'', grams:0, solFormula:'', solM:0, solV:0, dM1:0, dV1:0, dM2:0,
      gFormula:'', gMass:0, gT:0, gP:0, pEl:'Og', pT:-10, pP:0, hEl:'He', hMass:0, hT1:0, hT2:0, hPower:0,
      aIso:'', aMass:0, aTime:0, htEl:'H', htT:0, phSpecies:'', phC:0, phBase:0, pct:'', alloy:'',
      cellCat:'', cellAn:'', uGroup:'energy per mass', uValue:0, uFrom:'kJ/kg', vpEl:'', vpT:0,
      galA:'', galB:'', subEl:'', subProp:'spec', partM:'', partShape:'plate', partL:0, partW:0, partT:0,
      wireM:'', wireAwg:0, wireL:0, wireI:0, insM:'', insD:0, insA:0, insDT:0, cellT:0, cellQ:0,
      sel:{cat:'', minMp:'', maxRho:'', minYoung:'', minTc:'', sort:'young'}});
    Object.keys(window).filter(k => /[a-z]+Report$/.test(k) && typeof window[k] === 'function').forEach(f => { try { window[f](); } catch(e) {} });
    return [...document.querySelectorAll('[id$="Out"]')].map(e => [e.id, /NaN|undefined|Infinity/.test(e.textContent) ? e.textContent.replace(/\s+/g,' ').slice(0,100) : 'ok']).filter(x => x[1] !== 'ok');
  });
  console.log('edge-case calculator problems:', JSON.stringify(edge, null, 1));

  /* --- spot check a few computations by hand --- */
  const spot = await page.evaluate(() => {
    const r = {};
    tools.formula='Ca(OH)2'; tools.grams=10; formulaReport();
    r.formula = document.getElementById('formulaOut').textContent.slice(0,140);
    tools.gFormula='CO2'; tools.gT=298.15; tools.gTUnit='K'; tools.gP=1; tools.gPUnit='atm'; tools.gMass=44; gasReport();
    r.gas = document.getElementById('gasOut').textContent.slice(0,220);
    tools.pEl='Fe'; tools.pT=1000; tools.pTUnit='K'; tools.pP=1; tools.pPUnit='atm'; phaseReport();
    r.phase = document.getElementById('phaseOut').textContent.slice(0,200);
    tools.wireM='Cu'; tools.wireAwg=12; tools.wireL=10; tools.wireI=10; wireReport();
    r.wire = document.getElementById('wireOut').textContent.replace(/\s+/g,' ').slice(0,200);
    tools.phSpecies='CH3COOH'; tools.phC=0.1; phReport();
    r.ph = document.getElementById('phOut').textContent.replace(/\s+/g,' ').slice(0,200);
    tools.aIso='Co-60'; tools.aMass=1; tools.aTime=1; tools.aTimeUnit='y'; activityReport();
    r.act = document.getElementById('actOut').textContent.replace(/\s+/g,' ').slice(0,200);
    tools.subEl='Re'; tools.subProp='spec'; subReport();
    r.sub = document.getElementById('subOut').textContent.replace(/\s+/g,' ').slice(0,200);
    tools.cellCat='Cu²⁺ + 2 e⁻ = Cu(s)'; tools.cellAn='Zn²⁺ + 2 e⁻ = Zn(s)'; cellReport();
    r.cell = document.getElementById('cellOut').textContent.replace(/\s+/g,' ').slice(0,220);
    tools.insM='Polyurethane foam'; tools.insD=50; tools.insA=10; tools.insDT=30; insReport();
    r.ins = document.getElementById('insOut').textContent.replace(/\s+/g,' ').slice(0,200);
    tools.partM='304 stainless'; partReport();
    r.part = document.getElementById('partOut').textContent.replace(/\s+/g,' ').slice(0,200);
    return r;
  });
  Object.entries(spot).forEach(([k,v]) => console.log('  ' + k + ': ' + v));

  /* --- keyboard nav --- */
  await page.evaluate(() => switchTab('table'));
  const nav = await page.evaluate(() => {
    const o = {};
    const key = k => document.dispatchEvent(new KeyboardEvent('keydown', {key:k}));
    key('/'); o.slashFocus = document.activeElement.id;
    document.querySelector('.cell[data-z="26"]').focus();
    key('Enter'); o.opened = document.getElementById('dp').classList.contains('active');
    const before = document.getElementById('dc').textContent.slice(0,40);
    key('ArrowRight'); const after = document.getElementById('dc').textContent.slice(0,40);
    o.arrowSteps = before !== after;
    key('Escape'); o.closedAfterEsc = !document.getElementById('dp').classList.contains('active');
    const tab = document.querySelector('.tab[data-tab="table"]'); tab.focus(); key('ArrowRight');
    o.tabArrows = document.querySelector('.tab.active').dataset.tab;
    // grid arrow walking
    document.querySelector('.cell[data-z="26"]').focus(); key('ArrowDown');
    o.gridWalk = document.activeElement.dataset.z;
    return o;
  });
  console.log('keyboard:', JSON.stringify(nav));

  /* --- responsive --- */
  await page.evaluate(() => { closeDetail(); state.compare=[]; renderTable(); switchTab('table'); });
  for (const w of [420, 600, 720, 900, 1100, 1280, 1600]) {
    await page.setViewport({width: w, height: 900});
    const o = await page.evaluate(() => ({
      vw: window.innerWidth, scrollW: document.documentElement.scrollWidth,
      gridW: Math.round(document.getElementById('pt').getBoundingClientRect().width),
      cell: getComputedStyle(document.documentElement).getPropertyValue('--cell').trim(),
      controlsWrap: document.querySelector('.controls').getBoundingClientRect().height,
      tableRight: Math.round(document.getElementById('pt').getBoundingClientRect().right),
      docHeight: document.body.scrollHeight
    }));
    console.log('  ' + o.vw + 'px: scrollW ' + o.scrollW + ', grid ' + o.gridW + ', cell ' + o.cell + ', docH ' + o.docHeight + (o.scrollW > o.vw + 2 ? '  <-- PAGE OVERFLOWS' : ''));
    await page.screenshot({path:'/Users/mymac/tt/qa_' + o.vw + '.png'});
  }
  await page.setViewport({width:1280, height:900});
  for (const t of ['table','trends','chem','eng','mats','phys','tools','data']) { await page.evaluate(t=>switchTab(t), t); await page.screenshot({path:'/Users/mymac/tt/qa_tab_'+t+'.png'}); }
  await page.evaluate(()=>{ switchTab('table'); showDetail(elByZ(26)); }); await page.screenshot({path:'/Users/mymac/tt/qa_dossier.png'});
  await page.evaluate(()=>{ closeDetail(); state.compare=[26,78,79]; document.getElementById('cp').classList.add('active'); renderCompare(); positionCompare(); }); await page.screenshot({path:'/Users/mymac/tt/qa_compare.png'});
  await page.evaluate(()=>{ switchTab('table'); state.search='mp>1800'; document.getElementById('search').value=state.search; renderTable(); }); await page.screenshot({path:'/Users/mymac/tt/qa_search.png'});

  /* print emulation */
  await page.emulateMedia({media:'print'});
  const printInfo = await page.evaluate(() => {
    const d = id => getComputedStyle(document.getElementById(id)).display;
    const ptStyle = getComputedStyle(document.getElementById('pt')).gridTemplateColumns;
    return {count: d('count'), legend: d('legend'), tt: d('tt'), ibar: d('ibar'), comparePanel: d('cp'), gridCols: ptStyle, bodyBg: getComputedStyle(document.body).backgroundColor, text: getComputedStyle(document.body).color};
  });
  console.log('print media:', JSON.stringify(printInfo));
  await page.screenshot({path:'/Users/mymac/tt/qa_print.png'});
  await page.emulateMedia({media:'screen'});

  console.log('\nerrors:', errs.length ? errs.join('\n') : 'none');
  await browser.close();
})();
