const puppeteer = require('puppeteer');
(async () => {
  const b = await puppeteer.launch({headless:'new', args:['--no-sandbox']});
  const p = await b.newPage();
  await p.setViewport({width:1400,height:900});
  await p.goto('file:///Users/mymac/tt/periodic-table.html', {waitUntil:'networkidle0'});
  const m = await p.evaluate(()=>{
    const r = sel => { const e=document.querySelector(sel); const b=e.getBoundingClientRect(); return {top:Math.round(b.top),bottom:Math.round(b.bottom),w:Math.round(b.width)}; };
    onElementClick(ELEMENTS.find(e=>e.s==='Fe'),{shiftKey:true});
    onElementClick(ELEMENTS.find(e=>e.s==='Cu'),{shiftKey:true});
    return {header:r('.header'),tabs:r('.tabs'),controls:r('.controls'),legend:r('.legend'),table:r('#pt'),cp:r('#cp'),dc:r('#dc')};
  });
  console.log(JSON.stringify(m,null,1));
  const narrow = await p.evaluate(async ()=>{ await new Promise(r=>setTimeout(r,10)); return getComputedStyle(document.getElementById('pt')).gridTemplateColumns;});
  console.log('cols', narrow);
  // wide grid: does it overflow viewport?
  await p.evaluate(()=>{ document.getElementById('colorBy').value='tdiff'; renderTable(); });
  const legend = await p.evaluate(()=>document.getElementById('legend').textContent.trim());
  console.log('legend numeric:', legend);
  await b.close();
})();
