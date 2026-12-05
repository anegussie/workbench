const puppeteer = require('puppeteer');
(async () => {
  const b = await puppeteer.launch({ headless:'new', args:['--no-sandbox']});
  const p = await b.newPage();
  const errs=[]; p.on('pageerror',e=>errs.push(e.message));
  await p.goto('file:///Users/mymac/tt/periodic-table.html',{waitUntil:'domcontentloaded',timeout:30000});
  const r = await p.evaluate(() => {
    switchTab('data');
    document.getElementById('search').value='halogen'; state.search='halogen'; renderTable(); renderData();
    const grab = () => [...document.querySelectorAll('#dataTable tbody tr')].map(t => [...t.children].map(c => c.textContent.trim()).join('|'));
    const before = grab();
    const ths = [...document.querySelectorAll('#dataTable th')].map(t=>t.textContent.trim());
    const bpTh = document.querySelector('#dataTable th[data-col="bp"]');
    bpTh.click(); const asc = grab();
    bpTh.click(); const desc = grab();
    return {rows: before.length, cols: ths.length, sampleCols: ths.slice(0,8), before: before.map(r=>r.split('|')[0]+':'+r.split('|').slice(1,4).join(',')), bpAfterClick: asc.map(r=>r.split('|').filter((_,i)=>false)), bpCol: asc.map(r => { const cells=[...document.querySelectorAll('#dataTable tbody tr')]; return null; })};
  });
  // simpler: read the bp column index from header order
  const bpIdx = await p.evaluate(() => [...document.querySelectorAll('#dataTable th')].map(t=>t.dataset.col).indexOf('bp'));
  const sortCheck = await p.evaluate(idx => {
    const th = document.querySelectorAll('#dataTable th')[idx];
    th.click();
    const a = [...document.querySelectorAll('#dataTable tbody tr')].map(t => t.children[idx].textContent.trim());
    th.click();
    const d = [...document.querySelectorAll('#dataTable tbody tr')].map(t => t.children[idx].textContent.trim());
    return {asc:a, desc:d, ariaSort: th.getAttribute('aria-sort'), classes: th.className};
  }, bpIdx);
  console.log(JSON.stringify({rows:r.rows, cols:r.cols, sortCheck}, null, 1));
  console.log('ERRORS:', errs);
  await b.close();
})().catch(e=>console.error('FAIL', e.message));
