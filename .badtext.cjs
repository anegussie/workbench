const puppeteer=require('puppeteer');
(async()=>{const b=await puppeteer.launch({headless:'new',args:['--no-sandbox']});const p=await b.newPage();
await p.goto('file:///Users/mymac/tt/periodic-table.html',{waitUntil:'networkidle0'});
const hits=await p.evaluate(async()=>{
  const out=[];
  for(const t of TABS){
    switchTab(t);
    await new Promise(r=>setTimeout(r,200));
    const v=document.getElementById(t+'-view');
    const txt=v.textContent;
    const re=/NaN|undefined|null/g;
    let m;
    while((m=re.exec(txt))){ out.push(t+': ...'+txt.slice(Math.max(0,m.index-45),m.index+45)+'...'); }
  }
  return out;
});
console.log(hits.length?hits.join('\n'):'none');
await b.close();})()
