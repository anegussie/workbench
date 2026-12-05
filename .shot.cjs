const puppeteer = require('puppeteer');
(async () => {
  const b = await puppeteer.launch({headless:'new', args:['--no-sandbox']});
  const p = await b.newPage();
  await p.setViewport({width:1280, height:900, deviceScaleFactor:1});
  await p.goto('file:///Users/mymac/tt/periodic-table.html', {waitUntil:'domcontentloaded'});
  await new Promise(r => setTimeout(r, 900));
  const shots = {};
  const snap = async (name, sel) => { const el = await p.$(sel); if (el) await el.screenshot({path:'shot_'+name+'.png'}); };
  await snap('table', '#pt');
  await snap('legend', '#legend');
  await p.evaluate(() => showDetail(26));
  await new Promise(r=>setTimeout(r,600));
  await snap('dossier', '.dossier');
  await p.evaluate(() => closeDetail());
  const tabs = ['trends','chem','eng','phys','tools','data'];
  for (const t of tabs) {
    await p.evaluate(t => switchTab(t), t);
    await new Promise(r=>setTimeout(r,700));
    await snap(t, '.'+t+'-view');
  }
  await b.close();
  console.log('done');
})();
