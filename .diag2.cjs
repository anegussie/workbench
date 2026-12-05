const puppeteer = require('puppeteer');
(async () => {
  const b = await puppeteer.launch({headless:'new'});
  const p = await b.newPage();
  await p.setViewport({width:1920, height:1080});
  await p.goto('file://'+__dirname+'/periodic-table.html', {waitUntil:'networkidle0'});
  for(const tab of ['phys','tools','trends','chem','eng','data']){
    await p.evaluate(t => switchTab(t), tab);
    const info = await p.evaluate(() => {
      const out = [];
      document.querySelectorAll('table').forEach(t => {
        const parent = t.parentElement;
        const pr = parent.getBoundingClientRect(), tr = t.getBoundingClientRect();
        if(tr.width > pr.width - 4) out.push({title: (parent.querySelector('h4')||parent.querySelector('h3')||{}).textContent || parent.className, tw: Math.round(tr.width), pw: Math.round(pr.width), cols: t.querySelectorAll('th').length, wrapped: parent.className.includes('scroll-x')});
      });
      return out;
    });
    console.log(tab, info.map(x => `  ${x.tw} > ${x.pw} [${x.cols} cols, ${x.wrapped?'wrapped':'unwrapped'}] ${x.title.slice(0,40)}`).join('\n'));
  }
  await b.close();
})();
