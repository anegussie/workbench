const puppeteer = require('puppeteer');
(async () => {
  const b = await puppeteer.launch({headless:'new', args:['--no-sandbox']});
  const p = await b.newPage();
  await p.setViewport({width:1400,height:1000});
  await p.goto('file:///Users/mymac/tt/periodic-table.html', {waitUntil:'networkidle0'});
  await p.evaluate(()=>{ state.search='mp>1500, tc>100'; renderTable(); });
  console.log('count:', await p.evaluate(()=>document.getElementById('count').textContent));
  await p.screenshot({path:'shot_search.png'});
  // colour by a numeric prop
  await p.evaluate(()=>{ document.getElementById('colorBy').value='tc'; renderTable(); });
  await p.screenshot({path:'shot_colorby.png'});
  // detail modal
  await p.evaluate(()=>{ state.search=''; renderTable(); showDetail(ELEMENTS.find(e=>e.s==='Fe')); });
  await p.screenshot({path:'shot_detail.png'});
  await p.evaluate(()=>closeDetail());
  // trends
  await p.evaluate(()=>switchTab('trends'));
  await p.screenshot({path:'shot_trends.png'});
  // print CSS check
  const cols = await p.evaluate(()=>{ const el=document.getElementById('pt'); return getComputedStyle(el).gridTemplateColumns; });
  console.log('grid cols:', cols);
  await b.close();
})();
