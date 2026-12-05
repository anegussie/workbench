const puppeteer = require('puppeteer');

(async () => {
  const b = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox', '--disable-gpu'] });
  const p = await b.newPage();
  await p.goto('file:///Users/mymac/tt/periodic-table.html', { waitUntil: 'networkidle0' });
  const out = await p.evaluate(() => {
    const queries = [
      'cas 7440-41-6', 'cas=7440-47-3', 'cas 7440', 'atomic number 26', 'z 26', 'number 26',
      'boiling below 300', 'melting point above 1500', 'density about 8', 'mp between 500 and 1000',
      'not metal', 'group 17', 'block d', 'phase gas', 'period 4', 'work function',
      'superconductor', 'battery', 'half-life 4.5e9', 'radius 100 pm', 'ionisation 5.98',
      'Fe Ni Cu', 'lanthanide', 'heavy metal', 'crystal structure fcc', 'mag ferro',
      'discovered 1800', 'recycle high', 'supply scarce', 'uses solder', 'stable=false',
      'sym=Cu', 'name=nitrogen', 'hardness 7', 'bandgap 1.1', 'sound 5000', 'cost 30',
      'atomic mass 12', 'electronegativity 3', 'state liquid', 'boiling point under 100',
      'critical temp', 'skin depth', 'lattice 5.4', 'poisson 0.3', 'curie 1000'
    ];
    return queries.map(q => {
      const pr = parseQuery(q);
      const hits = ELEMENTS.filter(e => matches(e)).length; // with no state.search set -> wrong; do properly
      return null;
    });
  });
  await b.close();
})().catch(e => console.error(e.stack));
