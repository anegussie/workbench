const puppeteer = require('puppeteer');
(async () => {
  const browser = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'] });
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push('PAGEERROR: ' + e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push('CONSOLE: ' + m.text()); });
  await page.goto('file:///Users/mymac/tt/periodic-table.html', { waitUntil: 'networkidle0' });
  await new Promise(r => setTimeout(r, 500));

  // ---- exercise every interactive control ----
  const controls = await page.evaluate(() => {
    const out = {};
    out.tabs = [...document.querySelectorAll('.tab')].map(t => t.dataset.tab);
    out.presets = [...document.querySelectorAll('#presets button')].map(b => b.textContent.trim());
    out.cellOpts = [...document.querySelectorAll('#cellValue option')].map(o => o.value + ':' + o.textContent);
    out.colorOpts = [...document.querySelectorAll('#colorBy option')].map(o => o.value + ':' + o.textContent);
    out.buttons = [...document.querySelectorAll('button')].map(b => b.id || b.className).slice(0, 40);
    return out;
  });
  console.log('tabs:', controls.tabs.join(','));
  console.log('presets:', controls.presets.join(' | '));
  console.log('cell value options:', controls.cellOpts.length, '| color options:', controls.colorOpts.length);

  // cycle every cell-value and color-by option, check no NaN appears in grid
  const cycles = await page.evaluate(() => {
    const bad = [];
    for (const cv of document.querySelectorAll('#cellValue option')) {
      state.cellValue = cv.value; renderTable();
      const txt = document.getElementById('grid').textContent;
      if (/NaN|undefined|Infinity/.test(txt)) bad.push('cellValue ' + cv.value + ': ' + (txt.match(/NaN|undefined|Infinity/g) || []).slice(0,3).join(','));
    }
    for (const cb of document.querySelectorAll('#colorBy option')) {
      state.colorBy = cb.value; renderTable();
      const cols = [...document.querySelectorAll('.cell')].map(c => c.style.background);
      if (cols.some(c => /NaN|undefined/.test(c))) bad.push('colorBy ' + cb.value + ' invalid colors');
    }
    state.cellValue = 'rho'; state.colorBy = 'cat'; renderTable();
    return bad;
  });
  console.log('cycle problems:', cycles.length ? cycles.join(' | ') : 'none');

  // every preset chip
  const presetResults = [];
  for (const name of await page.evaluate(() => PRESETS.map(p => p.k))) {
    const r = await page.evaluate(k => { document.querySelectorAll('#presets button').forEach(b => { if (b.textContent.trim().toLowerCase().includes(k.split(' ')[0].toLowerCase())) b.click(); }); return { hit: document.querySelectorAll('.cell:not(.dim)').length }; }, name);
    presetResults.push(name + '=' + r.hit);
  }
  console.log('preset hits:', presetResults.join(', '));

  // each tool section renders numbers without NaN
  const toolsBad = await page.evaluate(() => {
    document.querySelector('.tab[data-tab="tools"]').click();
    const txt = document.getElementById('tools').textContent;
    return (txt.match(/.{0,30}(NaN|undefined|Infinity).{0,30}/g) || []).slice(0, 8);
  });
  console.log('tools bad values:', toolsBad.length ? JSON.stringify(toolsBad) : 'none');

  // keyboard navigation on the grid
  const kb = await page.evaluate(() => {
    const first = document.querySelector('.cell');
    first.focus();
    return { focusable: document.activeElement === first, aria: first.getAttribute('aria-label'), tabindex: first.getAttribute('tabindex') };
  });
  console.log('keyboard/accessibility:', JSON.stringify(kb));

  // tooltips
  const tip = await page.evaluate(() => {
    const c = document.querySelector('.cell[data-z="26"]');
    c.dispatchEvent(new MouseEvent('mouseover'));
    return { visible: tt.classList.contains('show'), text: tt.textContent.slice(0, 80), role: tt.getAttribute('aria-live') };
  });
  console.log('tooltip:', JSON.stringify(tip));

  console.log('errors during interaction:', errors.length ? JSON.stringify(errors) : 'none');
  await browser.close();
})();
