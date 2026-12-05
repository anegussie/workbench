const puppeteer = require('puppeteer');
(async () => {
  const b = await puppeteer.launch({headless:'new', args:['--no-sandbox']});
  const p = await b.newPage();
  p.on('pageerror', e => console.log('PAGEERROR:', e.message));
  p.on('console', m => console.log('CONSOLE:', m.text().slice(0,200)));
  await p.goto('file:///Users/mymac/tt/periodic-table.html', {waitUntil:'networkidle0'});
  const r = await p.evaluate(() => {
    const out = [];
    out.push('typeof matches=' + typeof matches);
    out.push('typeof state=' + typeof state);
    out.push('matches("Fe")=' + (typeof matches === 'function' ? matches('Fe').length : 'n/a'));
    out.push('state=' + JSON.stringify(state));
    out.push('engTables=' + (document.getElementById('engTables') ? 'ok' : 'missing'));
    out.push('tabs=' + document.querySelectorAll('.tab').length);
    out.push('cells=' + document.querySelectorAll('#pt .cell').length);
    out.push('presets=' + document.querySelectorAll('.chip').length);
    return out;
  });
  console.log(r.join('\n'));
  await b.close();
})();
