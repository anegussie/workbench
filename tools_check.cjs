const puppeteer=require('puppeteer');
(async()=>{
  const b=await puppeteer.launch({headless:'new',args:['--no-sandbox --disable-gpu']});
  const p=await b.newPage();
  const errs=[];
  p.on('pageerror',e=>errs.push('PAGEERROR: '+e.message));
  await p.goto('file:///Users/mymac/tt/periodic-table.html',{waitUntil:'networkidle0'});
  await p.evaluate(()=>switchTab('tools'));
  // formula calculator
  await p.evaluate(()=>{document.getElementById('formulaIn').value='CuSO4.5H2O';document.getElementById('formulaGrams').value='100';document.getElementById('formulaOut').textContent=formulaReport();});
  console.log('formula:',(await p.evaluate(()=>document.getElementById('formulaOut').textContent)).slice(0,300));
  // inputs present in tools view
  const ids=await p.evaluate(()=>Array.from(document.querySelectorAll('#tools-view input, #tools-view select')).map(x=>x.id||x.type));
  console.log('tool inputs:',ids.length, ids.slice(0,40).join(', '));
  console.log('errors:',errs);
  await p.screenshot({path:'rev_tools.png',fullPage:true});
  await b.close();
})().catch(e=>console.error('ERR',e.stack));
