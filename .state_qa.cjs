const puppeteer = require('puppeteer');
(async () => {
  const browser = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'] });
  const page = await browser.newPage();
  page.on('pageerror', e => console.log('PAGEERROR', e.message));

  // A: deep link from scratch
  await page.goto('file:///Users/mymac/tt/periodic-table.html#q=refractory%20mp%3E2000&c=rho&v=mp&T=C&cp=Fe-Au', { waitUntil: 'networkidle0' });
  await new Promise(r => setTimeout(r, 700));
  console.log('from hash:', JSON.stringify(await page.evaluate(() => ({
    search: state.search, colorBy: state.colorBy, cellValue: state.cellValue, tempUnit: state.tempUnit,
    compare: state.compare, shown: document.querySelectorAll('.cell:not(.dim)').length,
    cpActive: document.getElementById('cp').classList.contains('active'),
    compareRows: document.querySelectorAll('#cp tr').length,
    hash: location.hash
  }))));

  // B: change everything through the UI and confirm the hash updates
  await page.evaluate(() => {
    document.getElementById('tempUnit').value = 'F';
    document.getElementById('tempUnit').dispatchEvent(new Event('change'));
    document.getElementById('cellValue').value = 'density';
    document.getElementById('cellValue').dispatchEvent(new Event('change'));
    switchTab('phys');
  });
  await new Promise(r => setTimeout(r, 500));
  console.log('hash after UI change:', await page.evaluate(() => location.hash));

  // C: saved filter round trip through localStorage
  await page.evaluate(() => {
    const s = document.getElementById('search');
    s.value = 'lanthanide mp > 1000';
    s.dispatchEvent(new Event('input'));
    const btn = document.getElementById('saveFilterBtn') || document.querySelector('[id*="ave"]');
    if (btn) btn.click();
  });
  await new Promise(r => setTimeout(r, 500));
  const saved = await page.evaluate(() => ({ stored: localStorage.getItem('pt.saved') || localStorage.getItem('savedFilters') || Object.keys(localStorage).map(k => k + '=' + String(localStorage.getItem(k)).slice(0, 80)), chips: [...document.querySelectorAll('.chipdel')].map(c => c.parentElement.textContent.trim()) }));
  console.log('saved filters:', JSON.stringify(saved));

  // reload and see whether saved filters survive
  const page2 = await browser.newPage();
  await page2.goto('file:///Users/mymac/tt/periodic-table.html', { waitUntil: 'networkidle0' });
  await new Promise(r => setTimeout(r, 700));
  console.log('after reload, chips:', await page2.evaluate(() => [...document.querySelectorAll('.chipdel')].map(c => c.parentElement.textContent.trim())));

  // D: tooltip content sanity (hover a cell)
  await page2.evaluate(() => switchTab('table'));
  const tt = await page2.evaluate(() => {
    const cell = document.querySelector('.cell[data-z="79"]');
    showTT(cell, 200, 200);
    return document.getElementById('tt').textContent.replace(/\s+/g, ' ').slice(0, 300);
  });
  console.log('tooltip:', tt);

  // E: keyboard navigation
  await page2.evaluate(() => document.querySelector('.cell[data-z="26"]').focus());
  await page2.keyboard.press('ArrowRight');
  await page2.keyboard.press('Enter');
  await new Promise(r => setTimeout(r, 400));
  console.log('after arrow+enter:', await page2.evaluate(() => ({ selected: state.selected, dossierOpen: document.getElementById('dp').classList.contains('open') || getComputedStyle(document.getElementById('dp')).display !== 'none', title: document.getElementById('db').querySelector('h2') && document.getElementById('db').querySelector('h2').textContent.trim() })));

  await browser.close();
})();
