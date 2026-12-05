const puppeteer = require('puppeteer');
(async () => {
  const b = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'] });
  const p = await b.newPage();
  await p.goto('file:///Users/mymac/tt/periodic-table.html', { waitUntil: 'domcontentloaded' });
  await new Promise(r => setTimeout(r, 600));
  const queries = [
    ['gas','any'],['metalloid',6],['transition metal',63],['group 17',7],['block d',38],
    ['boiling below 300',null],['melting point above 1500',null],['hardness 7',null],['mp between 500 and 1000',null],
    ['atomic number 26',1],['z 26',1],['number 26',1],['not metal',null],['nonmetal',17],
    ['half-life 4.5e9',1],['density about 8',null],['superconductor',null],['work function',null],
    ['lanthanide',15],['actinide',15],['liquid',2],['solid',null],['period 3',8],['radioactive',null],
    ['stable',null],['crust above 10000 ppm',1],['teffus 5',null],['thermal diffusivity above 100',null],
    ['fermi above 5',null],['lattice 5.4',null],['poisson 0.3',null],['curie 1000',null],['spin 1/2',null],
    ['cas 7440',1],['unpair 4',null],['discovery 1800',null],['approx density 11',null],['bp ~ 3000',null],
    ['~5.4',null],['above -200',null],['electron affinity 3',null],['ionization 5',null],['density less than 2',null],
    ['metalloid AND density above 2',null],['Fe Ni Cu',3],['oxide',null],['battery',null],['CuSO4',null],
    ['H2O',null],['phase liquid at room temperature',null]
  ];
  for (const [q, exp] of queries) {
    const r = await p.evaluate(q => {
      state.search = q;
      const hits = ELEMENTS.filter(e => matches(e));
      return { n: hits.length, sample: hits.slice(0,8).map(e => e.s).join(' ') };
    }, q);
    console.log(String(r.n).padStart(4,' ') + '  ' + q.padEnd(34) + ' expect ' + String(exp) + '  ' + r.sample);
  }
  await b.close();
})();
