const puppeteer = require('/Users/mymac/node_modules/puppeteer');
const BASE = 'file:///Users/mymac/tt/periodic-table.html';

async function loadLink(browser, hash){
  const p = await browser.newPage();
  const errs = [];
  p.on('pageerror', e => errs.push(e.message));
  await p.goto(BASE + hash, {waitUntil: 'networkidle0'});
  const st = await p.evaluate(() => ({
    tab: state.tab, search: state.search, filter: state.filter, colorBy: state.colorBy,
    cellValue: state.cellValue, tempUnit: state.tempUnit, units: state.units,
    trendProp: state.trendProp, trendMode: state.trendMode, compare: state.compare,
    shown: document.querySelectorAll('.cell:not(.dim)').length,
    panel: document.getElementById('cp').classList.contains('active'),
    panelRows: document.querySelectorAll('#cc table tr').length,
    trendsIsList: !!document.querySelector('#trends-view table'),
    trendsIsGrid: !!document.querySelector('#trends-view .mini-cell')
  }));
  const finalHash = await p.evaluate(() => location.hash);
  await p.close();
  return {hash, st, finalHash, errs};
}

(async () => {
  const b = await puppeteer.launch({headless: 'new', args: ['--no-sandbox']});
  const links = [
    '', '#t=data', '#q=refractory&f=transition&c=tc&v=mp&T=C&U=US',
    '#t=trends&tr=rho&tm=list', '#cp=26-79-8', '#cp=26,79',
    '#f=noble', '#q=cas%3D7440-44-0', '#t=tools', '#t=bogus',
    '#{"q":"lanthanide","c":"cost"}', '#q=name=copper', '#q=bandgap>1&s=cost&order=desc'
  ];
  console.log('--- deep-link round trip (fresh page each time) ---');
  for(const l of links){
    const r = await loadLink(b, l), s = r.st;
    console.log(('link ' + (l || '(none)')).padEnd(45) + 'tab=' + s.tab.padEnd(6) +
      ' shown=' + String(s.shown).padStart(3) + ' mode=' + s.trendMode +
      ' compare=[' + s.compare.join(',') + '] panelRows=' + s.panelRows +
      ' list=' + s.trendsIsList + ' grid=' + s.trendsIsGrid +
      ' -> ' + (r.finalHash || '(clean url)') + (r.errs.length ? '  ERRORS: ' + r.errs.join('; ') : ''));
  }

  console.log('--- saved filters: save, reload, re-apply, delete ---');
  const p = await b.newPage();
  p.on('pageerror', e => console.log('pageerror:', e.message));
  await p.goto(BASE, {waitUntil: 'networkidle0'});
  await p.evaluate(() => {
    document.getElementById('search').value = 'halogen';
    document.getElementById('colorBy').value = 'tc';
    state.search = 'halogen'; state.colorBy = 'tc'; renderTable();
    document.getElementById('saveName').value = 'my halogens';
    document.getElementById('saveFilter').click();
  });
  console.log('  localStorage:', await p.evaluate(() => localStorage.getItem('ptSavedFilters')));
  console.log('  hash after save:', await p.evaluate(() => location.hash));
  await p.reload({waitUntil: 'networkidle0'});
  console.log('  chips after reload:', await p.evaluate(() => [...document.querySelectorAll('#savedChips .chip')].map(c => c.textContent.trim()).join(' | ')));
  const applied = await p.evaluate(() => {
    const chip = [...document.querySelectorAll('#savedChips .chip')].find(c => c.textContent.includes('my halogens'));
    if(!chip) return null;
    chip.click();
    return {search: state.search, colorBy: state.colorBy, shown: document.querySelectorAll('.cell:not(.dim)').length, hash: location.hash};
  });
  console.log('  clicking the saved chip ->', JSON.stringify(applied));
  const removed = await p.evaluate(() => {
    const chip = [...document.querySelectorAll('#savedChips .chip')].find(c => c.textContent.includes('my halogens'));
    const del = chip && (chip.querySelector('.chipdel') || chip);
    del.click();
    return {remaining: JSON.parse(localStorage.getItem('ptSavedFilters') || '[]').length};
  });
  console.log('  after delete, saved count:', removed.remaining);
  await p.close();
  await b.close();
})();
