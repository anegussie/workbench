const puppeteer = require('puppeteer');
(async () => {
  const b = await puppeteer.launch({ headless:'new', args:['--no-sandbox']});
  const p = await b.newPage();
  await p.goto('file:///Users/mymac/tt/periodic-table.html',{waitUntil:'domcontentloaded',timeout:30000});
  const qs = ['bcc crystal','third ionization energy 30 eV','heavy gas','diatomic','19th century','rare earth metal','spin 0','not radioactive'];
  const out = await p.evaluate(list => list.map(q => [q, JSON.stringify(parseQueryCached(q))]), qs);
  out.forEach(([q,j])=>console.log(q,'\n   ->',j));
  await b.close();
})().catch(e=>console.error('FAIL',e.message));
