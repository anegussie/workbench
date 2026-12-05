const puppeteer = require('puppeteer');
(async () => {
  const browser = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'] });
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push('PAGEERROR: ' + e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push('CONSOLE: ' + m.text()); });
  await page.goto('file:///Users/mymac/tt/periodic-table.html', { waitUntil: 'networkidle0' });
  await new Promise(r => setTimeout(r, 400));

  const presets = await page.evaluate(() => [...document.querySelectorAll('#presets .chip')].map(c => c.dataset.q));
  console.log('preset chips rendered:', presets.length);
  for (const q of presets) {
    const r = await page.evaluate(qq => { state.search = qq; renderTable(); return { n: document.querySelectorAll('.cell:not(.dim)').length, parsed: JSON.stringify(parseQuery(qq)) }; }, q);
    console.log(('  ' + q).padEnd(30) + ' -> ' + String(r.n).padStart(3) + '  ' + r.parsed.slice(0, 70));
  }

  // UI buttons present
  const ui = await page.evaluate(() => ({
    unitToggle: document.getElementById('unitToggle').textContent,
    tempToggle: document.getElementById('tempToggle').textContent,
    clearBtn: document.getElementById('clearBtn') ? 'present' : 'missing',
    sortSel: document.getElementById('sortSel') ? 'present' : 'missing',
    exportBtn: document.querySelector('[data-action="export"]') ? 'present' : 'missing',
    legendItems: document.querySelectorAll('.legend-item').length,
    groupHeaders: document.querySelectorAll('.group-header, .group-num').length,
    periodHeaders: document.querySelectorAll('.period-header, .period-num').length
  }));
  console.log('UI elements:', JSON.stringify(ui));

  // toggles work
  const toggles = await page.evaluate(() => {
    document.getElementById('unitToggle').click();
    const u = state.units;
    document.getElementById('unitToggle').click();
    document.getElementById('tempToggle').click();
    const t = state.tempUnit;
    document.getElementById('tempToggle').click();
    return { unitsAfter: u, tempAfter: t };
  });
  console.log('toggle behaviour:', JSON.stringify(toggles));

  // keyboard focus + navigation
  const kb = await page.evaluate(() => {
    const cells = [...document.querySelectorAll('.cell')];
    const first = cells.find(c => !c.classList.contains('dim'));
    first.focus();
    return { tabindex: first.getAttribute('tabindex'), role: first.getAttribute('role'), aria: first.getAttribute('aria-label') };
  });
  console.log('accessibility attrs:', JSON.stringify(kb));
  await page.keyboard.press('Tab');
  const afterTab = await page.evaluate(() => document.activeElement.className + ' z=' + (document.activeElement.dataset ? document.activeElement.dataset.z : ''));
  console.log('focus after Tab:', afterTab);

  console.log('errors:', errors.length ? JSON.stringify(errors) : 'none');
  await browser.close();
})();
