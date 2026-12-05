const puppeteer=require('puppeteer');
(async()=>{
 const b=await puppeteer.launch({headless:'new',args:['--no-sandbox --disable-gpu']});
 const p=await b.newPage(); await p.goto('file:///Users/mymac/tt/periodic-table.html',{waitUntil:'domcontentloaded'});
 const qs=['Fe Ni Cu','iron nickel copper','bandgap 1.1','density 8','mp around 1500','melting point above 1500','recycle high','supply scarce','safety toxic','discovered 1900','liquid at room temperature','gas','noble','work function 4.5','high density','transition metal','rare earth','refractory','cond>10','risk>=6','group 17','period 3','block d','phase gas','Cu wires','battery','catalyst','steel'];
 const res=await p.evaluate((qs)=>qs.map(q=>{state.search=q;renderTable();return [q, document.getElementById('count').textContent.trim()];}),qs);
 res.forEach(r=>console.log(r[0].padEnd(28), r[1]));
 await b.close();
})().catch(e=>console.error('ERR',e.message));
