const puppeteer=require('puppeteer');
(async()=>{
  const b=await puppeteer.launch({headless:'new',args:['--no-sandbox --disable-gpu']});
  const p=await b.newPage();
  const errs=[];
  p.on('pageerror',e=>errs.push('PAGEERROR: '+e.message));
  p.on('console',m=>{if(m.type()==='error')errs.push('CONSOLE: '+m.text());});
  await p.goto('file:///Users/mymac/tt/periodic-table.html',{waitUntil:'networkidle0'});

  // 1. text sweep for NaN/undefined across every tab and all 118 dossiers
  const sweep=await p.evaluate(()=>{
    const rx=/(^|[^A-Za-z])(NaN|undefined|Infinity|null)([^A-Za-z]|$)/;
    const bad=[];
    for(const t of TABS){ switchTab(t); const txt=document.getElementById(t+'-view').textContent; const i=txt.search(rx); if(i>=0) bad.push(t+': '+txt.slice(Math.max(0,i-60),i+60).replace(/\s+/g,' ')); }
    switchTab('table');
    for(let z=1;z<=118;z++){ showDetail(elByZ(z)); const h=document.getElementById('db').textContent; const i=h.search(rx); if(i>=0) bad.push(elByZ(z).s+': '+h.slice(Math.max(0,i-60),i+60).replace(/\s+/g,' ')); }
    closeDetail();
    return bad;
  });
  console.log('text sweep:', sweep.length?sweep.join('\n'):'clean');

  // 2. presets + search regression
  const preset=await p.evaluate(()=>PRESETS.map(pr=>{state.search=pr[1];renderTable();return [pr[0],pr[1],ELEMENTS.filter(e=>matches(e)).length];}));
  console.log('presets:', preset.map(x=>x[0]+'='+x[2]).join(', '));

  // 3. tools/calculators smoke test
  const calc=await p.evaluate(()=>{
    switchTab('tools');
    const out={};
    state.selected=null;
    out.formula=parseFormula('Ca(OH)2');
    out.hydro=parseFormula('3H2O');
    out.bad=parseFormula('Xy2');
    out.moles=molesReport('NaCl',10,'g');
    return {formula:out.formula, bad:out.bad, moles:out.moles.slice(0,120)};
  });
  console.log('calculators:', JSON.stringify(calc));

  // 4. CSV export
  const csv=await p.evaluate(()=>exportCSV().split('\n'));
  console.log('csv lines:',csv.length,'cols:',csv[0].split(',').length,'sample row:',csv[1].slice(0,80));

  // 5. compare + keyboard nav
  const nav=await p.evaluate(()=>{toggleCompare(ELEMENTS[25]);toggleCompare(ELEMENTS[79]);switchTab('table');return document.getElementById('cc').textContent.slice(0,60);});
  console.log('compare panel:',nav);
  await p.evaluate(()=>showDetail(elByZ(26)));
  await p.keyboard.press('ArrowRight');
  const sym=await p.evaluate(()=>document.querySelector('#dc h2 span').textContent.trim());
  await p.keyboard.press('Escape');
  const closed=await p.evaluate(()=>document.getElementById('dp').classList.contains('active'));
  console.log('dossier arrow nav ->',sym,'escape closed ->',!closed);

  // 6. saved filter + share link round trip
  const share=await p.evaluate(()=>{state.search='mp>1500';state.colorBy='phase';renderTable();saveFilter? null:null;updateHash();return location.hash;});
  console.log('share hash:',share);
  const p2=await b.newPage();
  await p2.goto('file:///Users/mymac/tt/periodic-table.html'+share,{waitUntil:'networkidle0'});
  const restored=await p2.evaluate(()=>({search:state.search,colorBy:state.colorBy,count:document.getElementById('count').textContent.trim()}));
  console.log('restored from link:',JSON.stringify(restored));
  console.log('errors:',errs.length?errs:'none');
  await p.setViewport({width:380,height:900});
  await p.evaluate(()=>switchTab('table'));
  await p.screenshot({path:'rev_mobile.png',fullPage:false});
  await p.setViewport({width:1400,height:1000});
  await p.evaluate(()=>{state.search='Fe Ni Cu';renderTable();});
  await p.screenshot({path:'rev_search.png',fullPage:false});
  await b.close();
})().catch(e=>console.error('ERR',e.stack));
