const puppeteer = require('puppeteer');
(async () => {
  const b = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'] });
  const p = await b.newPage();
  const errs=[]; p.on('pageerror',e=>errs.push(e.message));
  await p.goto('file:///Users/mymac/tt/periodic-table.html', { waitUntil: 'domcontentloaded', timeout: 30000 });
  const res = await p.evaluate(qs => qs.map(q => {
    let parsed; try { parsed = JSON.stringify(parseQueryCached(q)); } catch (e) { parsed = 'ERR ' + e.message; }
    return [q, ELEMENTS.filter(e => matches(e, q)).length, parsed];
  }), ['harder than 5 mohs','harder than 5 mohs and denser than 8','density 19.3 g/cm3','radius around 150 pm','mp 273 C','bp near 20 C','resistivity 1.68e-8 ohm m','work function under 4.5 eV','ionization energy between 5 and 6 eV','thermal conductivity above 200 w/m k','sound speed 12000 m/s','half-life 4.5 billion years','young modulus 200 GPa','lattice constant 543 pm','atomic mass around 12','boiling point below 0 C','gas at STP','metals only','superconductor','ferromagnetic','liquid at room temperature','radioactive','stable isotope','expensive','cheap']);
  res.forEach(r => console.log(r[0], '=>', r[1], '|', r[2]));
  console.log('errors:', errs);
  await b.close();
})().catch(e => console.error(e.message));
