const puppeteer = require('puppeteer');
(async () => {
  const browser = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'] });
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push('PAGEERROR: ' + e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push('CONSOLE: ' + m.text()); });
  await page.goto('file:///Users/mymac/tt/periodic-table.html', { waitUntil: 'networkidle0' });
  await new Promise(r => setTimeout(r, 400));

  // temperature unit consistency between cell, legend, dossier
  await page.evaluate(() => { document.getElementById('tempUnit').value = 'C'; document.getElementById('tempUnit').dispatchEvent(new Event('change')); });
  const tempConsistency = await page.evaluate(() => ({
    cellFe: document.querySelector('.cell[data-z="26"] .val').textContent,
    legend: document.getElementById('legend').textContent.includes('°C'),
    trendAxis: document.getElementById('trendX').textContent.slice(0, 15),
    dossier: (document.querySelector('#db') || {}).textContent ? document.getElementById('db').textContent.match(/Melting[^0-9]*[0-9.]+°C/) : null
  }));
  console.log('temp C:', JSON.stringify(tempConsistency));
  await page.evaluate(() => { document.getElementById('tempUnit').value = 'F'; document.getElementById('tempUnit').dispatchEvent(new Event('change')); });
  console.log('temp F cell:', await page.evaluate(() => document.querySelector('.cell[data-z="26"] .val').textContent));
  await page.evaluate(() => { document.getElementById('tempUnit').value = 'K'; document.getElementById('tempUnit').dispatchEvent(new Event('change')); });

  // US units toggle
  await page.evaluate(() => { document.getElementById('unitsSys').value = 'US'; document.getElementById('unitsSys').dispatchEvent(new Event('change')); });
  console.log('US mode:', await page.evaluate(() => ({ cell: document.querySelector('.cell[data-z="26"] .val').textContent, legend: document.getElementById('legend').textContent.slice(0, 60) })));
  await page.evaluate(() => { document.getElementById('unitsSys').value = 'SI'; document.getElementById('unitsSys').dispatchEvent(new Event('change')); });

  // saved filter round trip through the real buttons
  await page.evaluate(() => { document.getElementById('saveName').value = 'refractory test'; document.getElementById('search').value = 'mp>1800'; state.search='mp>1800'; renderTable(); document.getElementById('saveFilter').click(); });
  const chips = await page.evaluate(() => [...document.querySelectorAll('#savedChips .chip')].map(c => c.textContent.trim()));
  console.log('saved chips:', JSON.stringify(chips));
  await page.evaluate(() => { document.getElementById('search').value = ''; state.search = ''; renderTable();
    const chip = document.querySelector('#savedChips .chip'); if (chip) chip.click(); });
  console.log('after restoring chip:', await page.evaluate(() => ({ search: document.getElementById('search').value, hits: document.querySelectorAll('.cell:not(.dim)').length })));
  await page.evaluate(() => document.querySelectorAll('#savedChips .chipdel').forEach(b => b.click()));
  console.log('chips after delete:', await page.evaluate(() => document.querySelectorAll('#savedChips .chip').length));

  // keyboard navigation in grid
  await page.evaluate(() => document.querySelector('.cell[data-z="26"]').focus());
  await page.keyboard.press('ArrowRight');
  const moved = await page.evaluate(() => document.activeElement.dataset.z);
  await page.keyboard.press('Enter');
  const open = await page.evaluate(() => ({ dpOpen: document.getElementById('dp').classList.contains('show'), title: document.getElementById('db').querySelector('.dossier-title')?.textContent }));
  await page.keyboard.press('Escape');
  const closed = await page.evaluate(() => document.getElementById('dp').classList.contains('show'));
  console.log('keyboard nav:', JSON.stringify({ moved, open, closedAfterEsc: closed }));

  // prev/next buttons in dossier
  const nav = await page.evaluate(() => { showDetail(26); document.getElementById('nextEl').click(); return document.getElementById('db').querySelector('.dossier-title')?.textContent; });
  console.log('next element button ->', nav);

  // CSV export
  const exported = await page.evaluate(() => {
    let out = null; const orig = URL.createObjectURL;
    URL.createObjectURL = blob => { out = blob.size; return orig(blob); };
    document.getElementById('exportBtn').click();
    URL.createObjectURL = orig;
    return out;
  });
  console.log('CSV export blob size:', exported);

  console.log('errors:', errors.length ? JSON.stringify(errors) : 'none');
  await browser.close();
})();
