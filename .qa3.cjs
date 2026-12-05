const puppeteer = require('puppeteer');
(async () => {
  const b = await puppeteer.launch({headless:'new', args:['--no-sandbox']});
  const p = await b.newPage();
  const errs = [];
  p.on('console', m => { if(m.type()==='error'||m.type()==='warning') errs.push(m.text()); });
  p.on('pageerror', e => errs.push('PAGEERROR: '+e.message));
  await p.goto('file:///Users/mymac/tt/periodic-table.html', {waitUntil:'domcontentloaded'});
  await new Promise(r=>setTimeout(r,900));
  const res = await p.evaluate(() => {
    const bad = [];
    const scan = (html, where) => {
      for (const tok of ['undefined','NaN','Infinity']) {
        let i = html.indexOf(tok);
        while (i >= 0) { bad.push(where + ' | ' + tok + ': ' + html.slice(Math.max(0,i-70), i+30).replace(/\s+/g,' ').trim()); i = html.indexOf(tok, i+5); }
      }
    };
    for (const t of ['trends','chem','eng','phys','tools','data']) { switchTab(t); scan(document.getElementById(t+'-view').innerHTML, t); }
    switchTab('table');
    let dossierBad = 0;
    for (const el of ELEMENTS) { showDetail(el); const h=document.getElementById('db').innerHTML; if(h.includes('undefined')||h.includes('NaN')||h.includes('Infinity')) { dossierBad++; if(dossierBad<6) bad.push(el.s+' dossier: '+h.slice(0,200)); } }
    // interaction checks
    const out = {};
    out.count = document.getElementById('count').textContent;
    out.cells = document.querySelectorAll('#pt .cell').length;
    out.groupHeaders = document.querySelectorAll('.group-header').length;
    out.periodHeaders = document.querySelectorAll('.period-header').length;
    return {bad: bad.slice(0,60), dossierBad, ...out};
  });
  console.log(JSON.stringify(res, null, 1));
  console.log('ERRORS:', errs.join('\n'));
  await b.close();
})();
