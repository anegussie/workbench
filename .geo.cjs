const puppeteer = require('puppeteer');

(async () => {
  const b = await puppeteer.launch({headless:'new', args:['--no-sandbox']});
  const p = await b.newPage();
  await p.setViewport({width:1440, height:900});
  await p.goto('file:///Users/mymac/tt/periodic-table.html', {waitUntil:'networkidle0'});

  const overflowCheck = () => {
    const out = [];
    const vw = window.innerWidth;
    document.querySelectorAll('.view, #cp, #dc, .qr-section, .calc, .rule, .legend-item, .mini-pt, .compare-grid, table, .chips, .fields').forEach(el => {
      const r = el.getBoundingClientRect();
      if (r.width === 0) return;
      // children overflowing their own box
      for (const c of el.children) {
        const cr = c.getBoundingClientRect();
        if (cr.right > r.right + 2 && !c.classList.contains('scroll-x') && !el.classList.contains('scroll-x')) {
          out.push([el.className || el.id, c.className || c.tagName, 'overflow right', Math.round(r.right), Math.round(cr.right), (c.textContent||'').slice(0,40)]);
        }
      }
      if (r.right > vw + 1) out.push([el.className || el.id, '', 'past viewport', Math.round(r.right), vw, '']);
    });
    return out;
  };

  for (const tab of ['table','trends','chem','eng','phys','tools','data']) {
    await p.click('.tab[data-tab="'+tab+'"]');
    const res = await p.evaluate(overflowCheck);
    console.log('=== '+tab+' : '+res.length+' issues');
    res.slice(0,15).forEach(r => console.log('   ', r.join(' | ')));
  }

  // compare panel geometry
  await p.click('.tab[data-tab="table"]');
  await p.evaluate(() => [3,26,79].forEach(z=>onElementClick(ELEMENTS.find(e=>e.z===z), true)));
  const geo = await p.evaluate(() => {
    const cp = document.getElementById('cp'), r = cp.getBoundingClientRect();
    const tbl = document.getElementById('pt'), tr = tbl.getBoundingClientRect();
    return {cp:{x:Math.round(r.x),right:Math.round(r.right),w:Math.round(r.width),bottom:Math.round(r.bottom)},
            table:{x:Math.round(tr.x), right:Math.round(tr.right), bottom:Math.round(tr.bottom)},
            rows: cp.querySelectorAll('.ct tr').length};
  });
  console.log('COMPARE GEO', geo);

  // detail modal
  await p.keyboard.press('Escape');
  await p.evaluate(() => { const c=[...document.querySelectorAll('.cell')].find(c=>c.querySelector('.sym').textContent==='W'); c.click(); });
  const dm = await p.evaluate(() => {
    const dc=document.getElementById('dc'), r=dc.getBoundingClientRect();
    const secs=[...dc.querySelectorAll('.section')].map(s=>({t:(s.querySelector('h3')||{}).textContent, w:Math.round(s.getBoundingClientRect().width)}));
    const bad=[...dc.querySelectorAll('.section')].filter(s=>{const rr=s.getBoundingClientRect(); return rr.right > r.right+1;}).length;
    return {w:Math.round(r.width), right:Math.round(r.right), vw:window.innerWidth, sectionsOver: bad, secs};
  });
  console.log('DETAIL GEO', JSON.stringify(dm));

  // narrow viewport
  await p.setViewport({width:640, height:900});
  await p.evaluate(()=>{ if(document.getElementById('dp').style.display==='block') closeDetail(); });
  await p.click('.tab[data-tab="table"]');
  const narrow = await p.evaluate(() => {
    const pt=document.getElementById('pt'), r=pt.getBoundingClientRect();
    const cell=document.querySelector('.cell');
    const cr=cell.getBoundingClientRect();
    const sym=cell.querySelector('.sym'), name=cell.querySelector('.name'), val=cell.querySelector('.val');
    const out = {pt:{w:Math.round(r.width), x:Math.round(r.x), right:Math.round(r.right)}, cell:{w:Math.round(cr.width), h:Math.round(cr.height)},
      symOverflow: sym.getBoundingClientRect().right > cr.right, nameVisible: name.offsetParent !== null,
      legendOverflow: [...document.querySelectorAll('.legend-item')].filter(l=>l.getBoundingClientRect().right > window.innerWidth).length};
    return out;
  });
  console.log('NARROW GEO', narrow);
  const narrowIssues = await p.evaluate(() => {
    const out=[]; const vw=window.innerWidth;
    document.querySelectorAll('.view, .legend-item, #pt').forEach(el=>{
      const r=el.getBoundingClientRect();
      if(r.right>vw+1) out.push([el.className||el.id, Math.round(r.right), vw]);
    });
    return out;
  });
  console.log('NARROW OVERFLOW', narrowIssues);
  await b.close();
})();
