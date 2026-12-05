const puppeteer = require('puppeteer');
(async () => {
  const browser = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'] });
  const page = await browser.newPage();
  const errs = [];
  page.on('console', m => { if (m.type()==='error'||m.type()==='warning') { const t=m.text(); if(!errs.includes(t)) errs.push('[console] '+t); } });
  page.on('pageerror', e => errs.push('[pageerror] ' + e.message));
  await page.setViewport({ width: 1400, height: 1000 });
  await page.goto('file://' + __dirname + '/periodic-table.html', { waitUntil: 'networkidle2' });

  const tabs = ['table','trends','chem','eng','mats','phys','tools','data'];
  const summary = {};
  for (const t of tabs) {
    await page.evaluate(t => document.querySelector(`[data-tab="${t}"]`).click(), t);
    const r = await page.evaluate(() => {
      const txt = document.body.textContent;
      const bad = txt.match(/NaN|undefined|\[object Object\]|Infinity/g) || [];
      const ctx = [];
      const re = /.{0,60}(NaN|undefined|\[object Object\]|Infinity).{0,60}/g; let m;
      while ((m = re.exec(txt)) && ctx.length < 25) ctx.push(m[0].replace(/\s+/g,' ').trim());
      return { bad: bad.length, ctx, chars: txt.length };
    });
    summary[t] = r;
  }
  for (const t of tabs) {
    console.log(`--- tab ${t}: ${summary[t].bad} suspicious tokens, ${summary[t].chars} chars`);
    summary[t].ctx.forEach(c => console.log('    ' + c));
  }
  console.log('\nERRORS:', errs.length ? errs.join('\n') : 'none');
  await browser.close();
})();
