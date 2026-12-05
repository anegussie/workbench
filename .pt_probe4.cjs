const puppeteer = require('puppeteer-core');
(async () => {
  const b = await puppeteer.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:'new',args:['--no-sandbox']});
  const p = await b.newPage();
  await p.goto('file:///Users/mymac/tt/periodic-table.html',{waitUntil:'networkidle0'});
  const out = await p.evaluate(()=>{
    const pick = ['Fe','Na','Cl','O','Cu','Al','Cr','Mn','W','Hg','U','Pu','Si','C','N'];
    return pick.map(s=>{const e=ELEMENTS.find(x=>x.s===s);
      return {s, rion:e.rion, q:e.rion_q, mu:e.mu_eff, kalpha:e.kalpha, plasma:e.plasma, skin:e.skin1k, rws:e.rws, effus:e.effus, ve:e.ve, unpaired:e.unpaired, nneu:e.nneu, ions:ION_RADII[s]};});
  });
  console.log(JSON.stringify(out,null,1));
  await b.close();
})();
