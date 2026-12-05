const puppeteer = require('puppeteer');
(async () => {
  const b = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'] });
  const p = await b.newPage();
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto('file:///Users/mymac/tt/periodic-table.html', { waitUntil: 'domcontentloaded', timeout: 30000 });
  const out = await p.evaluate(() => {
    switchTab('tools');
    const res = {};
    const grab = id => (document.getElementById(id) || {}).textContent || '';
    // radioactivity tool for several elements
    for (const s of ['H', 'U', 'Tc', 'Og', 'C', 'Bi']) {
      tools.radEl = s; if (typeof radReport === 'function') { radReport(); res['rad_' + s] = grab('radOut').slice(0, 220); }
    }
    // phase state tool
    for (const [s, T] of [['Hg', 300], ['W', 3000], ['He', 1], ['Og', 298]]) {
      tools.phEl = s; tools.phT = T; if (typeof phaseReport === 'function') { phaseReport(); res['phase_' + s] = grab('phOut').slice(0, 200); }
    }
    // heat report
    tools.heatEl = 'Al'; tools.heatT1 = 300; tools.heatT2 = 700; if (typeof heatReport === 'function') { heatReport(); res.heat = grab('heatOut').slice(0, 240); }
    // solution prep edge: negative volume
    tools.solM = -1; tools.solV = 0; if (typeof solutionReport === 'function') { solutionReport(); res.solBad = grab('solOut').slice(0, 160); }
    return res;
  });
  console.log(JSON.stringify(out, null, 1));
  console.log('errors:', errs);
  await b.close();
})().catch(e => console.error(e.message));
