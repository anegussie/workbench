const puppeteer = require('puppeteer');
(async () => {
  const browser = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'] });
  const page = await browser.newPage();
  page.on('pageerror', e => console.log('PAGEERROR', e.message));
  await page.goto('file:///Users/mymac/tt/periodic-table.html', { waitUntil: 'networkidle0' });
  await page.evaluate(() => switchTab('tools'));

  const out = id => page.evaluate(id => document.getElementById(id).textContent.replace(/\s+/g,' ').trim(), id);
  const run = async (fn) => { await page.evaluate(fn); await new Promise(r => setTimeout(r, 150)); };

  // heat: Cu 100 g, 20 -> 100 C
  await run(() => {
    const s=(id,v)=>{const n=document.getElementById(id);n.value=v;n.dispatchEvent(new Event(n.tagName==='SELECT'?'change':'input'));};
    s('heatEl','Cu'); s('heatMass','100'); s('heatT1','20'); s('heatT2','100'); s('heatPower','100');
    s('heatT1Unit','C'); s('heatT2Unit','C');
  });
  console.log('heat Cu:', await out('heatOut'));

  // galvanic cell: Zn anode / Cu cathode
  await run(() => {
    const cat=document.getElementById('cellCat'), an=document.getElementById('cellAn');
    const opt=(sel,txt)=>{ const o=[...sel.options].find(o=>o.textContent.includes(txt)); if(o){ sel.value=o.value; sel.dispatchEvent(new Event('change')); } };
    opt(cat,'Cu'); opt(an,'Zn');
  });
  console.log('cell Zn/Cu:', await out('cellOut'));

  // activity of 1 g C-14
  await run(() => {
    const s=(id,v)=>{const n=document.getElementById(id);n.value=v;n.dispatchEvent(new Event(n.tagName==='SELECT'?'change':'input'));};
    s('actIso','C-14'); s('actMass','1'); s('actTime','5700'); s('actTimeUnit','y');
  });
  console.log('activity C-14:', await out('actOut'));

  // vapor pressure of water at 100 C
  await run(() => {
    const s=(id,v)=>{const n=document.getElementById(id);n.value=v;n.dispatchEvent(new Event(n.tagName==='SELECT'?'change':'input'));};
    const opts=[...document.getElementById('vpEl').options];
    const h=opts.find(o=>o.value==='H'||o.textContent.includes('ydrogen'));
    if(h){ document.getElementById('vpEl').value=h.value; document.getElementById('vpEl').dispatchEvent(new Event('change')); }
    s('vpT','100'); s('vpTUnit','C');
  });
  console.log('vp H2O @100C:', await out('vpOut'));

  // wire: copper AWG12, 10 m, 20 A
  await run(() => {
    const s=(id,v)=>{const n=document.getElementById(id);n.value=v;n.dispatchEvent(new Event(n.tagName==='SELECT'?'change':'input'));};
    const el=document.getElementById('wireM');
    const cu=[...el.options].find(o=>/ Copper/i.test(o.textContent)); if(cu) el.value=cu.value; el.dispatchEvent(new Event('change'));
    s('wireAwg','12'); s('wireL','10'); s('wireI','20');
  });
  console.log('wire Cu AWG12:', await out('wireOut'));

  // insulation panel
  await run(() => {
    const s=(id,v)=>{const n=document.getElementById(id);n.value=v;n.dispatchEvent(new Event(n.tagName==='SELECT'?'change':'input'));};
    const el=document.getElementById('insM');
    const pe=[...el.options].find(o=>/polyethylene/i.test(o.textContent)); if(pe) el.value=pe.value; el.dispatchEvent(new Event('change'));
    s('insD','5'); s('insA','1'); s('insDT','50');
  });
  console.log('insulation:', await out('insOut'));

  // unit conversion 1 cal/g
  await run(() => {
    const s=(id,v)=>{const n=document.getElementById(id);n.value=v;n.dispatchEvent(new Event(n.tagName==='SELECT'?'change':'input'));};
    s('unitGroup','energy-dens'); s('unitVal','1'); s('unitFrom','cal/g');
  });
  console.log('unit 1 cal/g:', await out('unitOut'));

  // phase of Fe at 1800 K, 1 atm
  await run(() => {
    const s=(id,v)=>{const n=document.getElementById(id);n.value=v;n.dispatchEvent(new Event(n.tagName==='SELECT'?'change':'input'));};
    s('phaseEl','Fe'); s('phaseT','1800'); s('phaseTUnit','K'); s('phaseP','1'); s('phasePUnit','atm');
  });
  console.log('phase Fe 1800K:', await out('phaseOut'));

  // part mass Al 100x50x2 mm
  await run(() => {
    const s=(id,v)=>{const n=document.getElementById(id);n.value=v;n.dispatchEvent(new Event(n.tagName==='SELECT'?'change':'input'));};
    s('partM','Al'); s('pL','100'); s('pW','50'); s('pT','2');
  });
  console.log('part Al:', await out('partOut'));

  // alloy rule of mixtures
  await run(() => { const n=document.getElementById('alloyIn'); n.value='Cu 88 Sn 12'; n.dispatchEvent(new Event('input')); });
  console.log('alloy:', await out('alloyOut'));

  // photon energy calc (goal/sc?)
  await run(() => { const n=document.getElementById('scLambda'); if(n){ n.value='500'; n.dispatchEvent(new Event('input')); } });
  const scId = await page.evaluate(() => [...document.querySelectorAll('#tools-view .out')].length);
  console.log('tool output blocks rendered:', scId);

  await browser.close();
})();
