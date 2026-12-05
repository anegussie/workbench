const puppeteer = require('puppeteer');
(async () => {
  const b = await puppeteer.launch({ headless:'new', args:['--no-sandbox']});
  const p = await b.newPage();
  const errs=[]; p.on('pageerror',e=>errs.push(e.message));
  await p.goto('file:///Users/mymac/tt/periodic-table.html',{waitUntil:'domcontentloaded',timeout:30000});
  const r = await p.evaluate(() => {
    const miss = {};
    const keys = ['risk','safety','supply','recycle','gold','phase','cat','blk','grp','per','m','ov','uses'];
    for(const k of keys){ const l = ELEMENTS.filter(e => e[k]===null || e[k]===undefined || e[k]==='').map(e=>e.s); if(l.length) miss[k]=l; }
    // render every dossier and count elements whose body text has long runs of dashes
    const dashRuns = [];
    for(const el of ELEMENTS){ showDetail(el); const t=document.getElementById('db').textContent; const m=t.match(/(?:^|\s)-{2,}(?:\s|$)/); if(m) dashRuns.push(el.s); }
    closeDetail();
    return {miss, dashRuns};
  });
  console.log(JSON.stringify(r,null,1).slice(0,1200));
  // data tab sort behaviour
  const sort = await p.evaluate(() => { switchTab('data'); state.search='halogen'; renderData(); const firstBefore = [...document.querySelectorAll('#dataBody tr td:first-child')].map(t=>t.textContent.trim()).join(','); document.querySelector('#dataTable th[data-col="z"]')?.click(); document.querySelectorAll('#dataTable th')[3]?.click(); const after = [...document.querySelectorAll('#dataBody tr td:first-child')].map(t=>t.textContent.trim()).join(','); return {before:firstBefore, after, rows: document.querySelectorAll('#dataBody tr').length}; });
  console.log('DATA SORT:', JSON.stringify(sort).slice(0,400));
  console.log('ERRORS:', errs);
  await b.close();
})().catch(e=>console.error('FAIL', e.message));
