const puppeteer = require('puppeteer');
(async () => {
  const b = await puppeteer.launch({headless:'new'});
  const p = await b.newPage();
  await p.setViewport({width:1920, height:1080});
  await p.goto('file://'+__dirname+'/periodic-table.html', {waitUntil:'networkidle0'});
  for(const tab of ['phys','tools','trends','chem','eng','data']){
    await p.evaluate(t => switchTab(t), tab);
    const info = await p.evaluate(() => {
      const vw = window.innerWidth, bad = [];
      document.querySelectorAll('#'+document.querySelector('.tab.active').dataset.tab+'-view *').forEach(el => {
        const r = el.getBoundingClientRect();
        if(r.right > vw + 1 && r.width > 0) bad.push({tag: el.tagName, cls: el.className, w: Math.round(r.width), right: Math.round(r.right), scrollParent: (el.parentElement && getComputedStyle(el.parentElement).overflowX)});
      });
      return bad.slice(0, 8);
    });
    console.log(tab, JSON.stringify(info));
  }
  await b.close();
})();
