const puppeteer = require('puppeteer');
(async () => {
  const b = await puppeteer.launch({headless:'new'});
  for(const w of [1920,1024,720,480]){
    const p = await b.newPage();
    await p.setViewport({width:w, height:900});
    await p.goto('file://'+__dirname+'/periodic-table.html', {waitUntil:'networkidle0'});
    for(const tab of ['trends','chem','eng','phys','tools','data']){
      const res = await p.evaluate(t => { switchTab(t);
        const vw = window.innerWidth; const bad = [];
        document.getElementById(t+'-view').querySelectorAll('*').forEach(el => {
          const r = el.getBoundingClientRect();
          if(r.right <= vw + 1) return;
          let clip = false, a = el.parentElement;
          while(a){ const o = getComputedStyle(a).overflowX; if(o === 'auto' || o === 'hidden'){ clip = true; break; } a = a.parentElement; }
          if(!clip) bad.push({tag: el.tagName, cls: el.className, right: Math.round(r.right), w: Math.round(r.width)});
        });
        const docScroll = document.documentElement.scrollWidth;
        return {bad: bad.slice(0,4), docScroll};
      }, tab);
      if(res.bad.length || res.docScroll > w+1) console.log(w, tab, JSON.stringify(res.bad), 'docScroll', res.docScroll);
    }
    await p.close();
  }
  await b.close();
})();
