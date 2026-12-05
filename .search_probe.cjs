const puppeteer = require('puppeteer');

const queries = [
  'melting point above 1000', 'mp between 500 and 1000 K', 'mp 500 to 1000',
  'atomic number 20-30', 'density 7.8', 'density above 19 g/cm3', 'resistivity 1.7e-8 ohm m',
  'work function above 4.5 ev', 'bandgap around 1.1 eV', 'boiling point below 300 K',
  'half life 5000 years', 'abundance above 10000 ppm', 'lattice 5.43 Å', 'radius 1.5 A',
  'group 17', 'period 6', 'block d', 'phase gas', 'phase liquid', 'noble gas',
  'transition metal', 'not metal', 'lanthanide', 'crystal fcc', 'crystal hcp',
  'ferromagnetic', 'superconductor', 'refractory', 'liquid at room temperature',
  'ionization energy above 1000 kJ/mol', 'critical temperature above 10 K',
  'thermal conductivity above 100 W/m K', 'discovered 1800-1900', '1900s',
  'everything except mercury', 'sound speed above 1000 m/s', 'cas 7440-42-8',
  'gas at STP', 'alkali metal', 'cost above 1000', 'young modulus above 100 GPa',
  'melting point -50 to 100 C', 'hardness above 8', 'electron affinity above 3 eV',
  'neutrons 14', 'spin 1/2', 'oxidation state 3', 'oxide', 'halide', 'hydride'
];

(async () => {
  const browser = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'] });
  const page = await browser.newPage();
  await page.goto('file:///Users/mymac/tt/periodic-table.html', { waitUntil: 'networkidle0' });
  await new Promise(r => setTimeout(r, 500));

  const out = await page.evaluate(qs => qs.map(q => {
    const parsed = parseQuery(q);
    const hits = ELEMENTS.filter(e => matches(e, q)).map(e => e.s);
    return { q, conds: parsed.conds.map(c => JSON.stringify(c)), words: parsed.words, n: hits.length, list: hits.slice(0, 12).join(',') };
  }), queries);

  for (const r of out) {
    console.log(`\n"${r.q}" -> ${r.n} [${r.list}]`);
    console.log(`   conds: ${r.conds.join(' | ')}`);
    if (r.words.length) console.log(`   words : ${r.words.join(', ')}`);
  }
  await browser.close();
})();
