const puppeteer = require('puppeteer');
(async () => {
  const browser = await puppeteer.launch({headless: 'new', args: ['--no-sandbox']});
  const page = await browser.newPage();
  page.on('pageerror', e => console.log('PAGEERROR:', e.message));
  page.on('console', m => { if (m.type() === 'error') console.log('CONSOLE ERROR:', m.text()); });
  await page.setViewport({width: 1280, height: 800});
  await page.goto('file:///Users/mymac/tt/periodic-table.html', {waitUntil: 'networkidle0'});

  await page.screenshot({path: 'v_table.png'});
  // hover tooltip
  const cell = await page.$('#pt .cell');
  await cell.hover();
  await new Promise(r => setTimeout(r, 200));
  await page.screenshot({path: 'v_hover.png'});

  // click element -> dossier
  await page.evaluate(() => { document.querySelectorAll('#pt .cell')[26].click(); });
  await new Promise(r => setTimeout(r, 300));
  await page.screenshot({path: 'v_detail.png', fullPage: false});
  const detail = await page.evaluate(() => document.getElementById('db').textContent.replace(/\s+/g,' ').slice(0,1200));
  console.log('DETAIL Fe:', detail);

  // vapour pressure input
  const vp = await page.evaluate(() => {
    const i = document.getElementById('vpT'); if(!i) return 'no vp widget';
    i.value = '1000'; i.dispatchEvent(new Event('input'));
    return document.getElementById('vpOut').textContent;
  });
  console.log('VP Fe at 1000K:', vp);

  // compare via shift click
  await page.evaluate(() => {
    closeDetail();
    const cells = document.querySelectorAll('#pt .cell');
    onElementClick(ELEMENTS.find(e=>e.s==='Fe'), {shiftKey:true});
    onElementClick(ELEMENTS.find(e=>e.s==='Cu'), {shiftKey:true});
  });
  await page.screenshot({path: 'v_compare.png'});
  const cmpBefore = await page.evaluate(() => state.compare.slice());
  await page.click('#compareBtn');
  const cmpAfter = await page.evaluate(() => state.compare.slice());
  console.log('COMPARE before/after toggle:', cmpBefore, cmpAfter);

  // temp unit change while on engineering tab
  await page.click('.tab[data-tab="eng"]');
  await page.select('#tempUnit', 'C');
  await new Promise(r => setTimeout(r, 200));
  const engFirst = await page.evaluate(() => document.querySelector('#thermalTable tbody tr').textContent.replace(/\s+/g,' ').trim());
  console.log('ENG row after C unit:', engFirst);

  for (const tab of ['trends','chem','eng','phys','tools','data']) {
    await page.click('.tab[data-tab="'+tab+'"]');
    await new Promise(r => setTimeout(r, 400));
    await page.screenshot({path: 'v_' + tab + '.png'});
  }
  await browser.close();
})();
