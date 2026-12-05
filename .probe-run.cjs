const puppeteer = require('puppeteer-core');
(async () => {
  const b = await puppeteer.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:'new',args:['--no-sandbox']});
  const p = await b.newPage();
  await p.setViewport({width:1400,height:900});
  p.on('console', m => console.log('CONSOLE', m.type(), m.text()));
  p.on('pageerror', e => console.log('PAGEERROR', e.message));
  await p.goto('file:///Users/mymac/tt/periodic-table.html',{waitUntil:'networkidle0'});
  const info = await p.evaluate(() => ({
    hasELEMENTS: typeof ELEMENTS !== 'undefined',
    n: typeof ELEMENTS !== 'undefined' ? ELEMENTS.length : 0,
    hasPOS: typeof POS !== 'undefined',
    hasPROPS: typeof PROPS !== 'undefined',
    bodyScripts: document.scripts.length,
    cells: document.querySelectorAll('.cell').length,
    count: document.getElementById('count').textContent
  }));
  console.log(info);
  await b.close();
})();
