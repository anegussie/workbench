const puppeteer=require('puppeteer');
(async()=>{const b=await puppeteer.launch({headless:'new',args:['--no-sandbox']});const p=await b.newPage();
await p.goto('file:///Users/mymac/tt/periodic-table.html',{waitUntil:'domcontentloaded',timeout:30000});
const r=await p.evaluate(()=>ELEMENTS.filter(e=>isNum(e.half_y)&&e.half_y>=1&&e.half_y<=200).map(e=>[e.s,e.half_y]).sort((a,b)=>a[1]-b[1]));
console.log(JSON.stringify(r));
await b.close();})().catch(e=>console.error('FAIL',e.message));
