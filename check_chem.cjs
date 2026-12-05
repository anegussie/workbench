const puppeteer = require('/Users/mymac/node_modules/puppeteer');
(async () => {
  const b = await puppeteer.launch({args:['--no-sandbox']});
  const p = await b.newPage();
  await p.goto('file:///Users/mymac/tt/periodic-table.html', {waitUntil:'networkidle0'});
  const txt = await p.evaluate(() => { switchTab('chem'); return document.getElementById('tab-chem').textContent; });
  const m = txt.match(/.{40}NdNd.{40}/);
  console.log('context:', m ? m[0] : 'not found');
  const nan = (txt.match(/.{30}NaN.{30}/g)||[]).slice(0,5);
  console.log('NaN contexts:', nan);
  await b.close();
})();
