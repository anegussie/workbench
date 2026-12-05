const puppeteer = require('puppeteer');
(async () => {
  const b = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'] });
  const p = await b.newPage();
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  for (const w of [360, 480, 700, 900, 1100, 1280, 1440, 1920]) {
    await p.setViewport({ width: w, height: 900 });
    await p.goto('file:///Users/mymac/tt/periodic-table.html', { waitUntil: 'domcontentloaded', timeout: 30000 });
    const r = await p.evaluate(() => {
      const docW = document.documentElement.scrollWidth;
      const vp = window.innerWidth;
      const overflow = docW - vp;
      const ids = ['search', 'filter', 'colorBy', 'cellValue', 'tempUnit', 'unitsSys', 'presets', 'savedChips', 'legend', 'iBar', 'count'];
      const missing = ids.filter(id => !document.getElementById(id));
      const clipped = [];
      document.querySelectorAll('.controls, .chips, #legend, .table-wrap, .cell').forEach(n => {
        if (n.scrollWidth > n.clientWidth + 2) clipped.push((n.id || n.className) + ':' + n.scrollWidth + '>' + n.clientWidth);
      });
      const cellW = (document.querySelector('.cell') ? document.querySelector('.cell').getBoundingClientRect().width : 0).toFixed(1);
      return { overflow, missing, clipped: clipped.slice(0, 6), cellW };
    });
    console.log(w, JSON.stringify(r));
  }
  // compare panel geometry at wide viewport
  await p.setViewport({ width: 1400, height: 900 });
  await p.goto('file:///Users/mymac/tt/periodic-table.html', { waitUntil: 'domcontentloaded', timeout: 30000 });
  const cmp = await p.evaluate(() => {
    [26, 79].forEach(z => document.querySelector('.cell[data-z="' + z + '"]').dispatchEvent(new MouseEvent('click', { shiftKey: true, bubbles: true })));
    const cp = document.getElementById('cp'), bar = document.querySelector('.controls'), pt = document.getElementById('pt');
    const a = cp.getBoundingClientRect(), c = bar.getBoundingClientRect(), d = pt.getBoundingClientRect();
    const overlap = !(a.right < c.left || a.left > c.right || a.bottom < c.top || a.top > c.bottom);
    return { cp: [a.left.toFixed(0), a.right.toFixed(0), a.top.toFixed(0), a.bottom.toFixed(0)], bar: [c.left.toFixed(0), c.right.toFixed(0)], table: [d.left.toFixed(0), d.right.toFixed(0)], overlap, offscreen: a.right > window.innerWidth || a.left < 0 };
  });
  console.log('compare:', JSON.stringify(cmp));
  console.log('errors:', errs);
  await b.close();
})().catch(e => console.error(e.message));
