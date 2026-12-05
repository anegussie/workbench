const puppeteer=require('puppeteer');
(async()=>{
 const b=await puppeteer.launch({headless:'new',args:['--no-sandbox --disable-gpu']});
 const p=await b.newPage(); await p.goto('file:///Users/mymac/tt/periodic-table.html',{waitUntil:'domcontentloaded'});
 const out=await p.evaluate(()=>{switchTab('phys');return document.getElementById('phys-view').textContent.slice(0,1500);});
 console.log(out.replace(/\s+/g,' '));
 await b.close();
})().catch(e=>console.error('ERR',e.message));
