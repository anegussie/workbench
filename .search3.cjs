const puppeteer = require('puppeteer');
(async () => {
  const b = await puppeteer.launch({ headless:'new', args:['--no-sandbox']});
  const p = await b.newPage();
  const errs=[]; p.on('pageerror',e=>errs.push(e.message));
  await p.goto('file:///Users/mymac/tt/periodic-table.html',{waitUntil:'domcontentloaded',timeout:30000});
  const qs=['bcc crystal','not bcc','fcc crystal','third ionization energy 30 eV','second ionisation energy 12 eV',
    '19th century','20th century','discovered 1900s','diatomic','rarest element','common element','heavy gas',
    'metals only','nonmetal gas','liquid metal','alkali metal','superconductor above 5 K','mp below 0 C',
    'half life between 1000 and 1 million years','density 19 g/cm3','resistivity 1.68e-8 ohm m','lattice 316 pm',
    'spin 1/2','oxidation state 4','cas 7440-41-7','boiling point less than 300 K','melting point around 1000 K'];
  const out = await p.evaluate(list => list.map(q => [q, ELEMENTS.filter(e => matches(e,q)).length, JSON.stringify(parseQueryCached(q))]), qs);
  out.forEach(([q,n,c]) => console.log((n+'').padStart(4)+'  '+q.padEnd(42)+' '+c.slice(0,90)));
  console.log('ERRORS', errs);
  await b.close();
})().catch(e=>console.error('FAIL',e.message));
