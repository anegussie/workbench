const puppeteer = require('puppeteer');

(async () => {
  const browser = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'] });
  const page = await browser.newPage();
  const errs = [];
  page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') errs.push('[console] ' + m.text()); });
  page.on('pageerror', e => errs.push('[pageerror] ' + e.message));
  await page.setViewport({ width: 1400, height: 1000 });
  await page.goto('file://' + __dirname + '/periodic-table.html', { waitUntil: 'networkidle2' });

  const visibleText = () => page.evaluate(() => {
    const b = document.body.cloneNode(true);
    b.querySelectorAll('script,style').forEach(n => n.remove());
    return b.textContent.replace(/\s+/g, ' ');
  });

  const scan = async (label) => {
    const t = await visibleText();
    const bad = [...t.matchAll(/.{0,50}(NaN|undefined|\[object Object\]|Infinity|null).{0,50}/g)].map(m => m[0].trim());
    console.log(`--- ${label}: ${bad.length} suspicious`);
    bad.slice(0, 12).forEach(x => console.log('    ' + x));
  };

  // structure
  const struct = await page.evaluate(() => {
    const cells = document.querySelectorAll('#pt .cell');
    const empties = document.querySelectorAll('#pt .cell.empty').length;
    return {
      cells: cells.length, empties,
      gridCols: getComputedStyle(document.getElementById('pt')).gridTemplateColumns.split(' ').length,
      gridRows: getComputedStyle(document.getElementById('pt')).gridTemplateRows.split(' ').length,
      legend: document.querySelectorAll('.legend-item').length,
      colorByOpts: document.getElementById('colorBy').options.length,
      count: document.getElementById('count').textContent,
      tabs: [...document.querySelectorAll('.tab')].map(t => t.dataset.tab),
    };
  });
  console.log('STRUCT', JSON.stringify(struct));

  for (const t of struct.tabs) {
    await page.evaluate(t => document.querySelector(`[data-tab="${t}"]`).click(), t);
    await scan('tab ' + t);
  }

  // back to table
  await page.evaluate(() => document.querySelector('[data-tab="table"]').click());

  // search queries
  const queries = ['iron', '26', 'mp>1500', 'rho<5', 'ferromagnetic', 'bandgap>1', 'steel', 'CAS 7440', 'refractory', 'zzzz', 'H'];
  for (const q of queries) {
    await page.evaluate(q => { const s = document.getElementById('search'); s.value = q; s.dispatchEvent(new Event('input')); }, q);
    const r = await page.evaluate(() => ({
      count: document.getElementById('count').textContent,
      matches: document.querySelectorAll('.cell.match').length,
      dim: document.querySelectorAll('.cell.dim').length,
      hidden: document.getElementById('emptyNote').hidden
    }));
    console.log(`SEARCH "${q}" -> ${JSON.stringify(r)}`);
  }

  // filters
  for (const f of ['metal', 'noble', 'gas', 'stable', 'radioactive', 'synthetic']) {
    await page.evaluate(f => { document.getElementById('filter').value = f; document.getElementById('filter').dispatchEvent(new Event('change')); }, f);
    const r = await page.evaluate(() => ({ count: document.getElementById('count').textContent, dim: document.querySelectorAll('.cell.dim').length }));
    console.log(`FILTER ${f} -> ${JSON.stringify(r)}`);
  }

  // cell value + units
  await page.evaluate(() => { document.getElementById('filter').value = ''; document.getElementById('filter').dispatchEvent(new Event('change')); });
  for (const v of ['en', 'mp', 'rho', 'ppm', 'risk']) {
    await page.evaluate(v => { document.getElementById('cellValue').value = v; document.getElementById('cellValue').dispatchEvent(new Event('change')); }, v);
    const s = await page.evaluate(() => [...document.querySelectorAll('.cell .val')].slice(0, 4).map(e => e.textContent));
    console.log('CELLVAL ' + v + ' -> ' + JSON.stringify(s));
  }
  for (const u of ['C', 'F']) {
    await page.evaluate(u => { document.getElementById('tempUnit').value = u; document.getElementById('tempUnit').dispatchEvent(new Event('change')); }, u);
    await page.evaluate(() => { document.getElementById('cellValue').value = 'mp'; document.getElementById('cellValue').dispatchEvent(new Event('change')); });
    const s = await page.evaluate(() => [...document.querySelectorAll('.cell .val')].slice(0, 5).map(e => e.textContent));
    console.log('TEMP ' + u + ' -> ' + JSON.stringify(s));
  }
  await page.evaluate(() => { document.getElementById('unitsSys').value = 'US'; document.getElementById('unitsSys').dispatchEvent(new Event('change')); });
  const us = await page.evaluate(() => [...document.querySelectorAll('.cell .val')].slice(0, 5).map(e => e.textContent));
  console.log('US units -> ' + JSON.stringify(us));

  // color by
  const colorByOpts = await page.evaluate(() => [...document.getElementById('colorBy').options].map(o => o.value));
  for (const c of colorByOpts) {
    await page.evaluate(c => { document.getElementById('colorBy').value = c; document.getElementById('colorBy').dispatchEvent(new Event('change')); }, c);
    const r = await page.evaluate(() => ({ legend: document.querySelectorAll('.legend-item').length, first: document.querySelector('.cell').style.background || document.querySelector('.cell').style.backgroundColor }));
    console.log('COLORBY ' + c + ' -> ' + JSON.stringify(r));
  }

  // detail modal
  await page.evaluate(() => document.querySelector('.cell[data-z="26"]').click());
  const detail = await page.evaluate(() => {
    const dc = document.getElementById('dc');
    return { active: document.getElementById('dp').classList.contains('active'), text: document.getElementById('db').textContent.slice(0, 600), sections: document.querySelectorAll('#db .ds').length, svg: document.querySelectorAll('#db svg').length };
  });
  console.log('DETAIL Fe -> ' + JSON.stringify(detail));
  await scan('detail Fe');

  // compare
  for (const z of [3, 11, 19, 26]) {
    await page.evaluate(z => {
      const c = document.querySelector(`.cell[data-z="${z}"]`);
      c.dispatchEvent(new MouseEvent('click', { shiftKey: true }));
    }, z);
  }
  const cmp = await page.evaluate(() => ({ active: document.getElementById('cp').classList.contains('active'), rows: document.querySelectorAll('#cp .ct tr').length, cols: document.querySelectorAll('#cp .ct th').length, bodyOverflow: getComputedStyle(document.body).paddingRight }));
  console.log('COMPARE -> ' + JSON.stringify(cmp));
  await scan('compare panel');

  // keyboard
  await page.evaluate(() => { const s = document.getElementById('search'); s.value = ''; s.dispatchEvent(new Event('input')); });
  await page.keyboard.press('Slash');
  const searchFocused = await page.evaluate(() => document.activeElement && document.activeElement.id);
  console.log('key / focuses: ' + searchFocused);
  await page.keyboard.press('Escape');
  await page.evaluate(() => document.querySelector('.cell[data-z="1"]').focus());
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Enter');
  const opened = await page.evaluate(() => ({ z: document.querySelector('#dc h2') ? document.querySelector('#dc h2').textContent : null, active: document.getElementById('dp').classList.contains('active') }));
  console.log('KEY nav -> ' + JSON.stringify(opened));
  await page.keyboard.press('Escape');
  const closed = await page.evaluate(() => document.getElementById('dp').classList.contains('active'));
  console.log('Esc closes detail: ' + !closed);

  // tools tab: run each calculator
  await page.evaluate(() => document.querySelector('[data-tab="tools"]').click());
  const toolResults = await page.evaluate(() => [...document.querySelectorAll('.calc')].map(c => ({ h: c.querySelector('h4') ? c.querySelector('h4').textContent : '', out: (c.querySelector('.out') ? c.querySelector('.out').textContent : '').slice(0, 120) })));
  console.log('TOOLS: ' + JSON.stringify(toolResults, null, 1));
  await scan('tools');

  // export CSV
  const csv = await page.evaluate(() => {
    const b = document.getElementById('exportBtn');
    let out = '';
    try { b.click(); } catch (e) { out = 'err ' + e.message; }
    return out;
  });
  console.log('EXPORT clicked: ' + csv);

  // share link
  await page.evaluate(() => document.getElementById('shareBtn').click());
  console.log('HASH: ' + await page.evaluate(() => location.hash));
  console.log('saved chips: ' + await page.evaluate(() => document.querySelectorAll('#savedChips .chip').length + ' / presets ' + document.querySelectorAll('#presets .chip').length));

  // responsive screenshots
  for (const w of [420, 720, 960, 1270, 1400]) {
    await page.setViewport({ width: w, height: 900 });
    await page.evaluate(() => { document.querySelector('[data-tab="table"]').click(); for (const z of [1, 3, 26]) document.querySelector(`.cell[data-z="${z}"]`).dispatchEvent(new MouseEvent('click', { shiftKey: true })); });
    await page.screenshot({ path: `.rev2_${w}.png`, fullPage: false });
  }
  console.log('ERRORS: ' + JSON.stringify(errs.slice(0, 20)));
  await browser.close();
})();
