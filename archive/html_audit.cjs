const puppeteer=require('puppeteer');
(async()=>{
 const b=await puppeteer.launch({headless:'new',args:['--no-sandbox --disable-gpu']});
 const p=await b.newPage(); await p.goto('file:///Users/mymac/tt/periodic-table.html',{waitUntil:'domcontentloaded'});
 const res=await p.evaluate(()=>{
   const tabs=['table','trends','chem','eng','mats','phys','tools','data'];
   const out={};
   tabs.forEach(t=>{switchTab(t);const txt=document.getElementById(t+'-view').textContent;
     out[t]={nan:(txt.match(/NaN/g)||[]).length, undef:(txt.match(/undefined/g)||[]).length, nulls:(txt.match(/\bnull\b/g)||[]).length, inf:(txt.match(/Infinity/g)||[]).length};});
   const ids=[...document.querySelectorAll('[id]')].map(e=>e.id);
   const dupIds=ids.filter((x,i)=>ids.indexOf(x)!==i);
   return {out, dupIds, panels:[...document.querySelectorAll('.view,[id$="-view"]')].map(e=>({id:e.id,role:e.getAttribute('role'),ariaHidden:e.getAttribute('aria-hidden')}))};
 });
 console.log(JSON.stringify(res,null,1));
 await b.close();
})().catch(e=>console.error('ERR',e.message));
