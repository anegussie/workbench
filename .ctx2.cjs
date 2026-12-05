const puppeteer = require('puppeteer');
(async () => {
  const b = await puppeteer.launch({headless:'new', args:['--no-sandbox']});
  const p = await b.newPage();
  await p.goto('file://'+__dirname+'/periodic-table.html', {waitUntil:'networkidle0'});
  const ctx = await p.evaluate(() => {
    const out = [];
    const scan = (label, txt) => {
      const re = /NaN|undefined|Infinity/g;
      let m; while((m = re.exec(txt))){ out.push(JSON.stringify({label, idx:m.start, before: txt.slice(Math.max(0,m.start-80), m.start), after: txt.slice(m.start, m.start+30)})); }
    };
    for(const t of ['chem','data']){ switchTab(t); scan(t, document.getElementById(t+'-view').textContent); }
    showDetail(ELEMENTS.find(e=>e.s==='N')); scan('N', document.getElementById('db').textContent);
    return out.slice(0,10);
  });
  console.log(ctx.join('\n'));
  await b.close();
})();
