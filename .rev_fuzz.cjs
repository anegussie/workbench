const puppeteer = require('puppeteer');
(async () => {
  const b = await puppeteer.launch({headless:'new', args:['--no-sandbox']});
  const p = await b.newPage();
  const errs=[]; p.on('pageerror', e=>errs.push('pageerror: '+e.message));
  p.on('console', m=>{ if(m.type()==='error') errs.push('console: '+m.text()); });
  await p.goto('file:///Users/mymac/tt/periodic-table.html', {waitUntil:'networkidle0'});
  await p.click('.tab[data-tab="tools"]');
  await new Promise(r=>setTimeout(r,200));

  // edge-case inputs per calculator
  const cases = [
    ['formulaIn','H2SO4'],['formulaGrams','100'],
    ['gasFormula','O3'],['gasMass',''],['gasT','-5'],['gasP','0'],
    ['phaseEl','He'],['phaseT','5'],['phaseP','1000'],
    ['heatEl','Hg'],['heatT1','-100'],['heatT2','-50'],['heatMass','100'],
    ['aIso','U-238'],['aMass','10'],['aTime','1000'],
    ['htEl','W'],['htT','3000'],
    ['phSpecies','H2O'],['phC','0.001'],['phBase','0'],
    ['pctIn','Fe 50, O 25, X 25'],
    ['alloyIn','Fe 50, Ar 50'],
    ['vpEl','C'],['vpT','1000'],
    ['galA','C'],['galB','Au'],
    ['subEl','O'],['subProp','cond'],
    ['partM','Mercury'],['partShape','sphere'],['pL','10'],
    ['wireM','S'],['wireAwg','40'],['wireL','1'],['wireI','1'],
    ['insM','Al'],['insD','0'],['insA','10'],['insDT','30'],
    ['unitGroup','temperature'],['unitFrom','F'],['unitValue','-40'],
    ['selCat','noble'],['selSort','fermi'],
    ['cellCat',''],['cellAn','']
  ];
  const out={};
  for(const [id,val] of cases){
    const ok = await p.evaluate(([id,val]) => {
      const el = document.getElementById(id);
      if(!el) return false;
      el.value = val;
      el.dispatchEvent(new Event('input'));
      return true;
    }, [id,val]);
    if(!ok) out[id]='MISSING INPUT';
  }
  await new Promise(r=>setTimeout(r,300));
  const outs = await p.evaluate(() => {
    const ids = ['formulaOut','solOut','gasOut','phaseOut','heatOut','actOut','htOut','phOut','pctOut','alloyOut','vpOut','galOut','subOut','partOut','wireOut','insOut','unitOut','selOut','cellOut'];
    return ids.map(id => ({id, text:(document.getElementById(id)||{textContent:'(no element)'}).textContent.trim()}));
  });
  for(const o of outs){
    const bad = /\b(null|NaN|undefined|Infinity)\b/.test(o.text);
    console.log(o.id + (bad?'  [BAD] ':'  ') + o.text.slice(0,220));
  }
  console.log('ERRORS:', errs);
  await b.close();
})();
