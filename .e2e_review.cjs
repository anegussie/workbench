const puppeteer=require('puppeteer');
(async()=>{
  const browser=await puppeteer.launch({headless:'new',args:['--no-sandbox']});
  const page=await browser.newPage();
  const logs=[];
  page.on('console',m=>logs.push(`[${m.type()}] ${m.text()}`));
  page.on('pageerror',e=>logs.push('[pageerror] '+e.message));
  await page.setViewport({width:1400,height:900});
  await page.goto('file://'+__dirname+'/periodic-table.html',{waitUntil:'networkidle0'});
  console.log('CONSOLE/ERRORS:'); logs.forEach(l=>console.log(' ',l));
  // duplicate ids
  const ids=await page.evaluate(()=>{
    const all=[...document.querySelectorAll('[id]')].map(e=>e.id);
    const seen={};const dup=[];all.forEach(i=>{if(seen[i])dup.push(i);seen[i]=1});return dup;
  });
  console.log('duplicate ids:', ids);
  // count cells rendered
  const cellCount=await page.evaluate(()=>document.querySelectorAll('#pt .cell').length);
  console.log('cells rendered:', cellCount);
  // tabs
  for(const t of ['table','trends','chem','eng','mats','phys','tools','data']){
    await page.evaluate(t=>{const el=document.querySelector(`[data-tab="${t}"]`); if(el) el.click();},t);
    const len=await page.evaluate(t=>{const v=document.getElementById(t+'-view'); return v? (v.textContent.length): -1;},t);
    console.log(`tab ${t}: view text length =`, len);
  }
  await browser.close();
})();
