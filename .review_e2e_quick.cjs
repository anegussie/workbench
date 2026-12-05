const puppeteer = require('puppeteer');
(async () => {
  const b = await puppeteer.launch({args:['--no-sandbox']});
  const p = await b.newPage();
  const errs=[];
  p.on('pageerror', e=>errs.push('pageerror: '+e.message));
  p.on('console', m=>{ if(m.type()==='error') errs.push('console: '+m.text()); });
  await p.goto('file://'+process.cwd()+'/periodic-table.html', {waitUntil:'networkidle0'});

  const tabs = ['trends','chem','eng','mats','phys','tools','data'];
  for (const t of tabs) {
    await p.click(`.tab[data-tab="${t}"]`);
    const r = await p.evaluate(t=>{
      const v=document.getElementById(t+'-view');
      const txt=v.textContent;
      return {len:v.innerHTML.length, nan:(txt.match(/NaN|undefined|Infinity/g)||[]).slice(0,10), bad:(txt.match(/\{(.*?)\}/g)||[]).slice(0,5)};
    }, t);
    console.log('TAB', t, r.len, 'bad:', JSON.stringify(r.nan), JSON.stringify(r.bad));
  }

  // back to table, exercise interactions
  await p.click('.tab[data-tab="table"]');
  const probes = [
    ['mp>1500'], ['rho<5'], ['bandgap>1, ferromagnetic'], ['steel'], ['cas:7732-18-5'], ['xyzzy'], ['26'], ['temp>3000'], ['[Ar]3d6'], ['refractory']
  ];
  for (const [q] of probes) {
    await p.evaluate(q=>{ document.getElementById('search').value=q; document.getElementById('search').dispatchEvent(new Event('input')); }, q);
    const c = await p.evaluate(()=>document.getElementById('count').textContent);
    console.log('SEARCH', q, '->', c);
  }
  await p.evaluate(()=>{ document.getElementById('search').value=''; document.getElementById('search').dispatchEvent(new Event('input')); });

  // filters
  for (const f of ['radioactive','stable','liquid','synthetic','natural','transition','metalloid','gas']) {
    await p.evaluate(f=>{ document.getElementById('filter').value=f; document.getElementById('filter').dispatchEvent(new Event('change')); }, f);
    const c = await p.evaluate(()=>document.getElementById('count').textContent);
    console.log('FILTER', f, '->', c);
  }

  // cell values & colorBy extremes
  for (const v of ['risk','ppm','half_y','cost','mvol','tdiff','unpaired','ve','skin1k']) {
    await p.evaluate(v=>{ document.getElementById('cellValue').value=v; document.getElementById('cellValue').dispatchEvent(new Event('change')); }, v);
    const r = await p.evaluate(()=>{
      const cells=[...document.querySelectorAll('#pt .cell:not(.empty)')];
      const vals=cells.map(c=>{const x=c.querySelector('.val'); return x?x.textContent:'';});
      return {missing: vals.filter(v=>v==='').length, weird: vals.filter(v=>/NaN|undef|Infinity/.test(v)).slice(0,5), sample: vals.slice(0,6)};
    });
    console.log('CELLVAL', v, JSON.stringify(r));
  }

  // compare
  await p.evaluate(()=>{ document.getElementById('compareBtn').click(); });
  await p.evaluate(()=>{ document.querySelector('#pt .cell[data-z="3"]').click(); document.querySelector('#pt .cell[data-z="26"]').click(); });
  const cmp = await p.evaluate(()=>{ const t=document.getElementById('cc').textContent; return {len:t.length, nan:(t.match(/NaN|undefined/g)||[]).length}; });
  console.log('COMPARE', JSON.stringify(cmp));

  // detail for a few tricky elements: H, He, Og, Ac, La, Tc, U, Fr
  for (const z of [1,2,8,26,57,89,92,98,118,43,87,47]) {
    await p.evaluate(z=>{ document.querySelector('#pt .cell[data-z="'+z+'"]').click(); }, z);
    const r = await p.evaluate(()=>{
      const t=document.getElementById('db').textContent;
      return {len:t.length, bad:(t.match(/NaN|undefined|Infinity/g)||[]).slice(0,6), head:t.slice(0,120)};
    });
    console.log('DETAIL z='+z, JSON.stringify(r));
  }
  await p.evaluate(()=>document.getElementById('closeDetail').click());

  // export + share
  await p.evaluate(()=>{ try{ document.getElementById('exportBtn').click(); }catch(e){ console.log('export error', e.message); } });
  const csv = await p.evaluate(()=>{ return window.__csv_len || null; });
  const share = await p.evaluate(()=>{ document.getElementById('shareBtn').click(); return location.hash; });
  console.log('SHARE hash', share);

  console.log('ERRORS: '+ (errs.length? errs.join('\n'):'none'));
  await b.close();
})();
