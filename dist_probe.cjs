const puppeteer=require('puppeteer');
(async()=>{
 const b=await puppeteer.launch({headless:'new',args:['--no-sandbox']});
 const p=await b.newPage(); await p.goto('file:///Users/mymac/tt/periodic-table.html',{waitUntil:'domcontentloaded'});
 const out=await p.evaluate(()=>{
   const c={},r={};
   ELEMENTS.forEach(e=>{c[e.supply]=(c[e.supply]||0)+1;r[e.recycle]=(r[e.recycle]||0)+1;});
   return {supply:c, recycle:r, riskMax:Math.max(...ELEMENTS.map(e=>e.risk)), riskMin:Math.min(...ELEMENTS.map(e=>e.risk))};
 });
 console.log(out);
 await b.close();
})().catch(e=>console.error(e.message));
