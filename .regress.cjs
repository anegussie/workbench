const puppeteer = require('puppeteer');
(async () => {
  const b = await puppeteer.launch({ headless:'new', args:['--no-sandbox']});
  const p = await b.newPage();
  const errs=[]; p.on('pageerror',e=>errs.push(e.message));
  await p.goto('file:///Users/mymac/tt/periodic-table.html',{waitUntil:'domcontentloaded',timeout:30000});
  // every tab renders clean
  const tabs = await p.evaluate(() => {
    const re=/(^|[^A-Za-z])(NaN|undefined)([^A-Za-z]|$)/; const out=[];
    for(const t of TABS){ try{ switchTab(t); }catch(e){ out.push('tab '+t+' threw '+e.message); continue; }
      const v=document.getElementById(t+'-view'); if(!v){out.push('missing view '+t);continue;}
      const m=v.textContent.match(re); if(m) out.push(t+': '+m[0]); }
    return out;
  });
  // unit-system coupling
  const coupling = await p.evaluate(() => {
    document.getElementById('unitsSys').value='US';
    document.getElementById('unitsSys').dispatchEvent(new Event('change'));
    const a={units:state.units,temp:state.tempUnit,tempInput:document.getElementById('tempUnit').value};
    document.getElementById('unitsSys').value='SI';
    document.getElementById('unitsSys').dispatchEvent(new Event('change'));
    const c={units:state.units,temp:state.tempUnit,tempInput:document.getElementById('tempUnit').value};
    return {a,c, cellVal:(document.querySelector('.cell .val')||{}).textContent};
  });
  // search regression set
  const queries = ['liquid','gas','metals','not metal','transition metal','bcc crystal','diatomic','dense than 10','mp below 273','half life 5 years','third ionisation energy 30 eV','19th century','spin 1/2','oxidation state 3','superconductor','ferromagnetic','radioactive','stable','synthetic','abundant','rarest'];
  const search = await p.evaluate(list => list.map(q => [q, ELEMENTS.filter(e=>matches(e,q)).length]), list=>list, queries).catch(()=>null);
  console.log('TAB ERRORS:', JSON.stringify(tabs));
  console.log('COUPLING:', JSON.stringify(coupling));
  console.log('SEARCH:', JSON.stringify(search));
  console.log('PAGE ERRORS:', errs);
  await b.close();
})().catch(e=>console.error('FAIL', e.message));
