const puppeteer = require('puppeteer');
(async () => {
  const b = await puppeteer.launch({headless:'new', args:['--no-sandbox']});
  const p = await b.newPage();
  p.on('pageerror', e => console.log('PAGEERROR:', e.message));
  await p.goto('file:///Users/mymac/tt/periodic-table.html', {waitUntil:'networkidle0'});
  const ids = await p.evaluate(() => {
    const want = ['search','filterSelect','colorBy','cellValue','tempToggle','compareBtn','pt','legend','view','resultCount','trendGrid','trendSelect','trendMode','engTables','physView','toolsView','dataView','dataSearch','formulaInput','solFormula','solM','solV','solResult'];
    return want.map(i => i + ':' + (document.getElementById(i) ? 'ok' : 'MISSING'));
  });
  console.log(ids.join('\n'));
  await b.close();
})();
