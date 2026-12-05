const puppeteer = require('puppeteer');
(async () => {
  const b = await puppeteer.launch({headless:'new', args:['--no-sandbox']});
  const p = await b.newPage();
  await p.setViewport({width:1400,height:1000});
  const errs = [];
  p.on('pageerror', e => errs.push('pageerror: '+e.message));
  p.on('console', m => { if(m.type()==='error') errs.push('console: '+m.text()); });
  await p.goto('file:///Users/mymac/tt/periodic-table.html', {waitUntil:'networkidle0'});
  const bad = await p.evaluate(() => {
    const out = [];
    const tabs = ['table','trends','chem','eng','phys','tools','data'];
    for(const t of tabs){ switchTab(t); }
    // scan every element's dossier
    for(const el of ELEMENTS){
      showDetail(el);
      const txt = document.getElementById('db').textContent;
      if(/NaN|undefined|Infinity/.test(txt)) out.push('dossier '+el.s+': '+(txt.match(/[^.]{0,80}(NaN|undefined|Infinity)[^.,]{0,40}/)||[''])[0]);
    }
    // tools with several inputs
    const sol = document.getElementById('solOut');
    for(const f of document.querySelectorAll('#tools-view input, #tools-view select')){ }
    return out;
  });
  console.log(bad.join('\n') || 'no NaN/undefined found in dossiers');
  console.log(errs.join('\n') || 'no js errors');
  await b.close();
})();
