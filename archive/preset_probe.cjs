const puppeteer=require('puppeteer');
(async()=>{
 const b=await puppeteer.launch({headless:'new',args:['--no-sandbox']});
 const p=await b.newPage(); await p.goto('file:///Users/mymac/tt/periodic-table.html',{waitUntil:'domcontentloaded'});
 const presets=await p.evaluate(()=>[...document.querySelectorAll('#presets .chip')].map(c=>c.dataset.q));
 for(const q of presets){
   const n=await p.evaluate(q=>{state.search=q;renderTable();return document.getElementById('count').textContent;},q);
   console.log(q.padEnd(28),'->',n);
 }
 const tests=['Fe Ni Cu','iron nickel copper','Fe or Ni','density 8','bandgap 1.1','recycle high','supply scarce','safety toxic','discovered 1900','critical temperature','melting temp above 1000','alkali metal low melting'];
 for(const q of tests){
   const r=await p.evaluate(q=>{state.search=q;renderTable();return [...document.querySelectorAll('.cell.match')].map(c=>c.dataset.sym).slice(0,12).join(' ');},q);
   console.log(('q='+q).padEnd(35),'->',r||'(none)');
 }
 await b.close();
})().catch(e=>console.error(e.message));
