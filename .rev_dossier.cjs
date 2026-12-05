const puppeteer = require('puppeteer');
(async () => {
  const browser = await puppeteer.launch({headless:'new', args:['--no-sandbox']});
  const page = await browser.newPage();
  await page.setViewport({width:1400, height:1200});
  const errs=[]; page.on('pageerror', e=>errs.push('pageerror: '+e.message));
  page.on('console', m=>{ if(m.type()==='error') errs.push('console: '+m.text()); });
  await page.goto('file:///Users/mymac/tt/periodic-table.html', {waitUntil:'networkidle0'});
  const issues = {};
  for(let z=1; z<=118; z++){
    await page.evaluate(z => { window.showDetail(window.elByZ(z)); }, z);
    await new Promise(r=>setTimeout(r,60));
    const text = await page.evaluate(() => document.getElementById('dp').textContent);
    const bad = [...text.matchAll(/\b(null|undefined|NaN|Infinity|-Infinity)\b/g)].map(m=>m[0]);
    if(bad.length) issues[z] = bad;
    // look for odd duplicated unit patterns
    const dup = [...text.matchAll(/(\b(?:K|MPa|GPa|W\/m K|g\/cm3|eV|J\/mol K|kJ\/mol)\s+\1)/g)].map(m=>m[0]);
    if(dup.length) issues[z] = (issues[z]||[]).concat('dup:' + dup);
  }
  console.log(JSON.stringify(issues, null, 1));
  console.log('ERRORS:', errs);
  await browser.close();
})();
