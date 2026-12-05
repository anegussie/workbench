const puppeteer=require('puppeteer');
(async()=>{
  const b=await puppeteer.launch({headless:'new',args:['--no-sandbox --disable-gpu']});
  const p=await b.newPage();
  const errs=[];
  p.on('pageerror',e=>errs.push('PAGEERROR: '+e.message));
  p.on('console',m=>{if(m.type()==='error')errs.push('CONSOLE: '+m.text());});
  await p.goto('file:///Users/mymac/tt/periodic-table.html',{waitUntil:'networkidle0'});

  // keyboard nav
  await p.evaluate(()=>showDetail(elByZ(26)));
  await p.keyboard.press('ArrowRight');
  console.log('arrow right from Fe ->', await p.evaluate(()=>document.querySelector('#dc h2 span').textContent.trim()));
  await p.keyboard.press('ArrowLeft');
  console.log('arrow left ->', await p.evaluate(()=>document.querySelector('#dc h2 span').textContent.trim()));
  await p.keyboard.press('Escape');

  // search behaviour table
  const qs=['Fe Ni Cu','iron nickel copper','bandgap around 1.1','density about 8','mp above 1500','boiling below 300 K','recycle high','supply scarce','safety toxic','discovered 1900','work function 4.5','liquid at room temperature','gas','noble gas','group 17','refractory fe','mp between 500 and 1000','ferromagnetic','cond>10','high density','abundance 1000','hardness 7','superconducting','alkali metal','radioactive','z 26','steel','battery','Cu wires'];
  const res=await p.evaluate(qs=>qs.map(q=>{state.search=q;renderTable();const s=ELEMENTS.filter(e=>matches(e)).map(e=>e.s);return [q,s.length,s.slice(0,10).join(' ')];}),qs);
  res.forEach(r=>console.log(String(r[0]).padEnd(28),String(r[1]).padStart(3),r[2]));

  // saved filter round trip through localStorage
  const saved=await p.evaluate(()=>{state.search='mp>1500';state.colorBy='phase';renderTable();document.getElementById('saveName').value='hot';persistSaved();return JSON.stringify(state.saved);});
  console.log('saved filters:',saved);
  const p2=await b.newPage();
  await p2.goto('file:///Users/mymac/tt/periodic-table.html?search=mp%3E1500&colorBy=phase',{waitUntil:'networkidle0'});
  console.log('query string restore:',JSON.stringify(await p2.evaluate(()=>({search:state.search,colorBy:state.colorBy,count:document.getElementById('count').textContent.trim()}))));

  // responsive widths
  for(const w of [360,480,700,1000,1400]){
    await p.setViewport({width:w,height:900});
    const r=await p.evaluate(()=>{switchTab('table');return {grid:document.getElementById('pt').getBoundingClientRect().width,wrap:document.querySelector('.table-wrap').getBoundingClientRect().width};});
    console.log('viewport',w,'grid',Math.round(r.grid),'wrap',Math.round(r.wrap),r.grid>r.wrap?'scrolls':'fits');
  }
  await p.setViewport({width:380,height:900});
  await p.screenshot({path:'rev_mobile.png'});
  console.log('errors:',errs.length?errs.slice(0,5):'none');
  await b.close();
})().catch(e=>console.error('ERR',e.stack));
