const puppeteer=require('puppeteer');
(async()=>{const b=await puppeteer.launch({headless:'new',args:['--no-sandbox']});const p=await b.newPage();
await p.goto('file:///Users/mymac/tt/periodic-table.html',{waitUntil:'networkidle0'});
const r=await p.evaluate(()=>Object.keys(PROPS).map(k=>k+':'+PROPS[k].label+'|'+PROPS[k].unit));
console.log(r.join('\n'));await b.close();})()
