const puppeteer = require('puppeteer');
(async () => {
  const b = await puppeteer.launch({ head: 'new' });
  const p = await b.newPage();
  await p.goto('file:///Users/mymac/tt/periodic-table.html', { waitUntil: 'networkidle2' });
  await p.setViewport({ width: 1400, height: 900 });
  await p.evaluate(() => { state.search = 'mp>1000'; renderTable(); });
  await p.screenshot({ path: '/Users/mymac/tt/.shot_dim.png' });
  await p.evaluate(() => { state.search = ''; state.colorBy = 'tc'; renderTable(); });
  await p.screenshot({ path: '/Users/mymac/tt/.shot_tc.png' });
  await b.close();
})();
