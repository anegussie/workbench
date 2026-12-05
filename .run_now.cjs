const puppeteer = require('puppeteer');
(async () => {
  const b = await puppeteer.launch({ headless:'new', args:['--no-sandbox'] });
  const p = await b.newPage();
  await p.setViewport({width:1440, height:1000});
  await p.goto('file:///Users/mymac/tt/periodic-table.html', {waitUntil:'networkidle0'});
  await new Promise(r=>setTimeout(r,900));
  await p.screenshot({path:'.shot_table.png', fullPage:false});
  // detail
  await p.evaluate(()=>showDetail(BY_S.get('Fe')));
  await new Promise(r=>setTimeout(r,600));
  await p.screenshot({path:'.shot_detail.png'});
  // compare
  await p.evaluate(()=>{state.compare=[1,26,79,47]; renderCompare(); document.getElementById('cp').classList.add('active'); document.body.classList.add('comparing');});
  await new Promise(r=>setTimeout(r,500));
  await p.screenshot({path:'.shot_compare.png'});
  // trends
  await p.evaluate(()=>document.querySelector('.tab[data-tab="trends"]').click());
  await new Promise(r=>setTimeout(r,700));
  await p.screenshot({path:'.shot_trends.png', fullPage:true});
  // tools
  await p.evaluate(()=>document.querySelector('.tab[data-tab="tools"]').click());
  await new Promise(r=>setTimeout(r,700));
  await p.screenshot({path:'.shot_tools.png', fullPage:true});
  await b.close();
})();
