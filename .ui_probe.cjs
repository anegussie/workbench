const puppeteer = require('puppeteer');
(async () => {
  const browser = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'] });
  const page = await browser.newPage();
  const errs = [];
  page.on('pageerror', e => errs.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error') errs.push('console: ' + m.text()); });
  await page.setViewport({ width: 1440, height: 900 });
  await page.goto('file:///Users/mymac/tt/periodic-table.html', { waitUntil: 'networkidle0' });
  await new Promise(r => setTimeout(r, 500));

  // search through the real input
  await page.evaluate(() => {
    const s = document.getElementById('search');
    s.value = 'refractory mp>2000';
    s.dispatchEvent(new Event('input'));
  });
  await new Promise(r => setTimeout(r, 600));
  console.log('count:', await page.evaluate(() => document.getElementById('count').textContent));
  console.log('dimmed:', await page.evaluate(() => document.querySelectorAll('.cell.dim').length));

  // colour-by + cell value + temperature unit via controls
  await page.evaluate(() => {
    for (const [id, v] of [['colorBy','rho'], ['cellValue','mp'], ['tempUnit','C']]) {
      const n = document.getElementById(id); n.value = v; n.dispatchEvent(new Event('change'));
    }
  });
  await new Promise(r => setTimeout(r, 300));
  console.log('legend:', await page.evaluate(() => document.querySelector('.legend').textContent.slice(0, 180)));

  // open dossier by clicking a cell
  await page.evaluate(() => document.querySelector('.cell[data-z="26"]').click());
  await new Promise(r => setTimeout(r, 600));
  const d = await page.evaluate(() => {
    const dp = document.getElementById('dp'), db = document.getElementById('db');
    const bad = [...db.querySelectorAll('td,li,b,strong,span')].filter(n => /\b(NaN|undefined|null)\b/.test(n.textContent)).map(n => n.outerHTML.slice(0, 160));
    return { open: dp.classList.contains('open') || dp.style.display !== '', bad: bad.slice(0, 12), nav: !!document.querySelector('.dnav'), h1: db.querySelector('h1,h2,.dtype') && (db.querySelector('h1,h2,.dtype').textContent.trim()) };
  });
  console.log('dossier:', JSON.stringify(d));
  await page.screenshot({ path: '.ui_dossier.png' });

  // close with Escape, then compare two elements via shift-click
  await page.keyboard.press('Escape');
  await new Promise(r => setTimeout(r, 300));
  await page.evaluate(() => {
    document.querySelector('.cell[data-z="26"]').click();
    document.querySelector('.cell[data-z="79"]').click();  // second click while first dossier open
  });
  await page.evaluate(() => { const b = document.querySelector('.cmpBtn'); if (b) b.click(); });
  await new Promise(r => setTimeout(r, 400));
  await page.evaluate(() => state.compare.length < 2 ? toggleCompare() : null);
  await new Promise(r => setTimeout(r, 400));
  console.log('compare:', await page.evaluate(() => {
    const cp = document.getElementById('cp');
    return { len: state.compare.length, active: cp.classList.contains('active'), rect: cp.getBoundingClientRect().left };
  }));

  // tab loop with error capture + screenshots
  for (const t of ['trends', 'chemistry', 'engineering', 'materials', 'physics', 'tools', 'data', 'table']) {
    await page.evaluate(t => switchTab(t), t);
    await new Promise(r => setTimeout(r, 500));
    if (t !== 'table') await page.screenshot({ path: '.ui_' + t + '.png' });
  }

  console.log('errors:', errs.join('\n  ') || 'none');
  await browser.close();
})();
