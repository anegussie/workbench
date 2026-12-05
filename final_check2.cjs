const puppeteer=require('puppeteer');
(async()=>{
  const b=await puppeteer.launch({headless:'new',args:['--no-sandbox --disable-gpu']});
  const p=await b.newPage();
  const errs=[];
  p.on('pageerror',e=>errs.push('PAGEERROR: '+e.message));
  await p.goto('file:///Users/mymac/tt/periodic-table.html',{waitUntil:'networkidle0'});
  // keyboard: arrows step elements when no input is focused
  await p.evaluate(()=>showDetail(elByZ(26)));
  await p.keyboard.press('ArrowRight');
  const sym=await p.evaluate(()=>document.querySelector('#dc h2 span').textContent.trim());
  await p.keyboard.press('Escape');
  const closed=await p.evaluate(()=>!document.getElementById('dp').classList.contains('active'));
  console.log('arrow nav ->',sym,'| escape closes:',closed);
  // typing '/' inside an input must not steal focus
  await p.evaluate(()=>{switchTab('tools');document.getElementById('formulaIn').focus();});
  await p.keyboard.press('/');
  const focused=await p.evaluate(()=>document.activeElement.id);
  console.log("typing '/' in an input keeps focus on:",focused);
  // csv
  const csv=await p.evaluate(()=>exportCSV().split('\n'));
  console.log('csv rows',csv.length,'cols',csv[0].split(',').length);
  // share link round trip
  await p.evaluate(()=>{state.search='mp>1500';state.colorBy='phase';renderTable();updateHash();});
  const hash=await p.evaluate(()=>location.hash);
  const p2=await b.newPage();
  await p2.goto('file:///Users/mymac/tt/periodic-table.html'+hash,{waitUntil:'networkidle0'});
  console.log('link restored:',JSON.stringify(await p2.evaluate(()=>({search:state.search,colorBy:state.colorBy,count:document.getElementById('count').textContent.trim()}))));
  // responsive sweep
  for(const w of [360,480,700,1000,1400]){
    await p.setViewport({width:w,height:900});
    const r=await p.evaluate(()=>{switchTab('table');const pt=document.getElementById('pt');return {grid:pt.getBoundingClientRect().width, wrap:document.querySelector('.table-wrap').getBoundingClientRect().width};});
    console.log('width',w,'grid',Math.round(r.grid),'wrap',Math.round(r.wrap),r.grid>r.wrap?'(scrolls)':'(fits)');
  }
  await p.setViewport({width:380,height:900});
  await p.screenshot({path:'rev_mobile.png'});
  console.log('errors:',errs.length?errs:'none');
  await b.close();
})().catch(e=>console.error('ERR',e.stack));
