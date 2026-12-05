const puppeteer = require('puppeteer');
(async () => {
  const b = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'] });
  const p = await b.newPage();
  await p.goto('file:///Users/mymac/tt/periodic-table.html', { waitUntil: 'domcontentloaded', timeout: 30000 });
  const qs = [
    'liquid at room temperature','gas at room temperature','solid at room temperature',
    'superconductor below 10 K','melting point higher than gold','denser than lead',
    'half life longer than 1 billion years','atomic mass between 100 and 120','atomic number 26',
    'boiling point around 3000','third ionization energy 30 eV','electron affinity negative',
    'bcc crystal','not gas','transition metal dense','lanthanides magnetic','alkali metal low melting',
    'most abundant','rarest','cheap','expensive','wire material','semiconductor',
    'CAS 7440-41-7','oxygen','water','salt','gold price','discovered 1900s','19th century',
    'paramagnetic solid','ferromagnetic','lattice constant 300 pm','thermal conductivity above 100',
    'high melting point','low melting point','soft metal','hard element','heavy gas','diatomic','spin 0'
  ];
  const out = await p.evaluate(qs => qs.map(q => [q, ELEMENTS.filter(e => matches(e,q)).length]), qs);
  out.forEach(([q,n])=>console.log((n+'').padStart(4)+'  '+q));
  await b.close();
})().catch(e=>console.error('FAIL', e.message));
