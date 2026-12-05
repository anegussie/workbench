const puppeteer = require('/Users/mymac/node_modules/puppeteer');
(async () => {
  const b = await puppeteer.launch({args:['--no-sandbox']});
  const p = await b.newPage();
  const errs=[]; p.on('pageerror', e=>errs.push(e.message));
  await p.goto('file:///Users/mymac/tt/periodic-table.html', {waitUntil:'networkidle0'});
  const res = await p.evaluate(() => {
    const qs = ['transition metal mp>2000','gas density<2','Fe steel','rare earth magnet','light metal','alkaline earth metal','dense liquid','liquid metal','high melting point metal','superconductor low temp','paramagnetic lanthanide','mp between 500 and 1000','group 1 gas','cas 1332-10-1','NdFeB','battery','wire','catalyst','alloy','isotope','half-life>1000','abundance','work function high','bandgap>1','dangerous','cheap','expensive','recyclable','strong','ductile','transparent'];
    const out = {};
    for (const q of qs){ state.search=q; out[q]=ELEMENTS.filter(e=>matches(e)).map(e=>e.s).slice(0,14).join(' '); }
    state.search='';
    return out;
  });
  for (const [q,v] of Object.entries(res)) console.log((q+' ').padEnd(28), v);
  console.log('errs', errs);
  await b.close();
})();
