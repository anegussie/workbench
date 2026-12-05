const puppeteer = require('puppeteer');
(async () => {
  const b = await puppeteer.launch({ headless:'new', args:['--no-sandbox']});
  const p = await b.newPage();
  await p.goto('file:///Users/mymac/tt/periodic-table.html',{waitUntil:'domcontentloaded',timeout:30000});
  const r = await p.evaluate(() => {
    const out = {};
    for(const s of ['Fe','Cs','At','Fr','He','Og']){
      const el = ELEMENTS.find(e=>e.s===s);
      const cell = document.querySelector('.cell[data-z="'+el.z+'"]');
      const sumEl = cell && cell.querySelector('.sum, .blurb, .sub');
      out[s] = {html: cell ? (cell.querySelector('.sum')||{}).outerHTML : null, text: cell ? cell.textContent.replace(/\s+/g,' ').trim() : null};
    }
    return out;
  });
  console.log(JSON.stringify(r,null,1));
  await b.close();
})().catch(e=>console.error('FAIL', e.message));
