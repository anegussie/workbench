const puppeteer = require('puppeteer-core');
(async () => {
  const b = await puppeteer.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:'new',args:['--no-sandbox']});
  const p = await b.newPage();
  p.on('console', m => console.log('CONSOLE', m.type(), m.text().slice(0,300)));
  p.on('pageerror', e => console.log('PAGEERROR', e.message));
  await p.goto('file:///Users/mymac/tt/periodic-table.html', {waitUntil:'networkidle0'});
  const info = await p.evaluate(() => ({
    els: typeof ELEMENTS === 'undefined' ? 'undefined' : ELEMENTS.length,
    props: typeof PROPS === 'undefined' ? 'undefined' : Object.keys(PROPS).length,
    cells: document.querySelectorAll('.cell').length,
    tabs: document.querySelectorAll('[data-tab]').length,
    wf: ELEMENTS.filter(e=>e.wf!=null).length
  }));
  console.log(info);
  await b.close();
})();
