const puppeteer=require('puppeteer');
(async()=>{
  const b=await puppeteer.launch({headless:'new',args:['--no-sandbox --disable-gpu']});
  const p=await b.newPage();
  const errs=[];
  p.on('pageerror',e=>errs.push('PAGEERROR: '+e.message));
  await p.goto('file:///Users/mymac/tt/periodic-table.html',{waitUntil:'networkidle0'});
  const out=await p.evaluate(()=>{
    switchTab('tools');
    tools.formula='CuSO4.5H2O'; tools.grams=100; formulaReport();
    const f=document.getElementById('formulaOut').textContent;
    tools.solFormula='NaCl'; tools.solM=1; tools.solV=0.5; solutionReport();
    const s=document.getElementById('solOut').textContent;
    tools.gFormula='CO2'; tools.gMass=44; tools.gT=298; tools.gP=1; gasReport();
    const g=document.getElementById('gasOut').textContent;
    tools.phSpecies='acetic acid'; tools.phC=0.1; phReport();
    const ph=document.getElementById('phOut').textContent;
    tools.alloyIn='Fe 90, Ni 10'; alloyReport();
    const al=document.getElementById('alloyOut').textContent.slice(0,200);
    return {formula:f.slice(0,150), sol:s.slice(0,150), gas:g.slice(0,150), ph:ph.slice(0,150), alloy:al};
  });
  console.log(JSON.stringify(out,null,1));
  console.log('errors:',errs);
  await b.close();
})().catch(e=>console.error('ERR',e.stack));
