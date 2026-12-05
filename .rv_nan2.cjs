const puppeteer = require('puppeteer');
(async () => {
  const b = await puppeteer.launch({ headless:'new', args:['--no-sandbox'] });
  const p = await b.newPage();
  const errs=[]; p.on('pageerror',e=>errs.push(e.message));
  await p.goto('file://'+__dirname+'/periodic-table.html',{waitUntil:'networkidle0'});
  const tabs=['table','trends','chem','eng','mats','phys','tools','data'];
  for(const tab of tabs){
    const r=await p.evaluate(t=>{
      document.querySelector(`[data-tab="${t}"]`).click();
      const panel=document.getElementById(t+'-view')||document.querySelector('.table-wrap');
      const text=panel.textContent;
      const bad=[];
      const re=/(undefined|NaN|\{[a-z]+\}|null)/g; let m;
      while((m=re.exec(text))!==null){bad.push(text.slice(Math.max(0,m.index-60),m.index+30).replace(/\s+/g,' ')); if(bad.length>15)break;}
      return {bad};
    },tab);
    console.log('--- '+tab+' ---');
    r.bad.forEach(x=>console.log('   '+x));
  }
  console.log('errors:',errs);
  await b.close();
})();
