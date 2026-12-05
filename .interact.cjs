const puppeteer = require('puppeteer');
(async () => {
  const browser = await puppeteer.launch({ headless: 'new' });
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push('PAGEERROR: ' + e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push('CONSOLE: ' + m.text()); });
  await page.setViewport({ width: 1400, height: 900 });
  await page.goto('file:///Users/mymac/tt/periodic-table.html', { waitUntil: 'networkidle2' });

  // real clicks
  const feCell = await page.evaluate(() => document.querySelector('.cell .sym').textContent); // H
  await page.evaluate(() => { const c = [...document.querySelectorAll('#pt .cell')].find(c => c.querySelector('.sym').textContent === 'Fe'); c.click(); });
  let modalOpen = await page.evaluate(() => document.getElementById('dp').classList.contains('active'));
  console.log('modal opens on click:', modalOpen);
  await page.keyboard.press('ArrowRight');
  const head = await page.evaluate(() => document.querySelector('#dc h2').textContent);
  console.log('after ArrowRight:', head);
  await page.keyboard.press('Escape');
  modalOpen = await page.evaluate(() => document.getElementById('dp').classList.contains('active'));
  console.log('modal closed by Esc:', !modalOpen);

  // shift click compare at various widths
  for (const w of [1400, 1300, 1200, 900]) {
    await page.setViewport({ width: w, height: 900 });
    await page.evaluate(() => { document.getElementById('resetBtn').click(); });
    await page.evaluate(() => {
      const cells = [...document.querySelectorAll('#pt .cell')];
      const fe = cells.find(c => c.querySelector('.sym').textContent === 'Fe');
      const cu = cells.find(c => c.querySelector('.sym').textContent === 'Cu');
      fe.click(); // no shift
    });
    await page.evaluate(() => {
      const cells = [...document.querySelectorAll('#pt .cell')];
      const fe = cells.find(c => c.querySelector('.sym').textContent === 'Fe');
      const cu = cells.find(c => c.querySelector('.sym').textContent === 'Cu');
      // simulate shift click
      fe.dispatchEvent(new MouseEvent('click', { shiftKey: true }));
      cu.dispatchEvent(new MouseEvent('click', { shiftKey: true }));
    });
    const overlap = await page.evaluate(() => {
      const cp = document.getElementById('cp');
      const pt = document.getElementById('pt');
      if (!cp.classList.contains('active')) return 'panel not active';
      const a = cp.getBoundingClientRect(), b = pt.getBoundingClientRect();
      const overlap = !(a.left >= b.right || b.left >= a.right);
      return { w: window.innerWidth, overlap, cp: {l: a.left, r: a.right}, pt: {l: b.left, r: b.right} };
    });
    console.log('width', w, JSON.stringify(overlap));
  }

  // tooltip position sanity
  await page.setViewport({ width: 1400, height: 900 });
  const tt = await page.evaluate(() => {
    const cells = [...document.querySelectorAll('#pt .cell')];
    const last = cells[cells.length - 1];
    const rect = last.getBoundingClientRect();
    showTT(ELEMENTS[117], { clientX: rect.right, clientY: rect.top });
    const t = document.getElementById('tt').getBoundingClientRect();
    return { left: t.left, right: t.right, innerW: window.innerWidth };
  });
  console.log('tooltip:', JSON.stringify(tt));

  // preset chips + search through UI
  await page.evaluate(() => { document.querySelectorAll('.chip')[0].click(); });
  console.log('preset count:', await page.evaluate(() => document.getElementById('count').textContent));
  await page.evaluate(() => { document.getElementById('search').value = 'steel'; renderTable(); });
  console.log('steel:', await page.evaluate(() => document.getElementById('count').textContent));

  console.log('errors:', errors);
  await browser.close();
})();
