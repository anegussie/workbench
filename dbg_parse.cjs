const puppeteer=require('puppeteer');
(async()=>{
  const b=await puppeteer.launch({headless:'new',args:['--no-sandbox --disable-gpu']});
  const p=await b.newPage();
  await p.goto('file:///Users/mymac/tt/periodic-table.html',{waitUntil:'domcontentloaded'});
  const out=await p.evaluate(()=>['Fe Ni Cu','iron nickel copper','bandgap around 1.1','density about 8','recycle high','cas 7440-42-9','discovered 1900','high density'].map(q=>[q,JSON.stringify(parseQuery(q))]));
  out.forEach(o=>console.log(o[0],'->',o[1]));
  const cas=await p.evaluate(()=>ELEMENTS.filter(e=>e.s==='Ar'||e.s==='Fe').map(e=>e.cas));
  console.log('cas fields:',cas);
  await b.close();
})().catch(e=>console.error('ERR',e.message));
