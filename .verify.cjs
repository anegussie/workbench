const puppeteer = require('puppeteer');
(async () => {
  const b = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'] });
  const p = await b.newPage();
  const errs=[]; p.on('pageerror',e=>errs.push(e.message));
  await p.goto('file:///Users/mymac/tt/periodic-table.html', { waitUntil: 'domcontentloaded', timeout: 30000 });
  await p.setViewport({width:1280,height:900});
  const info = await p.evaluate(() => {
    const legend = document.getElementById('legend').textContent.replace(/\s+/g,' ').trim();
    const n = ELEMENTS.find(e=>e.s==='N');
    return { legendDensityLegend: legend.slice(0,200), Ncompounds: n.compounds, Ar: ELEMENTS.find(e=>e.s==='Ar').ar, He: ELEMENTS.find(e=>e.s==='He').ar, CsCs: ELEMENTS.find(e=>e.s==='Cs').cs };
  });
  console.log('LEGEND:', info.legendDensityLegend);
  console.log('DATA:', JSON.stringify(info));
  // density colorBy legend
  const densLegend = await p.evaluate(() => { state.colorBy='rho'; renderLegend(); return document.getElementById('legend').textContent.replace(/\s+/g,' ').trim().slice(0,120); });
  console.log('RHO LEGEND:', densLegend);
  // refined bad-value scan across tabs + dossiers
  const bad = await p.evaluate(() => {
    const re = /(^|[^A-Za-z])(NaN|undefined)([^A-Za-z]|$)/;
    const out=[];
    for(const t of TABS){ try{switchTab(t);}catch(e){} const v=document.getElementById(t+'-view'); if(v && re.test(v.textContent)) out.push('tab '+t+': '+v.textContent.match(re)); }
    const d=[];
    for(const el of ELEMENTS){ showDetail(el); const h=document.getElementById('db').innerHTML; if(re.test(h)) d.push(el.s+' '+h.match(re)); }
    closeDetail();
    return {tabs:out, dossiers:d.slice(0,10), count:d.length};
  });
  console.log('BAD VALUES:', JSON.stringify(bad).slice(0,600));
  // screenshots
  for(const [name, act] of [['table',()=>{switchTab('table');renderTable();}],['trends',()=>{state.trendProp='en';state.trendMode='grid';renderTrends();}],['trendslist',()=>{state.trendMode='list';renderTrends();}],['tools',()=>switchTab('tools')],['data',()=>switchTab('data')]]){
    act(); await new Promise(r=>setTimeout(r,150));
    await p.screenshot({path:'.v_'+name+'.png'});
  }
  console.log('ERRORS:', errs);
  await b.close();
})().catch(e=>console.error('FAIL', e.message));
