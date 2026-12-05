const puppeteer = require('puppeteer');
(async () => {
  const browser = await puppeteer.launch({headless: 'new', args: ['--no-sandbox']});
  const page = await browser.newPage();
  page.on('pageerror', e => console.log('PAGEERROR:', e.message));
  page.on('console', m => { if (m.type() === 'error') console.log('CONSOLE ERROR:', m.text()); });
  await page.goto('file:///Users/mymac/tt/periodic-table.html', {waitUntil: 'networkidle0'});

  // find undefined/NaN in every view and every dossier
  const res = await page.evaluate(() => {
    const bad = [];
    const scan = (label, node) => {
      const t = node.textContent;
      const m = t.match(/(.{0,60}(undefined|NaN).{0,60})/g);
      if (m) m.forEach(x => bad.push(label + ': ' + x.replace(/\s+/g, ' ')));
    };
    for (const tab of ['trends','chem','eng','phys','tools','data']) { switchTab(tab); scan(tab, document.getElementById(tab + '-view')); }
    state.tab = 'table'; switchTab('table');
    for (const el of ELEMENTS) {
      try { showDetail(el); } catch (e) { bad.push('dossier ' + el.s + ' THREW: ' + e.message); continue; }
      scan('dossier ' + el.s, document.getElementById('db'));
    }
    // every colour/cell combination
    for (const k of numProps()) {
      try { state.colorBy = k; state.cellValue = k; renderTable(); }
      catch (e) { bad.push('render ' + k + ' THREW: ' + e.message); }
    }
    state.colorBy = 'category'; state.cellValue = 'en'; renderTable();
    return bad;
  });
  console.log('ISSUES (' + res.length + ')');
  res.forEach(x => console.log('  ' + x));
  await browser.close();
})();
