const puppeteer = require('puppeteer');
(async () => {
  const b = await puppeteer.launch({headless:'new', args:['--no-sandbox']});
  const p = await b.newPage();
  await p.setViewport({width:1440, height:900});
  const errs = [];
  p.on('console', m => { if(m.type()==='error') errs.push(m.text()); });
  await p.goto('file:///Users/mymac/tt/periodic-table.html', {waitUntil:'networkidle0'});

  const reset = () => p.evaluate(() => { state.filter=''; state.search=''; renderTable(); });

  // filters
  const filters = await p.evaluate(() => [...document.querySelectorAll('#filter option')].map(o=>o.value));
  for(const f of filters){
    await reset();
    const n = await p.evaluate(f => { state.filter=f; renderTable();
      return [document.querySelectorAll('.cell:not(.dim)').length, document.getElementById('count').textContent]; }, f);
    console.log('filter', JSON.stringify(f), '->', n.join(' / '));
  }

  // searches
  const queries = ['mp>1500','density<5','bandgap>1, ferromagnetic','iron','Cu','z=29','refractory','liquid','CAS 54144-19-3','steel','half-life>1000','mohs>7','gas, density<2','tc>400'];
  for(const q of queries){
    await reset();
    const n = await p.evaluate(q => { state.search=q; renderTable();
      return [document.querySelectorAll('.cell.match').length, [...document.querySelectorAll('.cell.match')].slice(0,6).map(c=>c.querySelector('.sym').textContent).join(',')]; }, q);
    console.log('search', JSON.stringify(q), '->', n[0], n[1]);
  }

  // halogen colouring check
  const cats = await p.evaluate(() => {
    const c={}; ELEMENTS.forEach(e=>c[e.cat]=(c[e.cat]||0)+1); return c;
  });
  console.log('categories:', cats);

  // compare panel geometry
  await reset();
  await p.evaluate(() => [3,26,79].forEach(z => onElementClick(ELEMENTS.find(e=>e.z===z), {shiftKey:true})));
  const cmp = await p.evaluate(() => {
    const cp=document.getElementById('cp'), r=cp.getBoundingClientRect();
    const tbl=document.getElementById('pt').getBoundingClientRect();
    return {top:r.top, bottom:Math.round(r.bottom), right:Math.round(r.right), overlapsTable: r.right > tbl.right && r.bottom > tbl.top, rows: cp.querySelectorAll('.ct tr').length};
  });
  console.log('compare panel:', cmp);

  // temp units affect compare + data + trends
  await p.evaluate(() => { state.tempUnit='F'; renderTable(); renderCompare(); });
  const t = await p.evaluate(() => document.getElementById('cc').innerText.split('\n').filter(l=>/Melting|Boiling/.test(l)));
  console.log('temp F compare rows:', t);
  await p.evaluate(() => { state.tempUnit='K'; });

  // detail dossier spot checks
  for(const z of [1,26,79,98,118,80,9,17]){
    const d = await p.evaluate(z => { showDetail(ELEMENTS.find(e=>e.z===z)); return document.getElementById('db').innerText; }, z);
    const bad = d.split('\n').filter(l => /NaN|undefined|Infinity|\[object| - \n/.test(l));
    console.log('z='+z, bad.length ? 'SUSPECT: '+bad.slice(0,3).join(' | ') : 'ok');
  }

  console.log('console errors:', errs);
  await b.close();
})();
