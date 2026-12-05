const puppeteer = require('puppeteer');
(async () => {
  const b = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'] });
  const p = await b.newPage();
  await p.goto('file:///Users/mymac/tt/periodic-table.html', { waitUntil: 'domcontentloaded', timeout: 30000 });
  const r = await p.evaluate(() => {
    const sup = ELEMENTS.filter(e => isNum(e.superconducting));
    return {
      superCount: sup.length,
      superList: sup.slice(0, 60).map(e => e.s + ':' + e.superconducting),
      soundC: BY_Z.get(6).sound,
      soundDiamond: ELEMENTS.filter(e => isNum(e.sound) && e.sound > 9000).map(e => e.s + ':' + e.sound),
      riskNulls: ELEMENTS.filter(e => !isNum(e.risk)).length,
      missingCrystal: ELEMENTS.filter(e => !e.cs).map(e => e.s),
      missingPearson: ELEMENTS.filter(e => !e.pearson).map(e => e.s).length,
      halfNoData: ELEMENTS.filter(e => !e.half && !e.stable).map(e => e.s).length
    };
  });
  console.log(JSON.stringify(r, null, 1).slice(0, 2500));
  await b.close();
})().catch(e => console.error(e.message));
