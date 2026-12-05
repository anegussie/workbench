const puppeteer=require('/Users/mymac/node_modules/puppeteer');
(async()=>{
 const b=await puppeteer.launch({args:['--no-sandbox']});
 const p=await b.newPage();
 await p.goto('file:///Users/mymac/tt/periodic-table.html',{waitUntil:'domcontentloaded'});
 await new Promise(r=>setTimeout(r,900));
 const tests=['fe 26','iron 26','cas 7440-37-1','cas=7440-37-1','sym=fe','z=26','mp>1000 mp<2000','mp>1000, mp<2000','Fe','gold','wd 4','risk>8','nat','synthetic','stable','radioactive','gas','diamagnetic','superconductor','ferro','hexagonal','bcc','fcc','7440-37-1','Curie','neodymium','NdFeB','magnet','banana','1s2','light','magnetic'];
 for(const t of tests){
   const r=await p.evaluate(q=>{
     const s=document.getElementById('search'); s.value=q;
     s.dispatchEvent(new Event('input'));
     return document.getElementById('count').textContent;
   },t);
   console.log(JSON.stringify(t),'->',r);
 }
 const dt=await p.evaluate(()=>{
   document.getElementById('tempUnit').value='F';
   document.getElementById('cellValue').value='dt';
   renderTable();
   return ELEMENTS.filter(e=>e.dt!=null).slice(0,4).map(e=>e.s+' dt='+e.dt+'K shown='+fmtVal('dt',e.dt));
 });
 console.log('dt F conversion:', dt.join(' | '));
 const ap=await p.evaluate(()=>ELEMENTS.filter(e=>e.app && (e.app.indexOf("'")>=0 || e.app.indexOf('(')>=0)).map(e=>e.s+': '+e.app));
 console.log('appearance oddities:'); ap.forEach(a=>console.log('  ',a));
 const rh=await p.evaluate(()=>ELEMENTS.filter(e=>e.stable && e.half_y!=null).map(e=>e.s+' half_y '+e.half_y));
 console.log('stable but half_y set:', rh.join(', '));
 const unst=await p.evaluate(()=>ELEMENTS.filter(e=>!e.stable).map(e=>e.s).join(' '));
 console.log('unstable:', unst);
 const safetyOdd=await p.evaluate(()=>ELEMENTS.filter(e=>e.safety && e.safety.indexOf(e.s)>=0===false && /radioactive/i.test(e.safety)).map(e=>e.s+' | '+e.safety).slice(0,20));
 console.log('safety mentions:'); safetyOdd.forEach(a=>console.log('  ',a));
 await b.close();
})();
