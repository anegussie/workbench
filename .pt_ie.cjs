const puppeteer = require('puppeteer');
(async () => {
  const b = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', args: ['--no-sandbox'] });
  const p = await b.newPage();
  p.on('console', m => { if (m.type() === 'error') console.log('CONSOLE ERR', m.text()); });
  await p.goto('file:///Users/mymac/tt/periodic-table.html', { waitUntil: 'networkidle0' });
  for (const s of ['Na', 'Fe', 'O', 'H', 'La']) {
    const r = await p.evaluate(sym => {
      const el = ELEMENTS.find(e => e.s === sym);
      const svg = iePlot(el);
      document.getElementById('db').innerHTML = svg;
      const n = document.querySelector('#db svg');
      return { svgLen: svg.length, hint: (document.querySelector('#db .hint') || {}).textContent, w: n ? n.getBoundingClientRect().width : 0, rects: document.querySelectorAll('#db svg rect').length };
    }, s);
    console.log(s, r);
  }
  await p.evaluate(() => showDetail(ELEMENTS.find(e => e.s === 'Fe')));
  const modal = await p.evaluate(() => {
    const db = document.getElementById('db');
    return { sections: [...db.querySelectorAll('.ds h3, .qr-section h4')].map(x => x.textContent), rows: db.querySelectorAll('.di').length, svgs: db.querySelectorAll('svg').length };
  });
  console.log('Fe modal:', JSON.stringify(modal));
  await b.close();
})();
