const puppeteer = require('puppeteer');
(async () => {
  const b = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'] });
  const p = await b.newPage();
  await p.goto('file:///Users/mymac/tt/periodic-table.html', { waitUntil: 'domcontentloaded', timeout: 30000 });
  const res = await p.evaluate(qs => qs.map(q => {
    let parsed; try { parsed = JSON.stringify(parseQueryCached(q)); } catch (e) { parsed = 'ERR ' + e.message; }
    return [q, ELEMENTS.filter(e => matches(e, q)).length, parsed];
  }), ['harder than 5 mohs', 'harder than 5', 'mohs > 5', 'hardness > 5', 'mohs above 5', 'softest', 'discovered 1800', 'discovered 1800s', 'density greater than 8', 'cost under 10', 'sound faster than 3000 m/s', 'sound faster than 3000']);
  res.forEach(r => console.log(r[0], '=>', r[1], '|', r[2]));
  await b.close();
})().catch(e => console.error(e.message));
