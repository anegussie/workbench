const puppeteer = require('puppeteer');
(async () => {
  const b = await puppeteer.launch({headless:'new', args:['--no-sandbox']});
  const p = await b.newPage();
  await p.setViewport({width:1400,height:900});
  p.on('pageerror', e => console.log('PAGEERROR:', e.message));
  await p.goto('file:///Users/mymac/tt/periodic-table.html', {waitUntil:'networkidle0'});
  await new Promise(r=>setTimeout(r,500));

  // 1. compare behaviour
  await p.evaluate(()=>{ onElementClick(ELEMENTS[2],{shiftKey:true}); onElementClick(ELEMENTS[3],{shiftKey:true}); });
  const cmpBefore = await p.evaluate(()=>({compare:state.compare, active:document.getElementById('cp').classList.contains('active')}));
  await p.evaluate(()=>document.getElementById('compareBtn').click());
  const cmpAfter = await p.evaluate(()=>({compare:state.compare, active:document.getElementById('cp').classList.contains('active')}));
  console.log('compare before/after button click:', JSON.stringify(cmpBefore), JSON.stringify(cmpAfter));

  // 2. tools outputs
  await p.evaluate(()=>switchTab('tools'));
  const outs = await p.evaluate(()=>{
    const g=id=>document.getElementById(id).textContent.trim();
    return {formula:g('formulaOut'), sol:g('solOut'), gas:g('gasOut'), phase:g('phaseOut'), heat:g('heatOut'), act:g('actOut'), ph:g('phOut'), pct:g('pctOut'), unit:g('unitOut'), sel:g('selOut').slice(0,120), cell:g('cellOut')};
  });
  console.log(JSON.stringify(outs,null,1));
  await p.screenshot({path:'shot_tools.png', fullPage:false});

  // 3. temp unit F
  await p.evaluate(()=>switchTab('table'));
  await p.evaluate(()=>{document.getElementById('tempUnit').value='F';document.getElementById('tempUnit').dispatchEvent(new Event('change'));});
  const count = await p.evaluate(()=>document.getElementById('count').textContent);
  console.log('count after F change:', count);
  await p.evaluate(()=>switchTab('data'));
  const row = await p.evaluate(()=>document.querySelector('#dataTable tbody tr').textContent);
  console.log('data row (F selected):', row.slice(0,120));

  // 4. search
  await p.evaluate(()=>switchTab('table'));
  await p.evaluate(()=>{document.getElementById('search').value='mp>1500, tc>100';renderTable();});
  console.log('search count:', await p.evaluate(()=>document.getElementById('count').textContent));
  console.log('legend:', await p.evaluate(()=>document.getElementById('legend').textContent.trim()));
  await p.screenshot({path:'shot_table_search.png'});
  await b.close();
})();
