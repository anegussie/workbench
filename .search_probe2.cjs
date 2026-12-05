const puppeteer = require('puppeteer');
(async () => {
  const browser = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'] });
  const page = await browser.newPage();
  await page.goto('file:///Users/mymac/tt/periodic-table.html', { waitUntil: 'networkidle0' });
  await new Promise(r => setTimeout(r, 400));
  const res = await page.evaluate(() => PRESETS.map(([label, q]) => ({
    label, q, n: ELEMENTS.filter(e => matches(e, q)).length
  })));
  for (const r of res) console.log(`${r.n}\t${r.label}\t[${r.q}]`);
  // extra semantic queries
  const more = await page.evaluate(() => [
    'gas at STP', 'liquid at room temperature', 'solid at room temperature', 'metalloid',
    'oxidation state 3', 'alkaline earth', 'post-transition', 'actinide', 'transuranic',
    'heavy elements', 'light elements', 'precious metal', 'battery metal', 'catalyst',
    'densest', 'lowest melting point', 'highest boiling point', 'most abundant in crust',
    'most expensive', 'strongest', 'hardest', 'least dense', 'largest atom', 'smallest atom',
    'half life above 1e9 years', 'atomic mass above 200 u', 'lattice constant 350 pm',
    'density between 8 and 12 g/cm3', 'melting point under 300 K', 'boiling point over 3000 C',
    'work function 4.5 eV', 'ionization energy 5.5 eV', 'electron affinity above 2 eV',
    'thermal conductivity 200 W/m K', 'resistivity less than 1e-7 ohm m', 'curie temp 1000 K',
    'group 1 gas', 'period 4 transition metal', 'ferromagnetic above curie 500',
    'superconductor below 10 K', 'natural', 'synthetic', 'stable', 'radioactive',
    'cas 7440', 'Fe Ni Cu', 'iron or nickel', 'lead poison', 'isotope', 'isotopes'
  ].map(q => ({ q, n: ELEMENTS.filter(e => matches(e, q)).length, parsed: parseQueryCached(q) })));
  for (const r of more) console.log(`${String(r.n).padStart(4)}  "${r.q}"  conds=${JSON.stringify(r.parsed.conds)} words=${JSON.stringify(r.parsed.words)}`);
  await browser.close();
})();
