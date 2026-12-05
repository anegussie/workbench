const puppeteer = require('puppeteer');
(async () => {
  const b = await puppeteer.launch({headless:'new', args:['--no-sandbox']});
  const p = await b.newPage();
  await p.goto('file://'+__dirname+'/periodic-table.html', {waitUntil:'networkidle0'});
  const r = await p.evaluate(() => {
    const cols = [...new Set(DATA_COLS.concat(numProps()))];
    const lines = [cols.join(',')];
    for(const e of ELEMENTS) lines.push(cols.map(c => { let v = e[c]; if(v===null||v===undefined) return ''; if(Array.isArray(v)) v=v.join('; '); v=String(v).replace(/"/g,'""'); return /[,\n]/.test(v)?'"'+v+'"':v; }).join(','));
    const counts = lines.map(l => (l.match(/"[^"]*"|[^,]+/g)||[]).length);
    return {header: counts[0], distinct: [...new Set(counts.slice(1))], rows: lines.length-1,
      example: lines.slice(1).filter(l => (l.match(/"[^"]*"|[^,]+/g)||[]).length !== counts[0]).slice(0,2)};
  });
  console.log(JSON.stringify(r).slice(0, 800));
  await b.close();
})();
