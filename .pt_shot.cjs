const puppeteer = require('puppeteer-core');
(async () => {
  const b = await puppeteer.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:'new',args:['--no-sandbox','--hide-scrollbars']});
  const p = await b.newPage();
  await p.setViewport({width:1400,height:900});
  await p.goto('file:///Users/mymac/tt/periodic-table.html',{waitUntil:'networkidle0'});
  await p.screenshot({path:'shot-table.png'});
  for(const t of ['trends','chem','eng','phys','tools','data']){
    await p.evaluate(t=>document.querySelector('[data-tab="'+t+'"]').click(),t);
    await p.screenshot({path:'shot-'+t+'.png'});
  }
  await p.evaluate(()=>document.querySelector('[data-tab="table"]').click());
  await p.evaluate(()=>{const c=[...document.querySelectorAll('.cell')].find(c=>c.querySelector('.sym').textContent==='Fe');c.click();});
  await p.screenshot({path:'shot-detail.png'});
  await b.close();
})();
