const puppeteer = require('puppeteer-core');
(async () => {
  const b = await puppeteer.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:'new',args:['--no-sandbox','--hide-scrollbars']});
  const p = await b.newPage();
  const errs=[];
  p.on('console', m => { if(m.type()==='error') errs.push(m.text()); });
  await p.setViewport({width:1400,height:1000});
  await p.goto('file:///Users/mymac/tt/periodic-table.html',{waitUntil:'networkidle0'});
  for(const t of ['trends','chem','eng','phys','tools','data']){
    await p.evaluate(t=>document.querySelector('[data-tab="'+t+'"]').click(),t);
    await p.screenshot({path:'shot-'+t+'.png'});
  }
  const tools = await p.evaluate(()=>({
    heat: document.getElementById('heatOut').textContent,
    act: document.getElementById('actOut').textContent,
    ph: document.getElementById('phOut').textContent,
    pct: document.getElementById('pctOut').textContent,
    unit: document.getElementById('unitOut').textContent,
    cards: document.querySelectorAll('.calc').length
  }));
  console.log('cards', tools.cards);
  console.log('heat:', tools.heat.slice(0,200));
  console.log('act:', tools.act.slice(0,200));
  console.log('ph:', tools.ph.slice(0,200));
  console.log('pct:', tools.pct.slice(0,220));
  console.log('unit:', tools.unit.slice(0,200));
  // change a value and confirm recompute
  await p.evaluate(()=>{document.getElementById('heatT2').value=1500;document.getElementById('heatT2').dispatchEvent(new Event('input'));});
  console.log('heat after change:', (await p.evaluate(()=>document.getElementById('heatOut').textContent)).slice(0,120));
  console.log('errors:', errs.slice(0,10));
  await b.close();
})();
