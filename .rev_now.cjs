const puppeteer = require('puppeteer');
(async () => {
  const browser = await puppeteer.launch({headless:'new', args:['--no-sandbox']});
  const page = await browser.newPage();
  await page.setViewport({width:1400, height:1000});
  const errs = [];
  page.on('pageerror', e => errs.push('pageerror: '+e.message));
  page.on('console', m => { if(m.type()==='error') errs.push('console: '+m.text()); });
  await page.goto('file:///Users/mymac/tt/periodic-table.html', {waitUntil:'networkidle0'});
  const tabs = await page.$$eval('.tab', ts => ts.map(t => t.dataset.tab));
  for(const tab of tabs){
    await page.click('.tab[data-tab="'+tab+'"]');
    await new Promise(r=>setTimeout(r,300));
    const text = await page.$eval('#'+tab+'-view', el => el.textContent);
    const bad = [...text.matchAll(/\b(null|undefined|NaN|Infinity|-Infinity)\b/g)];
    console.log(tab, 'len', text.length, 'bad tokens:', bad.length ? bad.slice(0,10).map(b=>b[0]) : 'none');
  }
  console.log('ERRORS:', errs);
  await browser.close();
})();
