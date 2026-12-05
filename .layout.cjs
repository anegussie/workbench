const puppeteer = require('puppeteer');
const OVERLAP = (a,b) => a.left < b.right - 1 && a.right > b.left + 1 && a.top < b.bottom - 1 && a.bottom > b.top + 1;

(async () => {
  const b = await puppeteer.launch({headless:'new', args:['--no-sandbox']});
  for(const w of [1920, 1440, 1280, 1150, 1024, 900, 720, 480]){
    const p = await b.newPage();
    await p.setViewport({width:w, height:900});
    await p.goto('file:///Users/mymac/tt/periodic-table.html', {waitUntil:'networkidle0'});
    const sel = await p.evaluate(() => { [3,26,79].forEach(z=>onElementClick(ELEMENTS.find(e=>e.z===z), {shiftKey:true}));
      const R = s => { const r = document.querySelector(s).getBoundingClientRect(); return {left:+r.left.toFixed(0),right:+r.right.toFixed(0),top:+r.top.toFixed(0),bottom:+r.bottom.toFixed(0)}; };
      return {pt:R('#pt'), cp:R('#cp'), tableWrap:R('.table-wrap'), viewport:{left:0,right:window.innerWidth}};
    });
    const ptOverlap = OVERLAP(sel.cp, sel.pt);
    const cpOverflow = sel.cp.right > sel.viewport.right + 1 || sel.cp.left < -1;
    const ptOverflow = sel.pt.right > sel.tableWrap.right + 1;
    console.log('w='+w, 'pt', sel.pt.left, sel.pt.right, 'cp', sel.cp.left, sel.cp.right,
      'overlap:', ptOverlap ? 'YES' : 'no', '| cp overflow:', cpOverflow ? 'YES' : 'no', '| pt overflow wrap:', ptOverflow ? 'YES' : 'no');

    // tab views: check nothing sticks out of the viewport
    for(const tab of ['trends','chem','eng','phys','tools','data']){
      const r = await p.evaluate(t => { switchTab(t);
        const el = document.getElementById(t+'-view');
        const rect = el.getBoundingClientRect();
        let maxChild = 0;
        el.querySelectorAll('*').forEach(c => { const cr = c.getBoundingClientRect(); if(cr.right > maxChild) maxChild = cr.right; });
        return {viewRight:+rect.right.toFixed(0), childRight:+maxChild.toFixed(0), innerW: window.innerWidth};
      }, tab);
      if(r.childRight > r.innerW + 1) console.log('  w='+w, tab, 'child overflows viewport by', r.childRight - r.innerW);
    }
    // narrow: is the table reachable via scroll?
    const scroll = await p.evaluate(() => { switchTab('table'); const w=document.querySelector('.table-wrap'); return {scrollW:w.scrollWidth, clientW:w.clientWidth}; });
    if(scroll.scrollW > scroll.clientW) console.log('  w='+w, 'table scroll needed:', scroll.scrollW, '>', scroll.clientW);
    await p.close();
  }
  await b.close();
})();
