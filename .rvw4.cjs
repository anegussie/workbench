const puppeteer = require('puppeteer');
(async () => {
  const b = await puppeteer.launch({headless:'new', args:['--no-sandbox']});
  const p = await b.newPage();
  await p.goto('file://' + __dirname + '/periodic-table.html', {waitUntil:'networkidle2'});
  const out = await p.evaluate(() => {
    const rows = ['Cu','Ag','Al','Fe','Na','Mg','Zn','W','Si','C','Ga','Pt','Au'];
    return rows.map(s => { const e = BY_S.get(s);
      return {s, ve: e.ve, ndens: e.ndens, edens: e.edens, fermi: e.fermi, plasma: e.plasma, unpaired: e.unpaired, mu: e.mu_eff, rion: e.rion, tdiff: e.tdiff, effus: e.effus, kalpha: e.kalpha, ka_a: e.kalpha_a, specact: e.specact, skin: e.skin1k, wfk: e.wfk, ratio: (e.tc/e.wfk)};
    });
  });
  console.table(out);
  await b.close();
})();
