const puppeteer = require('puppeteer');
(async () => {
  const browser = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'] });
  const page = await browser.newPage();
  const errs = [];
  page.on('console', m => { if (m.type()==='error'||m.type()==='warning'){const t=m.text(); if(!errs.includes(t))errs.push('[console] '+t);} });
  page.on('pageerror', e => errs.push('[pageerror] ' + e.message));
  await page.setViewport({ width: 1400, height: 1000 });
  await page.goto('file://' + __dirname + '/periodic-table.html', { waitUntil: 'networkidle2' });

  const tabs = ['table','trends','chem','eng','mats','phys','tools','data'];
  for (const t of tabs) {
    await page.evaluate(t => document.querySelector(`[data-tab="${t}"]`).click(), t);
    const r = await page.evaluate(() => {
      const nodes = [...document.querySelectorAll('#table-view, .view')].filter(n => n.style.display !== 'none' && n.offsetParent);
      let txt = '';
      nodes.forEach(n => txt += n.textContent + '\n');
      const ctx = [];
      const re = /.{0,60}(NaN|undefined|\[object Object\]|Infinity|null).{0,60}/g; let m;
      while ((m = re.exec(txt)) && ctx.length < 20) ctx.push(m[0].replace(/\s+/g,' ').trim());
      return { chars: txt.length, ctx };
    });
    console.log(`--- ${t}: ${r.chars} visible chars`);
    r.ctx.forEach(c => console.log('    ' + c));
  }
  console.log('\nERRORS: ' + (errs.length ? errs.join('\n') : 'none'));
  await browser.close();
})();
