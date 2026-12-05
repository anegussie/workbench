const puppeteer=require('puppeteer');
(async()=>{
 const b=await puppeteer.launch({headless:'new',args:['--no-sandbox --disable-gpu']});
 const p=await b.newPage(); await p.goto('file:///Users/mymac/tt/periodic-table.html',{waitUntil:'domcontentloaded'});
 await p.evaluate(()=>switchTab('phys'));
 const out=await p.evaluate(()=>{
   const v=document.getElementById('phys-view').textContent;
   const grab=(label)=>{const i=v.indexOf(label);return i<0?null:v.slice(i,i+120).replace(/\s+/g,' ');};
   return {deg:grab('Degenerate electron pressure'), hall:grab('Hall coefficient'), mfp:grab('electron mean free path'), saha:grab('Saha')};
 });
 console.log(out);
 await b.close();
})().catch(e=>console.error('ERR',e.message));
