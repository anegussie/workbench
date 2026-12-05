const puppeteer = require('puppeteer');
(async () => {
  const b = await puppeteer.launch({headless: 'new'});
  const p = await b.newPage();
  await p.goto('file:///Users/mymac/tt/periodic-table.html', {waitUntil: 'networkidle0'});

  const geo = () => p.evaluate(() => {
    const r = el => { const x = el.getBoundingClientRect(); return {l: Math.round(x.left), r: Math.round(x.right), t: Math.round(x.top), b: Math.round(x.bottom), w: Math.round(x.width), h: Math.round(x.height)}; };
    const cells = [...document.querySelectorAll('#pt .cell')];
    const cr = cells.map(c => c.getBoundingClientRect());
    const overlaps = [];
    for (let i = 0; i < cr.length; i++) for (let j = i + 1; j < cr.length; j++) {
      if (cr[i].right > cr[j].left + 0.5 && cr[j].right > cr[i].left + 0.5 && cr[i].bottom > cr[j].top + 0.5 && cr[j].bottom > cr[i].top + 0.5)
        overlaps.push([cells[i].dataset.z, cells[j].dataset.z]);
    }
    const out = {
      viewport: window.innerWidth,
      pt: r(document.getElementById('pt')),
      wrap: r(document.querySelector('.table-wrap')),
      cp: r(document.getElementById('cp')),
      cpVisible: document.getElementById('cp').classList.contains('active'),
      overlaps: overlaps.length,
      scrollOverflow: document.querySelector('.table-wrap').scrollWidth > document.querySelector('.table-wrap').clientWidth,
      headerRight: r(document.querySelector('.header')),
      cellW: cells[0].getBoundingClientRect().width,
      clippedText: cells.filter(c => { const el = c.querySelector('.name'); return el && el.textContent.length > 0 && el.scrollWidth > el.clientWidth + 1; }).map(c => c.dataset.z).slice(0, 10)
    };
    return out;
  });

  // no compare
  console.log('1280 plain:', JSON.stringify(await geo()));
  await p.evaluate(() => { state.compare = [26, 78, 79]; renderCompare(); document.body.classList.add('comparing'); positionCompare(); });
  const g = await geo();
  console.log('1280 comparing:', JSON.stringify(g));
  // does the compare panel overlap the table?
  const overlap = (g.cp.l < g.pt.r && g.cp.r > g.pt.l && g.cp.t < g.pt.b && g.cp.b > g.pt.t);
  console.log('panel/table overlap at 1280:', overlap);

  for (const w of [1440, 1270, 1000, 800, 620, 480, 360]) {
    await p.setViewport({width: w, height: 900});
    const gg = await geo();
    console.log('w=' + w, 'cell', gg.cellW, 'ptW', gg.pt.w, 'wrapW', gg.wrap.w, 'overflow', gg.scrollOverflow, 'overlaps', gg.overlaps, 'cp', gg.cp.w, 'clippedNames', gg.clippedText.length);
  }

  // tooltip geometry: does it stay inside viewport near edges?
  await p.setViewport({width: 1280, height: 900});
  await p.evaluate(() => { state.compare = []; renderCompare(); document.body.classList.remove('comparing'); switchTab('table'); });
  await p.hover('.cell[data-z="118"]');
  await new Promise(r => setTimeout(r, 250));
  const tt = await p.evaluate(() => { const t = document.getElementById('tt'); const r = t.getBoundingClientRect(); return {left: Math.round(r.left), right: Math.round(r.right), top: Math.round(r.top), bottom: Math.round(r.bottom), vw: window.innerWidth, vh: window.innerHeight}; });
  console.log('tooltip for Og (last cell):', JSON.stringify(tt));

  await p.hover('.cell[data-z="1"]');
  await new Promise(r => setTimeout(r, 250));
  console.log('tooltip for H (first cell):', JSON.stringify(await p.evaluate(() => { const r = document.getElementById('tt').getBoundingClientRect(); return {left: Math.round(r.left), top: Math.round(r.top)}; })));

  await b.close();
})();
