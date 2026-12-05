const puppeteer = require('puppeteer');
(async () => {
  const b = await puppeteer.launch({headless:'new', args:['--no-sandbox']});
  const p = await b.newPage();
  await p.setViewport({width:1440, height:900});
  await p.goto('file:///Users/mymac/tt/periodic-table.html', {waitUntil:'networkidle0'});
  await p.click('.tab[data-tab="tools"]');
  const res = await p.evaluate(() => {
    return [...document.querySelectorAll('#tools-view table')].map(t => ({
      cls: t.className, w: Math.round(t.getBoundingClientRect().width),
      parent: t.parentElement.id || t.parentElement.className,
      pw: Math.round(t.parentElement.getBoundingClientRect().width),
      firstTh: t.querySelector('th') ? t.querySelector('th').textContent : ''
    }));
  });
  console.log(res);
  await b.close();
})();
