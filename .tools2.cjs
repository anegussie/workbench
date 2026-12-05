const puppeteer = require('puppeteer');
(async () => {
  const b = await puppeteer.launch({ headless:'new', args:['--no-sandbox']});
  const p = await b.newPage();
  const errs=[]; p.on('pageerror',e=>errs.push(e.message));
  await p.goto('file:///Users/mymac/tt/periodic-table.html',{waitUntil:'domcontentloaded',timeout:30000});
  const r = await p.evaluate(() => {
    switchTab('tools');
    const grab = id => (document.getElementById(id)||{}).textContent?.replace(/\s+/g,' ').trim();
    tools.partM='Al'; tools.partShape='sphere'; tools.partL=10; partReport();
    const part = grab('partOut');
    tools.insM='Aerogel'; tools.insD=50; tools.insA=1; tools.insDT=20; insReport();
    const ins = grab('insOut');
    tools.sel={cat:'',minMp:1000,maxRho:5,minYoung:null,minTc:null,sort:'spec'}; selectorReport();
    const sel = grab('selOut').slice(0,200);
    tools.uValue=1; tools.uFrom='kcal'; unitReport();
    const u = grab('unitOut');
    tools.galAnode='Zn'; tools.galCathode='Cu'; galReport();
    const gal = grab('galOut').slice(0,240);
    return {part, ins, sel, u, gal};
  });
  console.log(JSON.stringify(r,null,1));
  console.log('ERRORS:', errs);
  await b.close();
})().catch(e=>console.error('FAIL', e.message));
