const puppeteer = require('puppeteer');
(async () => {
  const b = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'] });
  const p = await b.newPage();
  const errs=[]; p.on('pageerror',e=>errs.push(e.message));
  await p.goto('file:///Users/mymac/tt/periodic-table.html', { waitUntil: 'domcontentloaded', timeout: 30000 });
  const r = await p.evaluate(() => {
    switchTab('tools');
    const clean = s => String(s).replace(/\s+/g,' ').trim();
    const res = {};
    // galvanic Zn/Cu
    tools.galA='Zn'; tools.galB='Cu'; try{ galReport(); res.gal = clean(document.getElementById('galOut').textContent).slice(0,120);}catch(e){res.gal='ERR '+e.message;}
    // electrochemical cell Zn/Cu with Q and T
    tools.cellAn='Zn'; tools.cellCat='Cu'; tools.cellQ=1; tools.cellT=298; try{ cellReport(); res.cell = clean(document.getElementById('cellOut').textContent).slice(0,160);}catch(e){res.cell='ERR '+e.message;}
    // heat Al 100 g 25 C -> 500 C
    tools.heatEl='Al'; tools.heatMass=100; tools.heatT1=25; tools.heatT1Unit='C'; tools.heatT2=500; tools.heatT2Unit='C'; tools.heatPower=5000;
    try{ heatReport(); res.heat = clean(document.getElementById('heatOut').textContent).slice(0,140);}catch(e){res.heat='ERR '+e.message;}
    // phase Hg at 300 K, 1 atm
    tools.pEl='Hg'; tools.pT=300; tools.pTUnit='K'; tools.pP=1; tools.pPUnit='atm';
    try{ phaseReport(); res.phase = clean(document.getElementById('phaseOut').textContent).slice(0,160);}catch(e){res.phase='ERR '+e.message;}
    // vapor pressure water/H at 298
    if(typeof vpReport==='function'){ tools.vpEl='H'; tools.vpT=298; try{ vpReport(); res.vp = clean(document.getElementById('vpOut').textContent).slice(0,140);}catch(e){res.vp='ERR '+e.message;} }
    // wire Cu AWG 12, 10 m, 5 A
    tools.wEl='Cu'; tools.wAwg=12; tools.wLen=10; tools.wA=5;
    try{ wireReport(); res.wire = clean(document.getElementById('wireOut').textContent).slice(0,140);}catch(e){res.wire='ERR '+e.message;}
    // alloy
    tools.alloyIn='iron 60 nickel 40';
    try{ alloyReport(); res.alloy = clean(document.getElementById('alloyOut').textContent).slice(0,200);}catch(e){res.alloy='ERR '+e.message;}
    // insulation
    tools.insM='glass'; tools.insD=50; tools.insA=10; tools.insDT=30;
    try{ insReport(); res.ins = clean(document.getElementById('insOut').textContent).slice(0,140);}catch(e){res.ins='ERR '+e.message;}
    // radioactivity Co-60 1 g, 1 y
    tools.actIso='Co-60'; tools.actMass=1; tools.actTime=1; tools.actTimeUnit='years';
    try{ activityReport(); res.act = clean(document.getElementById('actOut').textContent).slice(0,140);}catch(e){res.act='ERR '+e.message;}
    // unit converter
    if(typeof unitReport==='function'){ try{ unitReport(); res.unit = clean(document.getElementById('unitOut') ? document.getElementById('unitOut').textContent : '').slice(0,120);}catch(e){res.unit='ERR '+e.message;} }
    // percentage / composition
    if(typeof pctReport==='function'){ try{ pctReport(); res.pct = clean(document.getElementById('pctOut').textContent).slice(0,120);}catch(e){res.pct='ERR '+e.message;} }
    return res;
  });
  Object.entries(r).forEach(([k,v]) => console.log(k.toUpperCase()+':', v));
  console.log('ERRORS:', errs);
  await b.close();
})().catch(e => console.error('FAIL', e.message));
