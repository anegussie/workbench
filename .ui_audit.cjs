const puppeteer = require('puppeteer');
(async () => {
  const b = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'] });
  const p = await b.newPage();
  const errs=[]; p.on('pageerror',e=>errs.push(e.message));
  await p.goto('file:///Users/mymac/tt/periodic-table.html', { waitUntil: 'domcontentloaded', timeout: 30000 });
  const audit = await p.evaluate(() => {
    const res = {};
    // stray html entities in rendered text
    const ents = [];
    for(const t of TABS){ try{switchTab(t);}catch(e){} const v=document.getElementById(t+'-view'); if(!v) continue;
      const m = v.textContent.match(/&[a-z]+;|&#\d+;/g); if(m) ents.push([t, m.slice(0,5)]); }
    res.strayEntities = ents;
    // tabs view ids exist
    res.missingViews = TABS.filter(t => !document.getElementById(t+'-view')).map(t=>t);
    // accessibility: cells have role/aria-label
    const cells = document.querySelectorAll('.cell');
    res.cellCount = cells.length;
    res.cellsWithoutAria = [...cells].filter(c => !c.getAttribute('aria-label')).length;
    res.cellsTabIndex = [...cells].filter(c => c.getAttribute('tabindex') !== null).length;
    // tooltip label sample
    const first = cells[0];
    res.sampleCell = first ? {z:first.dataset.z, aria:first.getAttribute('aria-label')} : null;
    // overflow check at several widths
    return res;
  });
  const widths=[360,480,640,760,1024,1280,1600];
  const overflow=[];
  for(const w of widths){
    await p.setViewport({width:w,height:900});
    const o = await p.evaluate(() => ({ scrollW: document.documentElement.scrollWidth, clientW: document.documentElement.clientWidth, bodyW: document.body.getBoundingClientRect().width }));
    overflow.push({w, ...o, over: o.scrollW > o.clientW + 2});
  }
  console.log(JSON.stringify({audit, overflow}, null, 1));
  console.log('ERRORS:', errs);
  await b.close();
})().catch(e=>console.error('FAIL', e.message));
