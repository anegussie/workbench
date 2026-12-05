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
        let i = html.indexOf(tok);
        while (i >= 0) { bad.push(where + ' ' + tok + ': ' + html.slice(Math.max(0,i-70), i+30).replace(/\s+/g,' ').trim()); i = html.indexOf(tok, i+1); }
      }
    };
    for (const t of ['trends','chem','eng','phys','tools','data']) { switchTab(t); scan(document.getElementById(t+'-view').innerHTML, t); }
    switchTab('table');
    for (const el of ELEMENTS) { showDetail(el); scan(document.getElementById('db').innerHTML, el.s+' dossier'); }
    return bad.slice(0, 60);
  });
  console.log(res.length ? res.join('\n') : 'clean');
  await b.close();
})();
