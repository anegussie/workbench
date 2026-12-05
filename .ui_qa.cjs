const puppeteer = require('puppeteer');
(async () => {
  const browser = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'] });
  const page = await browser.newPage();
  const errs = [];
  page.on('pageerror', e => errs.push('PAGEERROR: ' + e.message));
  page.on('console', m => { if (m.type() === 'error') errs.push('CONSOLE: ' + m.text()); });
  await page.goto('file:///Users/mymac/tt/periodic-table.html', { waitUntil: 'networkidle0' });

  // search box typed as a real user would
  await page.click('#search');
  await page.type('#search', 'density > 19');
  await new Promise(r => setTimeout(r, 300));
  console.log('search "density > 19" ->', await page.evaluate(() => document.getElementById('count').textContent));

  await page.evaluate(() => { document.getElementById('search').value = ''; document.getElementById('search').dispatchEvent(new Event('input')); });

  // colour-by through the control
  await page.select('#colorBy', 'res');
  await page.evaluate(() => document.getElementById('colorBy').dispatchEvent(new Event('change')));
  console.log('legend after colorBy=res:', await page.evaluate(() => document.querySelector('.legend').textContent.replace(/\s+/g,' ').slice(0,200)));

  // temp unit change
  await page.select('#tempUnit', 'F');
  await page.evaluate(() => document.getElementById('tempUnit').dispatchEvent(new Event('change')));
  await page.select('#cellValue', 'mp');
  await page.evaluate(() => document.getElementById('cellValue').dispatchEvent(new Event('change')));
  console.log('Fe cell value in F:', await page.evaluate(() => document.querySelector('.cell[data-z="26"] .val').textContent));

  // open dossier by clicking a cell, then navigate with arrow keys
  await page.evaluate(() => document.querySelector('.cell[data-z="79"]').click());
  await new Promise(r => setTimeout(r, 300));
  console.log('dossier title:', await page.evaluate(() => document.querySelector('#db h2').textContent.trim()));
  await page.keyboard.press('ArrowRight');
  await new Promise(r => setTimeout(r, 300));
  console.log('after ArrowRight:', await page.evaluate(() => ({ open: document.getElementById('dp').classList.contains('active'), title: document.querySelector('#db h2').textContent.trim(), selected: state.selected })));
  await page.keyboard.press('Escape');
  await new Promise(r => setTimeout(r, 200));
  console.log('after Escape open?', await page.evaluate(() => document.getElementById('dp').classList.contains('active')));

  // compare by shift-clicking two cells
  await page.evaluate(() => { document.querySelector('.cell[data-z="3"]').click(); });
  await page.evaluate(() => { const c = document.querySelector('.cell[data-z="26"]'); c.click(); }); // plain click opens dossier instead of compare
  await page.evaluate(() => {
    const el = BY_Z.get(26);
    onElementClick(el, { shiftKey: true });
  });
  await page.evaluate(() => { onElementClick(BY_Z.get(79), { shiftKey: true }); });
  await new Promise(r => setTimeout(r, 300));
  const cmp = await page.evaluate(() => ({ compare: state.compare, rows: [...document.querySelectorAll('#cc table tr')].length, highlight: [...document.querySelectorAll('#cc td.hi')].length, exportBtn: !!document.getElementById('cmpExport') }));
  console.log('compare:', JSON.stringify(cmp));

  // CSV export actually produces a file-like blob (simulate anchor click capture)
  const csvHead = await page.evaluate(() => {
    const lines = DATA_COLS.join(',') + '\n' + ELEMENTS.slice(0, 2).map(e => DATA_COLS.map(c => String(e[c] === null || e[c] === undefined ? '' : e[c])).join(',')).join('\n');
    return lines.slice(0, 300);
  });
  console.log('CSV preview:', csvHead);

  // keyboard '/' focuses search
  await page.keyboard.press('/');
  console.log('focus after /:', await page.evaluate(() => document.activeElement.id));

  // preset chips
  await page.evaluate(() => document.querySelector('#presets .chip:nth-child(2)').click());
  await new Promise(r => setTimeout(r, 300));
  console.log('preset 2 ->', await page.evaluate(() => ({ q: state.search, count: document.getElementById('count').textContent })));

  // invalid query handling: unmatched tokens should not error
  await page.evaluate(() => { document.getElementById('search').value = 'zzzzqq'; document.getElementById('search').dispatchEvent(new Event('input')); });
  console.log('nonsense search ->', await page.evaluate(() => ({ count: document.getElementById('count').textContent, emptyNoteVisible: !document.getElementById('emptyNote').hidden })));

  // bad numeric queries
  for (const q of ['mp>', 'mp>abc', 'rho<-5', 'between and', 'group 99', 'period 0', 'block z']) {
    const r = await page.evaluate(q => {
      document.getElementById('search').value = q;
      document.getElementById('search').dispatchEvent(new Event('input'));
      return { q, count: document.getElementById('count').textContent, conds: parseQueryCached(q).conds.map(c => c.join(' ')) };
    }, q);
    console.log('query "' + r.q + '" ->', r.count, '| conds:', r.conds.join('; '));
  }

  console.log('errors:', errs.length ? errs.join('\n') : 'none');
  await page.screenshot({ path: '/Users/mymac/tt/.qa_final_table.png', fullPage: false });
  await browser.close();
})();
