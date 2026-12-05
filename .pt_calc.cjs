const puppeteer = require('puppeteer-core');
(async () => {
  const b = await puppeteer.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:'new',args:['--no-sandbox']});
  const p = await b.newPage();
  const errs = [];
  p.on('console', m => { if(m.type()==='error') errs.push(m.text()); });
  p.on('pageerror', e => errs.push('pageerror: '+e.message));
  await p.goto('file:///Users/mymac/tt/periodic-table.html',{waitUntil:'networkidle0'});
  await p.evaluate(()=>document.querySelector('[data-tab="tools"]').click());
  const out=[];
  for(const [id,val,outId,ev] of [
    ['formulaIn','Ca(OH)2','formulaOut','input'],['formulaIn','CuSO4.5H2O','formulaOut','input'],['formulaIn','Al2(SO4)3','formulaOut','input'],
    ['formulaIn','Fe2O3·3H2O','formulaOut','input'],['formulaIn','NaHCO3','formulaOut','input'],['formulaIn','C6H12O6','formulaOut','input'],
    ['gasFormula','H2O','gasOut','input'],['gasMass','18','gasOut','input'],['gasT','273.15','gasOut','input'],
    ['unitGroup','temperature','unitOut','change'],['unitFrom','C','unitOut','change'],['unitVal','100','unitOut','input'],
    ['unitGroup','energy','unitOut','change'],['unitFrom','kWh','unitOut','change'],['unitVal','1','unitOut','input'],
    ['actIso','Co-60','actOut','change'],['actMass','1','actOut','input'],['actTime','5','actOut','input'],
    ['actIso','Tc-99m','actOut','change'],['actIso','U-235','actOut','change'],
    ['selCat','transition','selOut','change'],['selMinMp','2000','selOut','input'],
  ]){
    const r = await p.evaluate(([id,val,outId,ev])=>{
      const el=document.getElementById(id); if(!el) return 'MISSING '+id;
      el.value=val; el.dispatchEvent(new Event(ev));
      return (document.getElementById(outId)||{textContent:'no out '+outId}).textContent.replace(/\s+/g,' ').slice(0,200);
    },[id,val,outId,ev]);
    out.push(id+'='+val+'  ->  '+r);
  }
  console.log(out.join('\n'));
  console.log('ERRORS:', errs.join(' | ') || 'none');
  await b.close();
})();
