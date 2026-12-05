const puppeteer = require('puppeteer');
(async () => {
  const b = await puppeteer.launch({ headless:'new', args:['--no-sandbox']});
  const p = await b.newPage();
  const errs=[]; p.on('pageerror',e=>errs.push(e.message));
  await p.goto('file:///Users/mymac/tt/periodic-table.html',{waitUntil:'domcontentloaded',timeout:30000});
  const queries = ['liquid','gas','metals','not metal','transition metal','bcc crystal','diatomic','dense than 10','mp below 273','half life 5 years','third ionisation energy 30 eV','19th century','spin 1/2','oxidation state 3','superconductor','ferromagnetic','radioactive','stable','synthetic','abundant','rarest','heavy','low melting','high hardness','battery','magnet'];
  const res = await p.evaluate(list => list.map(q => [q, ELEMENTS.filter(e=>matches(e,q)).length]), queries);
  res.forEach(([q,n])=>console.log((n+'').padStart(4)+'  '+q));
  console.log('ERRORS:', errs);
  await b.close();
})().catch(e=>console.error('FAIL', e.message));
