const puppeteer = require('/Users/mymac/node_modules/puppeteer');
(async () => {
  const b = await puppeteer.launch({args:['--no-sandbox']});
  const p = await b.newPage();
  await p.goto('file:///Users/mymac/tt/periodic-table.html', {waitUntil:'networkidle0'});
  const r = await p.evaluate(() => {
    state.search = 'Fe';
    const hits = ELEMENTS.filter(e => matches(e)).map(e => {
      const hay = searchHaystack(e);
      const m = hay.match(/\bfe\b/);
      return e.s + ' -> ' + (m ? hay.slice(Math.max(0,m.index-40), m.index+40) : 'symbol/name');
    });
    state.search='';
    return hits;
  });
  console.log(r.join('\n'));
  await b.close();
})();
