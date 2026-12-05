const puppeteer = require('/Users/mymac/node_modules/puppeteer');
(async () => {
  const b = await puppeteer.launch({headless: 'new', args: ['--no-sandbox']});
  const p = await b.newPage();
  const errs = [];
  p.on('pageerror', e => errs.push('pageerror: ' + e.message));
  p.on('console', m => { if (m.type() === 'error') errs.push('console: ' + m.text()); });
  await p.setViewport({width: 1400, height: 900});
  await p.goto('file:///Users/mymac/tt/periodic-table.html', {waitUntil: 'networkidle0'});

  await p.screenshot({path: '/tmp/shots/table.png'});

  await p.evaluate(() => { document.getElementById('search').value = 'strong'; state.search = 'strong'; renderTable(); });
  await p.screenshot({path: '/tmp/shots/search_strong.png'});

  await p.evaluate(() => { switchTab('trends'); renderTrends(); });
  await p.screenshot({path: '/tmp/shots/trends_grid.png'});
  await p.evaluate(() => { document.getElementById('trendMode').value = 'list'; renderTrends(); });
  await p.screenshot({path: '/tmp/shots/trends_list.png'});

  await p.evaluate(() => switchTab('data'));
  await p.screenshot({path: '/tmp/shots/data.png'});

  await p.evaluate(() => switchTab('tools'));
  await p.screenshot({path: '/tmp/shots/tools.png', fullPage: false});

  await p.evaluate(() => { switchTab('table'); showDetail(elByZ(26)); });
  await p.screenshot({path: '/tmp/shots/dossier.png'});

  await p.evaluate(() => { closeDetail(); state.compare = [26, 79, 8]; renderCompare(); renderTable(); });
  await p.screenshot({path: '/tmp/shots/compare.png'});

  console.log('errors:', errs.length ? errs.join('; ') : 'none');
  await b.close();
})();
