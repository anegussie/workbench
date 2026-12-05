const puppeteer=require('puppeteer');
(async()=>{const b=await puppeteer.launch({headless:'new',args:['--no-sandbox']});const p=await b.newPage();
await p.goto('file:///Users/mymac/tt/periodic-table.html',{waitUntil:'networkidle0'});
const r=await p.evaluate(()=>ELEMENTS.filter(e=>isNum(e.ar)&&e.ar<60).map(e=>e.s+' ar='+e.ar+' cov='+e.cov+' vdw='+e.vdw));
console.log(r.join('\n'));
await b.close();})()
