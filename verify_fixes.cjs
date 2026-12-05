const puppeteer = require('/Users/mymac/node_modules/puppeteer');
(async () => {
  const browser = await puppeteer.launch({args:['--no-sandbox']});
  const page = await browser.newPage();
  const errors = [];
  page.on('console', m => { if (m.type() === 'error') errors.push('CONSOLE: ' + m.text().slice(0,150)); });
  page.on('pageerror', e => errors.push('PAGEERROR: ' + e.message));
  await page.goto('file:///Users/mymac/tt/periodic-table.html', {waitUntil:'networkidle0'});
  const out = await page.evaluate(() => {
    const qs = ['liquid','gas','solid','ferromagnetic','gas phase','phase=gas','phase=liquid','rare earth','alkaline earth','transition metal','noble gas','alkali metal','metalloid','superconductor','aluminium','sulphur','caesium','nonmetal','post-transition','group 2','period 3','block p','cas 7440-42-8','cas7440-42-8','1','1000','bcc','hcp','fcc','radioactive','stable','synthetic','natural','steel','magnet','toxic','refractory','ndfeb','metal','semiconductor','heavy','light'];
    const r = {};
    for (const q of qs) r[q] = ELEMENTS.filter(e => { state.search = q; return matches(e); }).length;
    state.search = '';
    const get = s => ELEMENTS.find(e=>e.s===s);
    const derived = ['Cu','Al','Fe','W','Zn','Hg','Na','Ca','Sn','Pb','Pd','Au','Si','Li'].map(s=>{const e=get(s); return {s, nFree:nFree(e), ve:e.ve, fermi:e.fermi, plasma:e.plasma, rws:e.rws};});
    return {search:r, derived, props:{tensile:PROPS.tensile, vdw:PROPS.vdw, sub:PROPS.sub, young:PROPS.young, bulk:PROPS.bulk}, nprops:Object.keys(PROPS).length};
  });
  console.log('search:'); for (const [q,c] of Object.entries(out.search)) console.log('  '+q.padEnd(18)+' = '+c);
  console.log('derived:'); out.derived.forEach(d=>console.log('  ', d.s, 'nFree', d.nFree, 've', d.ve, 'fermi', d.fermi, 'plasma', d.plasma, 'rws(pm)', d.rws));
  console.log('PROPS:', JSON.stringify(out.props), 'count', out.nprops);
  console.log('errors:', errors.length ? errors : 'none');
  await browser.close();
})();
