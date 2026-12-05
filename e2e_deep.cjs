/* Deeper E2E checks: trends for every property, tooltips, keyboard nav, calculators, responsive. */
const puppeteer = require('/Users/mymac/node_modules/puppeteer');

async function main(){
  const browser = await puppeteer.launch({args:['--no-sandbox']});
  const page = await browser.newPage();
  const errors = [];
  page.on('console', m => { if(m.type()==='error') errors.push(m.text()); });
  page.on('pageerror', e => errors.push('PAGEERROR: '+e.message));
  await page.goto('file:///Users/mymac/tt/periodic-table.html', {waitUntil:'networkidle0'});

  // 1. every trend property renders
  const trend = await page.evaluate(() => {
    const bad = [];
    switchTab('trends');
    for(const k of numProps()){
      state.trendProp = k;
      try { renderTrends(); } catch(e){ bad.push(k + ' threw ' + e.message); continue; }
      const txt = document.getElementById('trends-view').textContent;
      if(/NaN|undefined|Infinity/.test(txt)) bad.push(k + ': ' + (txt.match(/.{0,40}(NaN|undefined|Infinity).{0,40}/)||[''])[0]);
    }
    switchTab('table');
    return bad;
  });
  console.log('TRENDS problems:', trend.length, trend.slice(0,12));

  // 2. every colorBy / cellValue
  const cv = await page.evaluate(() => {
    const bad = [];
    for(const k of numProps()){
      state.colorBy = k; state.cellValue = k; renderTable();
      const txt = document.getElementById('pt').textContent;
      if(/NaN|undefined|Infinity/.test(txt)) bad.push('cell '+k);
      const cells = [...document.querySelectorAll('#pt .cell')];
      for(const c of cells){
        const col = c.style.background;
        if(!col || /NaN|undefined/.test(col)) bad.push('color '+k+' '+col);
      }
    }
    state.colorBy='category'; state.cellValue='en'; renderTable();
    return bad;
  });
  console.log('COLOR/CELL problems:', cv.length, cv.slice(0,10));

  // 3. dossier for every element
  const dos = await page.evaluate(() => {
    const bad = [];
    for(const el of ELEMENTS){
      try{
        showDetail(el);
        const html = document.getElementById('db').innerHTML;
        const m = html.match(/NaN|undefined|Infinity|(?:^|[^A-Za-z])null(?:[^A-Za-z]|$)/);
        if(m) bad.push(el.s + ': ' + html.slice(Math.max(0, html.indexOf(m[0])-60), html.indexOf(m[0])+40));
      }catch(e){ bad.push(el.s + ' threw ' + e.message); }
    }
    closeDetail();
    return bad;
  });
  console.log('DOSSIER problems:', dos.length); dos.slice(0,8).forEach(d=>console.log('  ', d));

  // 4. tooltips
  const tt = await page.evaluate(() => {
    const bad = [];
    for(const el of ELEMENTS){
      showTT(el, 100, 100);
      const t = document.getElementById('tt').textContent;
      if(/NaN|undefined|Infinity/.test(t)) bad.push(el.s + ': ' + t.slice(0,80));
    }
    hideTT();
    return bad;
  });
  console.log('TOOLTIP problems:', tt.length, tt.slice(0,5));

  // 5. calculator edge cases
  const calc = await page.evaluate(() => {
    switchTab('tools');
    const bad = [];
    const check = (id, label) => { const t = document.getElementById(id).textContent; if(/NaN|undefined|Infinity/.test(t)) bad.push(label + ': ' + (t.match(/.{0,60}(NaN|undefined|Infinity).{0,40}/)||[''])[0]); };
    // formula fuzz
    for(const f of ['Fe2O3','H2O','Ca(OH)2','NaCl','C6H12O6','Al2(SO4)3','X2Y3','','9','Fe2O3NaCl','(NH4)2SO4','CuSO4.5H2O']){
      document.getElementById('formulaIn').value = f; formulaReport(); check('formulaOut', 'formula '+f);
    }
    for(const [m,t1,t2,pw] of [[0,20,100,0],[100,298,298,1000],[100,5000,100,1],[1,0,0,1]]){
      tools.heatMass=m; tools.heatT1=t1; tools.heatT2=t2; tools.heatPower=pw;
      heatReport(); check('heatOut','heat '+m+','+t1+','+t2);
    }
    for(const el of ['Fe','H','O','U','Tc','Og','Xx']){ tools.pEl=el; document.getElementById('phaseEl').value=el; phaseReport(); check('phaseOut','phase '+el); }
    for(const iso of ['Co-60','U-235','C-14','H-3','Fe-56','Xx-9','']){ document.getElementById('actIso').value=iso; activityReport(); check('actOut','act '+iso); }
    for(const q of ['Fe mp>1500','density<2 and solid','xyzzy','mp>','>1000','=','group 18, halogen','risk>=6','curie>1000','bp<300, gas']){
      state.search=q; renderTable();
      const txt=document.getElementById('count').textContent;
      if(/NaN|undefined/.test(txt)) bad.push('count for '+q+': '+txt);
    }
    state.search=''; renderTable();
    return bad;
  });
  console.log('CALC problems:', calc.length); calc.slice(0,10).forEach(c=>console.log('  ',c));

  // 6. responsive
  const resp = [];
  for(const w of [1920,1440,1200,1000,900,800,720,620,500,420,360]){
    await page.setViewport({width:w, height:900});
    const r = await page.evaluate(()=>({
      inner: window.innerWidth,
      docW: document.documentElement.scrollWidth,
      bodyW: document.body.getBoundingClientRect().width,
      ptW: document.getElementById('pt').getBoundingClientRect().width,
      wrapW: document.querySelector('.table-wrap').getBoundingClientRect().width,
      headerOverflow: (()=>{const h=document.querySelector('.toolbar');return h? Math.round(h.getBoundingClientRect().width):0;})()
    }));
    resp.push([w, r]);
  }
  console.log('RESPONSIVE:');
  for(const [w,r] of resp) console.log('  ', w, 'doc', r.docW, 'pt', Math.round(r.ptW), 'wrap', Math.round(r.wrapW), r.inner < r.docW ? 'OVERFLOW by ' + (r.docW-r.inner) : '');

  console.log('CONSOLE ERRORS:', errors.length, errors.slice(0,8));
  await browser.close();
}
main().catch(e=>{console.error('FAILED', e); process.exit(1);});
