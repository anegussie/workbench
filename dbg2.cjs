const puppeteer=require('puppeteer');
(async()=>{
  const b=await puppeteer.launch({headless:'new',args:['--no-sandbox --disable-gpu']});
  const p=await b.newPage();
  await p.goto('file:///Users/mymac/tt/periodic-table.html',{waitUntil:'domcontentloaded'});
  const out=await p.evaluate(()=>['boiling below 300 K','mp above 1500','density about 8','bandgap around 1.1','work function 4.5','hardness 7','high density'].map(q=>[q,JSON.stringify(parseQuery(q))]));
  out.forEach(o=>console.log(o[0].padEnd(22),'->',o[1]));
  const hay=await p.evaluate(()=>searchHaystack(elByZ(26)).slice(0,400));
  console.log('hay Fe:',hay);
  await b.close();
})().catch(e=>console.error('ERR',e.message));
