const puppeteer = require('puppeteer');

(async () => {
  const b = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox', '--disable-gpu'] });
  const p = await b.newPage();
  const errs = [];
  p.on('pageerror', e => errs.push('PAGEERROR: ' + e.message));
  p.on('console', m => { if (m.type() === 'error') errs.push('CONSOLE: ' + m.text()); });
  await p.goto('file:///Users/mymac/tt/periodic-table.html', { waitUntil: 'networkidle0' });

  await p.setViewport({ width: 1440, height: 1000 });
  await p.evaluate(() => switchTab('table'));
  await p.screenshot({ path: '.rvw_table_1440.png' });
  for (const t of ['trends', 'chem', 'eng', 'mats', 'phys', 'tools', 'data']) {
    await p.evaluate(t => switchTab(t), t);
    await p.screenshot({ path: '.rvw_' + t + '.png', fullPage: true });
  }
  await p.evaluate(() => switchTab('table'));
  await p.evaluate(() => showDetail(elByZ(26)));
  await p.screenshot({ path: '.rvw_dossier_Fe.png' });
  await p.evaluate(() => { closeDetail(); state.compare = [26, 79]; document.getElementById('cp').classList.add('active'); document.getElementById('compareBtn').classList.add('on'); positionCompare(); renderCompare(); });
  await p.screenshot({ path: '.rvw_compare.png' });
  // mobile
  await p.setViewport({ width: 420, height: 900 });
  await p.evaluate(() => { state.compare = []; document.getElementById('cp').classList.remove('active'); positionCompare(); switchTab('table'); });
  await p.screenshot({ path: '.rvw_table_420.png', fullPage: true });
  await p.setViewport({ width: 1440, height: 1000 });
  console.log('errors:', errs.length ? errs : 'none');
  await b.close();
})().catch(e => console.error('ERR', e.stack));
