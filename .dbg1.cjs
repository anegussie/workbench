const puppeteer = require('puppeteer');
(async () => {
  const b = await puppeteer.launch({headless:'new', args:['--no-sandbox']});
  const p = await b.newPage();
  p.on('pageerror', e => console.log('PAGEERROR:', e.message));
  p.on('console', m => console.log('CONSOLE', m.type(), m.text().slice(0,200)));
  await p.goto('file:///Users/mymac/tt/periodic-table.html', {waitUntil:'networkidle0'});
  console.log(await p.evaluate(() => ({
    ids: Array.from(document.querySelectorAll('[id]')).map(e => e.id),
    hasTrends: !!document.getElementById('trends-view'),
    typeofSwitch: typeof switchTab
  })));
  await b.close();
})();
