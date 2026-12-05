const puppeteer = require('puppeteer');

(async () => {
  const b = await puppeteer.launch({headless:'new', args:['--no-sandbox']});
  const p = await b.newPage();
  const errors = [];
  p.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') errors.push(m.text()); });
  p.on('pageerror', e => errors.push('PAGEERROR: ' + e.message));
  await p.goto('file:///Users/mymac/tt/periodic-table.html', {waitUntil:'networkidle0'});

  console.log('=== console/page errors ===');
  console.log(errors.length ? errors.join('\n') : 'none');

  // basic state
  const info = await p.evaluate(() => ({
    cells: document.querySelectorAll('#pt .cell:not(.empty)').length,
    emptyCells: document.querySelectorAll('#pt .cell.empty').length,
    legend: document.querySelectorAll('.legend .legend-item').length,
    colorByOpts: document.querySelectorAll('#colorBy option').length,
    presets: document.querySelectorAll('#presets .chip').length,
    gridCols: getComputedStyle(document.getElementById('pt')).gridTemplateColumns,
    firstCell: document.querySelector('#pt .cell:not(.empty)').outerHTML.slice(0,300)
  }));
  console.log('=== table state ===');
  console.log(info);

  // every tab renders
  const tabs = ['trends','chem','eng','mats','phys','tools','data'];
  for (const t of tabs) {
    await p.evaluate(tab => document.querySelector('.tab[data-tab="'+tab+'"]').click(), t);
    await new Promise(r => setTimeout(r, 500));
    const r = await p.evaluate(() => {
      const view = document.querySelector('.view[style*="display: block"], .table-wrap') ;
      const active = [...document.querySelectorAll('.tab')].find(x=>x.classList.contains('active'))?.dataset.tab;
      const v = document.getElementById(active + '-view');
      const tables = [...document.querySelectorAll('table')];
      const badRows = [];
      tables.forEach(tb => {
        const th = tb.querySelectorAll('thead th').length;
        if (!th) return;
        let mx=0, mn=1e9;
        tb.querySelectorAll('tbody tr').forEach(tr=>{ mx=Math.max(mx,tr.children.length); mn=Math.min(mn,tr.children.length); });
        if (mx !== th || mn !== mx) badRows.push((tb.id||tb.className)+' th='+th+' min='+mn+' max='+mx);
      });
      const imgs = document.querySelectorAll('img').length;
      const brokenSvg = [...document.querySelectorAll('svg')].filter(s => !s.getAttribute('viewBox') && s.getAttribute('width') === null).length;
      return {active, viewHeight: v ? v.scrollHeight : 0, tables: tables.length, badRows: badRows, imgs};
    });
    console.log('tab '+t+':', JSON.stringify(r));
  }

  // search behaviour
  await p.evaluate(() => document.querySelector('.tab[data-tab="table"]').click());
  for (const q of ['iron', '26', 'mp>1500', 'rho<5', 'bandgap>1, ferromagnetic', 'garbagexyz', 'CAS 7732-18-5']) {
    await p.evaluate(q => { const s=document.getElementById('search'); s.value=q; s.dispatchEvent(new Event('input')); }, q);
    await new Promise(r=>setTimeout(r,250));
    const r = await p.evaluate(()=>({
      count: document.getElementById('count').textContent,
      matches: document.querySelectorAll('.cell.match').length,
      visible: document.querySelectorAll('#pt .cell:not(.empty)').length,
      emptyNote: !document.getElementById('emptyNote').hidden
    }));
    console.log('search "'+q+'":', JSON.stringify(r));
  }

  // filters
  for (const f of ['metal','noble','radioactive','liquid','synthetic','stable','bogus']) {
    await p.evaluate(f => { document.getElementById('filter').value = f; document.getElementById('filter').dispatchEvent(new Event('change')); }, f);
    await new Promise(r=>setTimeout(r,200));
    const r = await p.evaluate(()=>({count: document.getElementById('count').textContent, visible: document.querySelectorAll('#pt .cell:not(.empty)').length}));
    console.log('filter '+f+':', JSON.stringify(r));
  }

  // detail modal for a few elements
  await p.evaluate(() => { document.getElementById('filter').value=''; document.getElementById('filter').dispatchEvent(new Event('change')); });
  for (const z of [1, 26, 92, 118, 6]) {
    await p.evaluate(z => { const c=document.querySelector('#pt .cell:not(.empty)'); document.getElementById('search').value=''; document.getElementById('search').dispatchEvent(new Event('input')); showDetail(elByZ(z)); }, z);
    await new Promise(r=>setTimeout(r,300));
    const r = await p.evaluate(()=>({
      title: document.querySelector('#dc h2')?.textContent,
      sections: document.querySelectorAll('#dc .ds').length,
      rows: document.querySelectorAll('#dc .di').length,
      undef: document.querySelector('#db').innerHTML.match(/undefined|NaN|null/g)?.length || 0,
      height: document.getElementById('dc').scrollHeight
    }));
    console.log('dossier Z='+z+':', JSON.stringify(r));
  }
  await p.evaluate(()=>closeDetail());

  // compare flow
  await p.evaluate(()=>{ document.getElementById('compareBtn').click(); });
  await p.evaluate(()=>{ const c=document.querySelector('#pt .cell:not(.empty)'); c.dispatchEvent(new MouseEvent('click',{shiftKey:true})); });
  await new Promise(r=>setTimeout(r,300));
  const cmp = await p.evaluate(()=>({
    panelActive: document.getElementById('cp').classList.contains('active'),
    rows: document.querySelectorAll('#cc .ct tr').length,
    pos: getComputedStyle(document.getElementById('cp')).position,
    panelRect: document.getElementById('cp').getBoundingClientRect(),
    tableRect: document.getElementById('pt').getBoundingClientRect(),
    bodyClass: document.body.className
  }));
  console.log('compare:', JSON.stringify(cmp));

  // overlap check compare panel vs table at 1400 wide
  await p.setViewport({width:1400, height:900});
  await new Promise(r=>setTimeout(r,400));
  const overlap = await p.evaluate(()=>{
    const a=document.getElementById('cp').getBoundingClientRect(), b=document.getElementById('pt').getBoundingClientRect();
    return {overlap: !(a.right < b.left || a.left > b.right || a.bottom < b.top || a.top > b.bottom), cp:a, pt:b};
  });
  console.log('overlap at 1400:', JSON.stringify(overlap));

  // overflow: does the table fit without horizontal scroll at various widths?
  for (const w of [1600, 1200, 900, 700, 600, 420]) {
    await p.setViewport({width:w, height:900});
    await new Promise(r=>setTimeout(r,300));
    const r = await p.evaluate(()=>{
      const tw=document.querySelector('.table-wrap');
      return {scrollW: tw.scrollWidth, clientW: tw.clientWidth, overflow: tw.scrollWidth > tw.clientWidth + 2,
              cell: getComputedStyle(document.getElementById('pt')).gridTemplateColumns};
    });
    console.log('width '+w+':', JSON.stringify(r));
  }

  // keyboard nav
  await p.setViewport({width:1400, height:900});
  await p.evaluate(()=>{ document.querySelector('.tab[data-tab="table"]').click(); document.getElementById('search').value=''; document.getElementById('search').dispatchEvent(new Event('input')); });
  await p.evaluate(()=>{ document.querySelector('#pt .cell:not(.empty)').focus(); });
  await p.keyboard.press('ArrowRight');
  await p.keyboard.press('Enter');
  await new Promise(r=>setTimeout(r,300));
  console.log('keyboard nav:', await p.evaluate(()=>({open: document.getElementById('dp').classList.contains('active'), title: document.querySelector('#dc h2')?.textContent})));
  await p.keyboard.press('Escape');

  // localStorage saved filters
  const saved = await p.evaluate(()=>{ document.getElementById('saveName').value='test'; document.getElementById('saveFilter').click(); return document.querySelectorAll('#savedChips .chip').length; });
  console.log('saved filters chips:', saved);

  console.log('=== errors after interaction ===');
  console.log(errors.length ? errors.join('\n') : 'none');

  await p.screenshot({path:'.review_now_1400.png', fullPage:false});
  await b.close();
})();
