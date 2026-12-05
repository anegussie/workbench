const puppeteer = require('puppeteer');
(async () => {
  const b = await puppeteer.launch({headless:'new', args:['--no-sandbox']});
  const p = await b.newPage();
  await p.setViewport({width:1400,height:1000});
  const errs = [];
  p.on('pageerror', e => errs.push('pageerror: '+e.message));
  p.on('console', m => { if(m.type()==='error') errs.push('console: '+m.text()); });
  await p.goto('file:///Users/mymac/tt/periodic-table.html', {waitUntil:'networkidle0'});
  const out = await p.evaluate(() => {
    const res = [];
    const scan = (label, node) => {
      const t = node.textContent;
      const m = t.match(/\bNaN\b|\bundefined\b|\bInfinity\b|\bnull\b/);
      if(m) res.push(label + ' -> ' + t.slice(Math.max(0, t.indexOf(m[0])-60), t.indexOf(m[0])+40));
    };
    for(const tab of ['table','trends','chem','eng','phys','tools','data']){
      switchTab(tab);
      scan(tab, document.getElementById(tab + '-view') || document.getElementById('pt'));
    }
    // sweep color-by for every numeric property (legend + table)
    for(const k of numProps()){ state.colorBy = k; renderTable(); }
    state.colorBy = 'category'; renderTable();
    // sweep cell values
    for(const k of numProps()){ state.cellValue = k; renderTable(); }
    state.cellValue = 'en'; renderTable();
    scan('legend', document.getElementById('legend'));
    // compare
    onElementClick(ELEMENTS.find(e=>e.s==='Fe'), {shiftKey:true});
    onElementClick(ELEMENTS.find(e=>e.s==='Cu'), {shiftKey:true});
    renderCompare();
    scan('compare', document.getElementById('cc'));
    // tools: exercise every input
    const set = (id, v) => { const el = document.getElementById(id); if(el){ el.value = v; el.dispatchEvent(new Event('input')); } };
    set('actIso','U-238'); set('actMass',5); set('actTime',10);
    set('gasEl','O2'); set('gasT', 500); set('gasP', 2);
    set('solEl','CaCl2'); set('solM', 0.5);
    set('phSpecies','NH3'); set('phC', 0.01);
    set('pEl','W'); set('pT', 2000); set('pP', 5);
    set('hEl','Cu'); set('hMass', 200); set('hT1', 20); set('hT2', 800); set('hPower', 2000);
    set('cellCat','Fe³⁺ + 3 e⁻ = Fe(s)'); set('cellAn','Al³⁺ + 3 e⁻ = Al(s)');
    set('uGroup','pressure'); set('uValue', 101325); set('uFrom','Pa');
    return res;
  });
  console.log(out.length ? out.join('\n') : 'clean');
  console.log(errs.join('\n') || 'no js errors');
  await b.close();
})();
