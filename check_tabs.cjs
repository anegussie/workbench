const puppeteer = require('/Users/mymac/node_modules/puppeteer');
(async () => {
  const b = await puppeteer.launch({args:['--no-sandbox']});
  const p = await b.newPage();
  const errs = [];
  p.on('console', m => { if (m.type() === 'error') errs.push('CONSOLE: ' + m.text().slice(0,140)); });
  p.on('pageerror', e => errs.push('PAGEERROR: ' + e.message));
  await p.goto('file:///Users/mymac/tt/periodic-table.html', {waitUntil:'networkidle0'});
  const tabs = ['table','trends','chem','eng','mats','phys','tools','data'];
  const res = await p.evaluate((tabs) => {
    const out = {};
    for (const t of tabs) {
      switchTab(t);
      const view = document.getElementById(t + '-view');
      const txt = view.textContent || '';
      out[t] = {
        len: txt.length,
        nan: (txt.match(/NaN/g)||[]).length,
        undef: (txt.match(/undefined/g)||[]).length,
        nulls: (txt.match(/\bnull\b/g)||[]).length,
        predicted: (txt.match(/\(predicted\)/g)||[]).length,
        artifacts: (txt.match(/''|&ndash;|&deg;|&#176;/g)||[]).slice(0,3)
      };
    }
    // trends with degenerate property
    switchTab('trends');
    const sel = document.getElementById('trendProp');
    let degenerate = null;
    if (sel) {
      for (const k of Object.keys(PROPS)) {
        if (PROPS[k].min === PROPS[k].max) { degenerate = k; }
      }
    }
    return {out, degenerate, errs: []};
  }, tabs);
  console.log(JSON.stringify(res.out, null, 1));
  console.log('degenerate props:', res.degenerate);
  console.log('errors:', errs.length ? errs : 'none');
  await b.close();
})();
