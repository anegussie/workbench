const puppeteer = require('puppeteer');
(async () => {
  const b = await puppeteer.launch({headless:'new', args:['--no-sandbox']});
  const p = await b.newPage();
  const errs = [];
  p.on('console', m => { if(m.type()==='error') errs.push(m.text()); });
  await p.goto('file:///Users/mymac/tt/periodic-table.html', {waitUntil:'networkidle0'});
  await p.evaluate(() => switchTab('tools'));

  const run = await p.evaluate(() => {
    const out = {};
    const run = (name, patch, fn, target) => {
      Object.assign(tools, patch);
      try { fn(); out[name] = (document.getElementById(target).innerText || '').replace(/\s+/g,' ').slice(0,260); }
      catch(e){ out[name] = 'ERROR: ' + e.message; }
    };
    // phase
    for(const e of ['H','He','W','Hg','Og','Cn','U','Xe']) run('phase '+e, {pEl:e, pT:1000, pTUnit:'K', pP:1, pPUnit:'atm'}, phaseReport, 'phaseOut');
    run('phase H crit', {pEl:'H', pT:4000, pTUnit:'K', pP:10, pPUnit:'MPa'}, phaseReport, 'phaseOut');
    run('phase H C units', {pEl:'H', pT:25, pTUnit:'C', pP:1, pPUnit:'bar'}, phaseReport, 'phaseOut');
    // heat
    run('heat Cu', {hEl:'Cu', hT1:300, hT2:1300, hMass:100, hPower:1000, hTUnit:'K'}, heatReport, 'heatOut');
    run('heat C above bp', {hEl:'C', hT1:300, hT2:4500, hMass:10, hPower:500, hTUnit:'K'}, heatReport, 'heatOut');
    run('heat He', {hEl:'He', hT1:300, hT2:1000, hMass:4, hPower:100, hTUnit:'K'}, heatReport, 'heatOut');
    run('heat bad', {hEl:'Fe', hT1:1000, hT2:300, hMass:0, hPower:0, hTUnit:'K'}, heatReport, 'heatOut');
    run('heat no cp', {hEl:'Og', hT1:300, hT2:500, hMass:10, hPower:100, hTUnit:'K'}, heatReport, 'heatOut');
    // pH
    run('pH strong', {phSpecies:'HCl', phC:0.1, phBase:0}, phReport, 'phOut');
    run('pH buffer', {phSpecies:'CH3COOH', phC:0.1, phBase:0.1}, phReport, 'phOut');
    run('pH zero', {phSpecies:'HCl', phC:0, phBase:0}, phReport, 'phOut');
    run('pH weak', {phSpecies:'HCN', phC:0.01, phBase:0}, phReport, 'phOut');
    // gas
    run('gas He', {gFormula:'He', gT:298, gTUnit:'K', gP:1, gPUnit:'atm', gMass:4}, gasReport, 'gasOut');
    run('gas bad', {gFormula:'zz', gT:-5, gTUnit:'K', gP:0, gPUnit:'atm', gMass:1}, gasReport, 'gasOut');
    // formula
    run('formula', {formula:'Al2(SO4)3', grams:10}, formulaReport, 'formulaOut');
    run('formula bad', {formula:'AbCdXyz'}, formulaReport, 'formulaOut');
    // solution
    run('sol L', {solFormula:'NaCl', solM:0.5, solV:1, solVolUnit:'L'}, solutionReport, 'solOut');
    run('sol mL', {solFormula:'NaCl', solM:0.5, solV:250, solVolUnit:'mL'}, solutionReport, 'solOut');
    run('sol dil', {solFormula:'H2SO4', solM:1, solV:1, solVolUnit:'L', dM1:2, dV1:0.5, dM2:1}, solutionReport, 'solOut');
    // activity series
    run('activity', {actList:'Li,Fe,Au'}, activityReport, 'actOut');
    // percent composition
    run('percent', {pct:'Fe 70, O 30'}, percentReport, 'pctOut');
    // unit converter
    run('unit', {uGroup:'density', uValue:7.87, uFrom:'g/cm3'}, unitReport, 'unitOut');
    // selector
    run('selector', {sel:{minMp:1500, maxRho:5}}, selectorReport, 'selOut');
    // cell/EMF
    run('cell', {cellCat:'Cu²⁺ + 2 e⁻ = Cu(s)', cellAn:'Zn²⁺ + 2 e⁻ = Zn(s)'}, cellReport, 'cellOut');
    return out;
  });
  for(const [k,v] of Object.entries(run)) console.log(k.padEnd(16) + ': ' + v);
  const bad = Object.entries(run).filter(([k,v]) => /NaN|undefined|Infinity|ERROR/.test(v));
  console.log('\nPROBLEMS:', bad.length ? bad : 'none');
  console.log('console errors:', errs);
  await b.close();
})();
