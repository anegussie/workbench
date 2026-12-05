const puppeteer=require('puppeteer');
(async()=>{
 const b=await puppeteer.launch({headless:'new',args:['--no-sandbox --disable-gpu']});
 const p=await b.newPage(); await p.goto('file:///Users/mymac/tt/periodic-table.html',{waitUntil:'domcontentloaded'});
 const res=await p.evaluate(()=>{
   const hits=[];
   ['chem','data'].forEach(t=>{switchTab(t);const v=document.getElementById(t+'-view');
     v.querySelectorAll('*').forEach(node=>{ if(node.children.length===0 && /NaN/.test(node.textContent)) hits.push(t+' | '+node.tagName+' | '+node.textContent.slice(0,80)+' | parentRow: '+(node.closest('tr')?node.closest('tr').textContent.slice(0,60):''));});});
   return hits;
 });
 console.log(res.join('\n'));
 await b.close();
})().catch(e=>console.error('ERR',e.message));
