const puppeteer = require('puppeteer');
(async () => {
  const b = await puppeteer.launch({headless:'new', args:['--no-sandbox']});
  const p = await b.newPage();
  await p.goto('file:///Users/mymac/tt/periodic-table.html', {waitUntil:'networkidle0'});
  const tabs = ['trends','chem','eng','mats','phys','tools','data'];
  for(const t of tabs){
    await p.evaluate(tab => document.querySelector('.tab[data-tab="'+tab+'"]').click(), t);
    await new Promise(r => setTimeout(r, 600));
    const bad = await p.evaluate(() => {
      const out = [];
      document.querySelectorAll('.tab-view table').forEach(table => {
        const th = table.querySelectorAll('thead th').length;
        if(!th) return;
        let max = 0, min = 1e9;
        table.querySelectorAll('tbody tr').forEach(r => { const n = r.children.length; max = Math.max(max,n); min = Math.min(min,n); });
        if(max !== th || min !== max) out.push((table.id||table.className)+' header='+th+' rows min='+min+' max='+max);
      });
      return out;
    });
    if(bad.length) console.log('TAB '+t+': '+bad.join(' | '));
    else console.log('TAB '+t+': all tables consistent');
  }
  // duplicate select options
  const dupOpts = await p.evaluate(() => Array.from(document.querySelectorAll('select')).map(s => {
    const seen = {}; let d = [];
    Array.from(s.options).forEach(o => { if(seen[o.value]) d.push(o.value); seen[o.value]=1; });
    return s.id+': '+d.join(',');
  }).filter(x => !x.endsWith(': ')));
  console.log('duplicate options:', dupOpts);
  // data table sort behavior
  await p.evaluate(() => document.querySelector('.tab[data-tab="data"]').click());
  await new Promise(r=>setTimeout(r,300));
  const firstSort = await p.evaluate(() => Array.from(document.querySelectorAll('#dataTable tbody tr')).slice(0,3).map(r=>r.children[0].textContent));
  await p.evaluate(() => document.querySelector('#dataTable th[data-col="rho"]').click());
  await new Promise(r=>setTimeout(r,300));
  const after1 = await p.evaluate(() => Array.from(document.querySelectorAll('#dataTable tbody tr')).slice(0,4).map(r=>r.children[0].textContent+'|'+r.children[29].textContent));
  await p.evaluate(() => document.querySelector('#dataTable th[data-col="rho"]').click());
  await new Promise(r=>setTimeout(r,300));
  const after2 = await p.evaluate(() => Array.from(document.querySelectorAll('#dataTable tbody tr')).slice(0,4).map(r=>r.children[0].textContent+'|'+r.children[29].textContent));
  console.log('data sort rho asc:', after1);
  console.log('data sort rho desc:', after2);
  await b.close();
})();
