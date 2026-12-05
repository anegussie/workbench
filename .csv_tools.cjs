const puppeteer = require('puppeteer');
(async () => {
  const b = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'] });
  const p = await b.newPage();
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto('file:///Users/mymac/tt/periodic-table.html', { waitUntil: 'domcontentloaded', timeout: 30000 });
  const csv = await p.evaluate(() => {
    const cols = DATA_COLS.concat(numProps());
    const uniq = [...new Set(cols)];
    const lines = [uniq.join(',')];
    for (const e of ELEMENTS) {
      lines.push(uniq.map(c => {
        let v = e[c];
        if (v === null || v === undefined) return '';
        if (Array.isArray(v)) v = v.join('; ');
        v = String(v).replace(/"/g, '""');
        return /[,\n]/.test(v) ? '"' + v + '"' : v;
      }).join(','));
    }
    return lines;
  });
  // strict CSV parse
  const parseRow = line => { const out=[]; let cur=''; let q=false; for(const ch of line){ if(q){ if(ch==='"') q=false; else cur+=ch; } else if(ch===('"')) q=true; else if(ch===','){out.push(cur);cur='';} else cur+=ch; } out.push(cur); return out; };
  const n = parseRow(csv[0]).length;
  const bad = [];
  csv.forEach((l,i)=>{ const c = parseRow(l).length; if(c!==n) bad.push([i+1,c]); });
  console.log('CSV columns', n, 'rows', csv.length, 'bad rows', bad.length);
  console.log('sample header tail:', csv[0].slice(-160));
  console.log('row 2:', csv[1].slice(0,220));

  const tools = await p.evaluate(() => {
    switchTab('tools');
    const outs = {};
    tools.formula = 'Fe2O3'; solutionReport(); outs.sol = document.getElementById('solOut').textContent.slice(0,180);
    tools.gasP = 101325; tools.gasT = 298.15; tools.gasV = 1; gasReport(); outs.gas = document.getElementById('gasOut').textContent.slice(0,180);
    tools.cellCat = 'Cu2+ + 2e- = Cu'; tools.cellAn = 'Zn2+ + 2e- = Zn'; cellReport(); outs.cell = document.getElementById('cellOut').textContent.slice(0,220);
    tools.alloy = 'Fe 60, Ni 40'; alloyReport(); outs.alloy = document.getElementById('alloyOut').textContent.slice(0,240);
    tools.wireEl = 'Cu'; tools.wireAwg = 14; wireReport(); outs.wire = document.getElementById('wireOut').textContent.slice(0,200);
    tools.vpEl = 'N'; tools.vpT = 70; vpReport(); outs.vp = document.getElementById('vpOut').textContent.slice(0,220);
    return outs;
  });
  console.log(JSON.stringify(tools, null, 1));
  console.log('errors:', errs);
  await b.close();
})().catch(e => console.error(e.message));
