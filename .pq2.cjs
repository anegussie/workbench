const puppeteer = require('puppeteer');
(async () => {
  const b = await puppeteer.launch({ headless:'new', args:['--no-sandbox']});
  const p = await b.newPage();
  await p.goto('file:///Users/mymac/tt/periodic-table.html',{waitUntil:'domcontentloaded',timeout:30000});
  const qs=['half life 5 years','half life 5.27 years','half life about 5 years','half life ~5 years','mp 1000 K','density 8 g/cm3','atomic mass 56','en 2.2','z 26','group 17','period 4'];
  const out = await p.evaluate(list => list.map(q => [q, JSON.stringify(parseQueryCached(q)), ELEMENTS.filter(e=>matches(e,q)).length]), qs);
  out.forEach(([q,c,n])=>console.log((n+'').padStart(4)+'  '+q.padEnd(24)+' '+c));
  await b.close();
})().catch(e=>console.error('FAIL',e.message));
