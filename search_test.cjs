const puppeteer = require('/Users/mymac/node_modules/puppeteer');
(async () => {
  const b = await puppeteer.launch({args:['--no-sandbox']});
  const p = await b.newPage();
  const errs=[]; p.on('pageerror', e=>errs.push(e.message));
  await p.goto('file:///Users/mymac/tt/periodic-table.html', {waitUntil:'networkidle0'});
  const res = await p.evaluate(() => {
    const cases = [
      ['gas',11],['liquid',4],['solid',103],['metal',103],['nonmetal',6],['metalloid',7],['halogen',7],['noble gas',7],
      ['alkali metal',6],['alkaline earth',6],['transition metal',38],['lanthanide',15],['actinide',15],['rare earth',30],
      ['ferromagnetic',4],['paramagnetic',52],['diamagnetic',37],['superconductor',57],['bcc',null],['fcc',null],['hcp',null],
      ['stable',null],['radioactive',null],['synthetic',24],['natural',94],
      ['mp>1000',null],['density<2',null],['abundance>1000',null],['curie>100',null],['hardness>8',null],
      ['group 17',null],['period 4',null],['block f',null],['cas 7440-42-8',1],['cas:51-10-1',null],
      ['iron',1],['Fe',1],['26',1],['z=26',1],['steel',null],['magnet',null],['toxic',null],['refractory',null],
      ['work function',null],['aluminium',1],['sulphur',1],['caesium',1],['heavy metal',null],['liquid metal',null],
      ['high melting point',null],['best conductor',null],['NdNd',null]
    ];
    const out = [];
    for (const [q, expected] of cases) {
      state.search = q;
      const n = ELEMENTS.filter(e => matches(e)).length;
      out.push({q, n, expected});
    }
    state.search = '';
    return {out, counts: {metal: ELEMENTS.filter(e=>['alkali','alkaline','transition','post-transition','lanthanide','actinide'].includes(e.cat)).length}};
  });
  res.out.forEach(r => console.log((r.q+' ').padEnd(22), r.n, r.expected!==null ? '(expect '+r.expected+')' : ''));
  console.log('errs', errs);
  await b.close();
})();
