const puppeteer = require('puppeteer');
(async () => {
  const b = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'] });
  const p = await b.newPage();
  const errs=[]; p.on('pageerror',e=>errs.push(e.message));
  await p.goto('file:///Users/mymac/tt/periodic-table.html', { waitUntil: 'domcontentloaded', timeout: 30000 });
  const res = await p.evaluate(qs => qs.map(q => {
    let parsed; try { parsed = JSON.stringify(parseQueryCached(q)); } catch (e) { parsed = 'ERR ' + e.message; }
    return [q, ELEMENTS.filter(e => matches(e, q)).length, parsed];
  }), ['half-life 4.5 billion years','half life longer than 1 billion years','mp between 1000 and 2000 K','mp above 1000 C','harder than 5 mohs','sound 12000 m/s','density around 19 g/cm3','resistivity 1.68e-8 ohm m','radius 150 pm','wavelength not relevant','atomic number 26','zinc','melting point 0 C','bp below -100 C','half life 12 seconds','half life 30 minutes','conducted electricity','metals only','only metals','nonmetal','transition metal','lanthanide','actinide','rare earth','superconductor below 20 K','curie temperature above 500 C']);
  res.forEach(r => console.log(r[0], '=>', r[1], '|', r[2]));
  console.log('errors:', errs);
  await b.close();
})().catch(e => console.error(e.message));
