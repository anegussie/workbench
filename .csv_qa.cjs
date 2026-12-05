const puppeteer = require('puppeteer');
(async () => {
  const b = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'] });
  const p = await b.newPage();
  await p.goto('file:///Users/mymac/tt/periodic-table.html', { waitUntil: 'networkidle0' });
  const r = await p.evaluate(() => {
    const cols = [...new Set(DATA_COLS.concat(numProps()))];
    const lines = [cols.join(',')];
    for(const e of ELEMENTS) lines.push(cols.map(c => { let v=e[c]; if(v===null||v===undefined) return ''; if(Array.isArray(v)) v=v.join('; '); v=String(v).replace(/"/g,'""'); return /[,\n]/.test(v)?'"'+v+'"':v; }).join(','));
    const bad = lines.filter(l => l.split(',').length !== cols.length).length;
    const emptyCols = cols.filter(c => ELEMENTS.every(e => e[c] === undefined || e[c] === null));
    return { cols: cols.length, badRows: bad, header: lines[0], sample: lines[1].slice(0,300), emptyCols };
  });
  console.log(JSON.stringify(r, null, 1));
  await b.close();
})();
