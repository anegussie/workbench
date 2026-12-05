const puppeteer = require('puppeteer');
(async () => {
  const b = await puppeteer.launch({headless:'new', args:['--no-sandbox']});
  const p = await b.newPage();
  await p.goto('file://' + __dirname + '/periodic-table.html', {waitUntil:'networkidle2'});
  const r = await p.evaluate(() => {
    switchTab('tools');
    return CELL_PAIRS.map(([name, cat, an]) => {
      tools.cellCat = cat; tools.cellAn = an; cellReport();
      return [name, document.getElementById('cellOut').textContent.replace(/\s+/g,' ').slice(0,90)];
    });
  });
  r.forEach(x => console.log(x[0], '=>', x[1]));
  await b.close();
})();
