const puppeteer = require('puppeteer');
(async () => {
  const b = await puppeteer.launch({headless:'new', args:['--no-sandbox']});
  const p = await b.newPage();
  await p.setViewport({width:1440, height:1000});
  await p.goto('file://'+__dirname+'/periodic-table.html', {waitUntil:'networkidle0'});
  const ctx = await p.evaluate(() => {
    const out = [];
    const scan = (label, txt) => {
      const re = /NaN|undefined|Infinity/g;
      let m; while((m = re.exec(txt))){ out.push(label+': ...'+txt.slice(Math.max(0,m.start-60), m.start+40)+'...'); }
    };
    for(const t of ['chem','data','phys','eng','tools','trends']){ switchTab(t); scan(t, document.getElementById(t+'-view').textContent); }
    for(const el of ELEMENTS){ showDetail(el); scan(el.s, document.getElementById('db').textContent); }
    return out.slice(0, 20);
  });
  console.log(ctx.join('\n'));
  await b.close();
})();
