const puppeteer = require('puppeteer');
(async () => {
  const b = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'] });
  const p = await b.newPage();
  const errs = [];
  p.on('pageerror', e => errs.push('[pageerror] ' + e.message));
  p.on('console', m => { if (m.type() === 'error') errs.push('[console.error] ' + m.text()); });
  await p.goto('file://' + __dirname + '/periodic-table.html', { waitUntil: 'networkidle0' });
  for (const tab of ['chem','data']) {
    const r = await p.evaluate((t) => {
      document.querySelector(`[data-tab="${t}"]`).click();
      const panel = document.getElementById(t + '-view') || document.querySelector('.table-wrap');
      const html = panel ? panel.innerHTML : '';
      const hits = [];
      const re = /(nan|undefined|NaN|Infinity)/g;
      let m;
      while ((m = re.exec(html)) !== null) {
        hits.push(html.slice(Math.max(0, m.index - 120), m.index + 40).replace(/\s+/g, ' '));
        if (hits.length > 25) break;
      }
      return { panelId: panel ? panel.id : null, hits };
    }, tab);
    console.log('--- ' + tab + ' ---');
    r.hits.forEach(h => console.log('  ' + h));
  }
  console.log('errors:', errs);
  await b.close();
})();
