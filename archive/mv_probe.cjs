const puppeteer=require('puppeteer');
(async()=>{
 const b=await puppeteer.launch({headless:'new',args:['--no-sandbox --disable-gpu']});
 const p=await b.newPage(); await p.goto('file:///Users/mymac/tt/periodic-table.html',{waitUntil:'domcontentloaded'});
 const out=await p.evaluate(()=>ELEMENTS.filter(e=>MOL2.has(e.s)).map(e=>({s:e.s,phase:e.phase,rho:e.rho,rho_gas:e.rho_gas,mvol:e.mvol,stdMass:stdMass(e),m:e.m})));
 console.log(out);
 await b.close();
})().catch(e=>console.error('ERR',e.message));
