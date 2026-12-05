const puppeteer = require('puppeteer');
(async () => {
  const browser = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'] });
  const page = await browser.newPage();
  const errs = [];
  page.on('pageerror', e => errs.push('PAGEERROR: ' + e.message));
  await page.goto('file:///Users/mymac/tt/periodic-table.html', { waitUntil: 'networkidle0' });

  const queries = [
    'gas at room temperature', 'liquid at room temperature', 'solid at room temperature',
    'noble gas', 'alkali metal', 'lanthanide', 'actinide', 'transition metal', 'metalloid',
    'refractory', 'radioactive', 'stable', 'synthetic', 'ferromagnetic', 'superconductor',
    'mp > 1000', 'bp < 300', 'density between 8 and 12 g/cm3', 'atomic number 26',
    'z = 26', 'CAS 7440-41-5', 'half life > 1e9 years', 'spin 1/2', 'oxidation state 3',
    'group 17', 'period 6', 'block d', 'crystal fcc', 'not metal', 'except iron',
    'densest', 'largest atom', 'highest melting point', 'lowest melting point',
    'most abundant', 'rarest element', 'longest half life', 'work function above 4.5 eV',
    'bandgap around 1.1 eV', 'radius 1.5 A', 'lattice 350 pm', 'abundance 10000 ppm',
    'steel', 'glass', 'expensive', 'cheap', 'toxic', 'liquid', 'gas', 'metal',
    'ionic radius 100 pm', 'thermal conductivity 400', 'resistivity 1.7e-8 ohm m',
    'boiling point under 300 C', 'melting point above 1000 F', 'mass 238', 'electron affinity 3 eV'
  ];
  const results = await page.evaluate(qs => {
    return qs.map(q => {
      try {
        const parsed = parseQueryCached(q);
        const n = ELEMENTS.filter(e => matches(e, q)).length;
        return { q, n, conds: parsed.conds.map(c => c.join(' ')).join('; '), words: parsed.words.join(',') };
      } catch (err) { return { q, error: err.message }; }
    });
  }, queries);
  results.forEach(r => console.log(JSON.stringify(r)));
  console.log('errors:', errs.length ? errs : 'none');
  await browser.close();
})();
