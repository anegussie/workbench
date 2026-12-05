const puppeteer = require('puppeteer');
(async () => {
  const b = await puppeteer.launch({headless:'new', args:['--no-sandbox']});
  const p = await b.newPage();
  await p.goto('file:///Users/mymac/tt/periodic-table.html', {waitUntil:'domcontentloaded'});
  await new Promise(r=>setTimeout(r,800));
  const res = await p.evaluate(() => {
    const bad = [];
    const scan = (html, where) => {
      for (const tok of ['undefined','NaN','Infinity']) {
        const idx = html.indexOf(tok);
        if (idx >= 0) bad.push(where + ' contains ' + tok + ': ..."' + html.slice(Math.max(0,idx-60), idx+40).replace(/</g,'<').trim() + '"');
      }
    };
    // tabs
    for (const t of ['trends','chem','eng','phys','tools','data']) {
      switchTab(t);
      scan(document.getElementById(t+'-view').innerHTML, t+' tab');
    }
    switchTab('table');
    // dossiers
    const dossierBad = [];
    for (let z = 1; z <= 118; z++) {
      showDetail(z);
      const h = document.getElementById('db').innerHTML;
      for (const tok of ['undefined','NaN','Infinity']) {
        if (h.includes(tok)) {
          const i = h.indexOf(tok);
          dossierBad.push(ELEMENTS[z-1].s + ' dossier has ' + tok + ' near: ' + h.slice(Math.max(0,i-45), i+25).replace(/\s+/g,' ').trim());
        }
      }
    }
    return {tabBad: bad.slice(0,40), dossierBad: dossierBad.slice(0,60), dossierCount: dossierBad.length};
  });
  console.log(JSON.stringify(res, null, 1));
  await b.close();
})();
