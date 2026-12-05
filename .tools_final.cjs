const puppeteer = require('puppeteer');
(async () => {
  const b = await puppeteer.launch({ headless:'new', args:['--no-sandbox']});
  const p = await b.newPage();
  const errs=[]; p.on('pageerror',e=>errs.push(e.message));
  await p.goto('file:///Users/mymac/tt/periodic-table.html',{waitUntil:'domcontentloaded',timeout:30000});
  const r = await p.evaluate(() => {
    switchTab('tools');
    const grab = id => (document.getElementById(id)||{}).textContent?.replace(/\s+/g,' ').trim();
    // part report: sphere dia 10 mm of aluminium (rho 2.702)
    tools.partM='Al'; tools.partShape='sphere'; tools.partL=10; partReport();
    const part = grab('partOut');
    // wire report: Cu AWG 12 (2.053 mm dia), 10 m, 5 A
    tools.wireM='Cu'; tools.wireAwg=12; tools.wireL=10; tools.wireI=5; wireReport();
    const wire = grab('wireOut');
    // insulation: polyurethane 50 mm, 1 m2, 20 K delta
    tools.insM='polyurethane'; tools.insD=50; tools.insA=1; tools.insDT=20; insReport();
    const ins = grab('insOut');
    // gas: 1 mol at 298 K, 1 atm
    tools.gasP=101325; tools.gasT=298.15; tools.gasN=1; gasReport();
    const gas = grab('gasOut');
    // activity: Co-60 1 g
    tools.actIso='Co-60'; tools.actM=1; activityReport();
    const act = grab('actOut');
    // selector: what has mp above 1000 and density below 5?
    tools.sel = {cat:'', mpMin:1000, rhoMax:5, temp:298}; selectorReport();
    const sel = grab('selOut');
    return {part, wire, ins, gas, act, sel: sel.slice(0,300)};
  });
  console.log(JSON.stringify(r,null,1));
  console.log('ERRORS:', errs);
  await b.close();
})().catch(e=>console.error('FAIL', e.message));
