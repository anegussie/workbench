const puppeteer = require('/Users/mymac/node_modules/puppeteer');
(async () => {
  const b = await puppeteer.launch({args:['--no-sandbox']});
  const p = await b.newPage();
  const errs=[]; p.on('pageerror',e=>errs.push(e.message));
  await p.goto('file:///Users/mymac/tt/periodic-table.html', {waitUntil:'networkidle0'});
  // shift-click four cells
  const syms = ['Fe','Cu','W','C'];
  for (const s of syms) {
    const sel = await p.evaluate(s => '.cell[data-s="'+s+'"]', s);
    const handle = await p.evaluateHandle((s)=>document.querySelector('.cell[data-s="'+s+'"]'), s);
    await handle.click({shift:true});
  }
  const cmp = await p.evaluate(() => ({compare: state.compare, text: (document.getElementById('compare')||{textContent:''}).textContent.slice(0,300)}));
  console.log('compare state:', cmp.compare);
  console.log('panel snippet:', cmp.text.slice(0,200));
  const csv = await p.evaluate(() => {
    const rows = exportRows ? exportRows() : null;
    return 'n/a';
  }).catch(()=>{});
  // capture CSV by calling the internal builder used by exportCSV
  const csvText = await p.evaluate(() => {
    const cols = DATA_COLS || null;
    if (!cols) return 'no DATA_COLS';
    let out = cols.map(c => (typeof c==='string'?c:c[0]||c.label)).join(',') + '\n';
    out += ELEMENTS.map(e => cols.map(c => { const k = typeof c==='string'?c:c[0]; const v=e[k]; return v==null?'':String(v).replace(/,/g,';').replace('"',''); }).join(',')).join('\n');
    return out.split('\n').slice(0,3);
  });
  console.log('csv head:', csvText);
  console.log('errors:', errs);
  await b.close();
})();
