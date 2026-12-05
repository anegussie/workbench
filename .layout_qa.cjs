const puppeteer = require('puppeteer');
(async () => {
  const browser = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'] });
  for (const w of [420, 640, 800, 1000, 1200, 1440, 1920]) {
    const page = await browser.newPage();
    await page.setViewport({ width: w, height: 900 });
    await page.goto('file:///Users/mymac/tt/periodic-table.html', { waitUntil: 'networkidle0' });
    await page.evaluate(() => { state.compare = [26, 79, 8]; document.getElementById('cp').classList.add('active'); document.getElementById('compareBtn').classList.add('on'); positionCompare(); renderCompare(); });
    await new Promise(r => setTimeout(r, 400));
    const r = await page.evaluate(() => {
      const cp = document.getElementById('cp'), grid = document.querySelector('.grid'), hdr = document.querySelector('.controls');
      const cr = cp.getBoundingClientRect(), gr = grid ? grid.getBoundingClientRect() : null, hr = hdr.getBoundingClientRect();
      return {
        cpRect: { l: Math.round(cr.left), r: Math.round(cr.right), t: Math.round(cr.top), b: Math.round(cr.bottom) },
        gridRect: gr ? { l: Math.round(gr.left), r: Math.round(gr.right), t: Math.round(gr.top), b: Math.round(gr.bottom) } : null,
        overlapGrid: gr ? (cr.right > gr.left && cr.left < gr.right && cr.bottom > gr.top && cr.top < gr.bottom) : false,
        cpOverflowsViewport: cr.right > window.innerWidth || cr.left < 0,
        bodyOverflowX: document.body.scrollWidth - window.innerWidth,
        cellW: parseFloat(getComputedStyle(document.querySelector('.cell')).width)
      };
    });
    console.log(w + 'px:', JSON.stringify(r));
    await page.screenshot({ path: '/Users/mymac/tt/.qa_cmp_' + w + '.png' });
    // dossier at this width
    await page.evaluate(() => showDetail(BY_Z.get(79)));
    await new Promise(r => setTimeout(r, 300));
    const dp = await page.evaluate(() => {
      const d = document.getElementById('dc').getBoundingClientRect();
      return { left: Math.round(d.left), right: Math.round(d.right), top: Math.round(d.top), bottom: Math.round(d.bottom), overflows: d.right > window.innerWidth || d.left < 0, innerScroll: document.getElementById('db').scrollHeight > document.getElementById('db').clientHeight };
    });
    console.log('   dossier @' + w + ':', JSON.stringify(dp));
    await page.close();
  }
  await browser.close();
})();
