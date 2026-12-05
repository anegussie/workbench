const puppeteer = require('puppeteer');
(async () => {
  const b = await puppeteer.launch({headless:'new', args:['--no-sandbox']});
  const p = await b.newPage();
  await p.goto('file:///Users/mymac/tt/periodic-table.html', {waitUntil:'networkidle0'});
  const bad = [];
  for(const tab of ['table','trends','chem','eng','phys','tools','data']){
    await p.evaluate(t => switchTab(t), tab);
    const hits = await p.evaluate(t => {
      const txt = document.getElementById(t === 'table' ? 'pt' : t + '-view').innerText;
      return txt.split('\n').filter(l => /NaN|undefined|Infinity|\bnull\b|\[\[|,,/.test(l)).slice(0,10);
    }, tab);
    if(hits.length) bad.push([tab, hits]);
  }
  // every element dossier
  const dossierBad = await p.evaluate(() => {
    const out = [];
    for(const el of ELEMENTS){
      showDetail(el);
      const t = document.getElementById('dc').innerText;
      if(/NaN|undefined|Infinity|\bnull\b/.test(t)) out.push(el.s + ': ' + t.split('\n').filter(l=>/NaN|undefined|Infinity|null/.test(l)).slice(0,3).join(' | '));
    }
    return out;
  });
  console.log('tab hits:', JSON.stringify(bad, null, 1));
  console.log('dossier issues:', dossierBad.length ? dossierBad : 'none');

  // every trend property renders
  const trendBad = await p.evaluate(() => {
    const out = [];
    switchTab('trends');
    for(const prop of numProps()){
      state.trendProp = prop; renderTrends();
      const t = document.getElementById('trends-view').innerText;
      if(/NaN|undefined|Infinity/.test(t)) out.push(prop + ': ' + t.split('\n').filter(l=>/NaN|undefined|Infinity/.test(l))[0]);
    }
    return out;
  });
  console.log('trend issues:', trendBad.length ? trendBad : 'none');

  // colour-by sweep
  const colorBad = await p.evaluate(() => {
    const out = [];
    switchTab('table');
    for(const k of ['category', ...numProps()]){
      state.colorBy = k; renderTable();
      if(/NaN|undefined/.test(document.getElementById('legend').innerText)) out.push(k);
    }
    return out;
  });
  console.log('colour-by issues:', colorBad.length ? colorBad : 'none');
  await b.close();
})();
