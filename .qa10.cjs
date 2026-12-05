const puppeteer = require('puppeteer');

(async () => {
  const browser = await puppeteer.launch({headless:'new', args:['--no-sandbox']});
  const page = await browser.newPage();
  await page.setViewport({width:1600, height:1000});
  const errors = [];
  page.on('console', m => { if(m.type()==='error') errors.push(m.text()); });
  page.on('error', e => errors.push('page error: '+e.message));
  await page.goto('file:///Users/mymac/tt/periodic-table.html', {waitUntil:'networkidle0'});

  const bad = t => /NaN|undefined|Infinity|\[object/.test(t);

  // 1. every tab
  const tabs = await page.evaluate(() => [...document.querySelectorAll('.tab')].map(t=>t.dataset.tab));
  for(const tab of tabs){
    const viewId = tab === 'table' ? 'pt' : tab+'-view';
    await page.click('.tab[data-tab="'+tab+'"]');
    const info = await page.evaluate(id => {
      const v = document.getElementById(id);
      return {text: v.innerText, len: v.innerText.length};
    }, viewId);
    const hits = bad(info.text);
    console.log('TAB', tab, 'chars', info.len, hits ? '*** BAD TEXT ***' : 'ok');
    if(hits) console.log(info.text.split('\n').filter(l=>bad(l)).slice(0,10).join('\n'));
    const bb = await page.evaluate(id => {
      const el = document.getElementById(id);
      const r = el.getBoundingClientRect();
      const wide = [...el.querySelectorAll('table, .mini-pt')].map(x=>x.getBoundingClientRect().width);
      return {w:r.width, h:r.height, maxTable: Math.max(...wide, 0)};
    }, viewId);
    console.log('   view box', bb);
  }

  // 2. tools: run every report with defaults and with edge inputs
  await page.click('.tab[data-tab="tools"]');
  const toolOut = await page.evaluate(() => {
    const ids = ['formulaOut','solOut','gasOut','phaseOut','heatOut','actOut','phOut','pctOut','unitOut','cellOut','selOut'];
    return ids.map(id => [id, document.getElementById(id) ? document.getElementById(id).innerText : 'MISSING']);
  });
  for(const [id, txt] of toolOut){
    const short = txt.replace(/\n/g,' | ').slice(0,160);
    console.log('TOOL', id, bad(txt) ? '*** BAD ***' : '', short);
  }

  // edge cases
  const edge = await page.evaluate(() => {
    const res = {};
    const set = (id,v) => { const el=document.getElementById(id); el.value=v; el.dispatchEvent(new Event('input')); };
    set('gasMass', 0); set('gasT', -5); set('gasP', 0);
    res.gasBad = document.getElementById('gasOut').innerText;
    set('gasT', 300); set('gasP', 1); set('gasMass', 18);
    res.gasOk = document.getElementById('gasOut').innerText.slice(0,120);
    set('phaseT', 100000); set('phaseP', 1);
    res.phaseExtreme = document.getElementById('phaseOut').innerText.slice(0,200);
    set('heatT2', 100000); set('heatMass', 1e9);
    res.heatExtreme = document.getElementById('heatOut').innerText.slice(0,200);
    set('phC', 0); set('phBase', 0);
    res.phZero = document.getElementById('phOut').innerText.slice(0,120);
    set('pctIn', 'Fe 70.0, O 30.0');
    res.pct = document.getElementById('pctOut').innerText.slice(0,120);
    set('formulaIn', 'C6H12O6');
    res.formula = document.getElementById('formulaOut').innerText.slice(0,120);
    return res;
  });
  for(const [k,v] of Object.entries(edge)) console.log('EDGE', k, bad(v)?'*** BAD ***':'', v.replace(/\n/g,' | '));

  // 3. detail modal for a handful of elements
  await page.click('.tab[data-tab="table"]');
  for(const z of [1, 8, 26, 79, 92, 118, 61, 43]){
    await page.evaluate(z => { const c=document.querySelector('.cell[data-z="'+z+'"]'); c.click(); }, z);
    const d = await page.evaluate(() => ({t: document.getElementById('db').innerText, ov: document.getElementById('dc').getBoundingClientRect().width}));
    console.log('DETAIL z='+z, bad(d.t) ? '*** BAD ***' : 'ok', d.t.split('\n')[0], 'dc width', d.ov);
    if(bad(d.t)) console.log(d.t.split('\n').filter(l=>bad(l)).slice(0,6).join('\n'));
  }

  // 4. compare panel
  await page.evaluate(() => { [3,26,79,82].forEach(z=>onElementClick(ELEMENTS.find(e=>e.z===z), true)); });
  const cpBox = await page.evaluate(() => {
    const cp = document.getElementById('cp'), r = cp.getBoundingClientRect();
    const mini = cp.querySelector('.mini-pt'); const mr = mini ? mini.getBoundingClientRect() : null;
    return {cp:{x:r.x,y:r.y,w:r.width,h:r.height}, mini: mr?{w:mr.width,h:mr.height,x:mr.x}:null};
  });
  console.log('COMPARE', cpBox);
  await page.screenshot({path:'shot_compare.png'});

  // 5. keyboard
  await page.keyboard.press('ArrowRight');
  const sel = await page.evaluate(() => state.selected);
  console.log('after ArrowRight selected =', sel);

  // 6. colorby / cellvalue sweep
  const sweep = await page.evaluate(() => {
    const out = [];
    document.querySelectorAll('#colorBy option').forEach(o => {
      state.colorBy = o.value; renderLegend(); renderTable();
      const cells = [...document.querySelectorAll('.cell')];
      out.push([o.value, cells.filter(c=>!c.style.background || c.style.background.includes('undefined')).length]);
    });
    document.querySelectorAll('#cellValue option').forEach(o => {
      state.cellValue = o.value; renderTable();
      const bad = [...document.querySelectorAll('.cell .val')].filter(v => bad2(v.textContent)).length;
      out.push(['cell:'+o.value, bad]);
    });
    function bad2(s){ return /NaN|undefined|Infinity|\[object/.test(s); }
    return out;
  });
  console.log('SWEEP', sweep);

  await browser.close();
  console.log('console errors:', errors.length, errors.slice(0,10));
})();
