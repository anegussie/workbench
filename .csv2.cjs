const puppeteer = require('puppeteer');
function parseLine(l){ const out=[]; let i=0; while(i<l.length){ if(l[i]==='"'){ let j=i+1; while(l[j]!=='"') j++; out.push(l.slice(i+1,j)); i=j+1; if(l[i]===',') i++; } else { let j=i; while(j<l.length && l[j]!==',') j++; out.push(l.slice(i,j)); i=j; if(i<l.length) i++; } } return out; }
(async () => {
  const b = await puppeteer.launch({headless:'new', args:['--no-sandbox']});
  const p = await b.newPage();
  await p.goto('file://'+__dirname+'/periodic-table.html', {waitUntil:'networkidle0'});
  const r = await p.evaluate(() => {
    const cols = [...new Set(DATA_COLS.concat(numProps()))];
    const lines = [cols.join(',')];
    for(const e of ELEMENTS) lines.push(cols.map(c => { let v = e[c]; if(v===null||v===undefined) return ''; if(Array.isArray(v)) v=v.join('; '); v=String(v).replace(/"/g,'""'); return /[,\n]/.test(v)?'"'+v+'"':v; }).join(','));
    return lines;
  });
  const counts = r.map(parseLine).map(a => a.length);
  console.log('header fields', counts[0], 'distinct row counts', [...new Set(counts.slice(1))]);
  console.log('sample row 0 fields:', parseLine(r[0]).slice(0,5).join('|'));
  await b.close();
})();
