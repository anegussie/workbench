const puppeteer = require('puppeteer');
(async () => {
  const b = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'] });
  const p = await b.newPage();
  await p.setViewport({ width: 1400, height: 1000 });
  await p.goto('file:///Users/mymac/tt/periodic-table.html', { waitUntil: 'networkidle0' });
  const shots = [];
  // main table with search + compare + tooltip
  await p.evaluate(() => { state.search='transition metal'; renderTable(); });
  await p.evaluate(() => { const c=document.querySelector('.cell[data-z="26"]'); showTT(BY_Z.get(26), c.getBoundingClientRect().left+20, c.getBoundingClientRect().top+20); });
  await new Promise(r=>setTimeout(r,300));
  await p.screenshot({ path: '.shot_table_tt.png' });
  await p.evaluate(() => { hideTT(); state.compare=[26,79,8]; document.getElementById('cp').classList.add('active'); document.getElementById('compareBtn').classList.add('on'); positionCompare(); renderCompare(); });
  await new Promise(r=>setTimeout(r,400));
  await p.screenshot({ path: '.shot_compare.png' });
  for (const tab of ['trends','chem','eng','mats','phys']) {
    await p.evaluate(t => switchTab(t), tab);
    await new Promise(r=>setTimeout(r,400));
    await p.screenshot({ path: '.shot_'+tab+'.png' });
  }
  await p.evaluate(() => switchTab('tools'));
  await new Promise(r=>setTimeout(r,400));
  await p.screenshot({ path: '.shot_tools.png', fullPage: true });
  await p.evaluate(() => { switchTab('table'); showDetail(BY_Z.get(79)); });
  await new Promise(r=>setTimeout(r,400));
  await p.screenshot({ path: '.shot_dossier.png' });
  console.log('done');
  await b.close();
})();
