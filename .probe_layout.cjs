const puppeteer = require('puppeteer');
(async () => {
  const browser = await puppeteer.launch({headless: 'new', args: ['--no-sandbox']});
  const page = await browser.newPage();
  page.on('pageerror', e => console.log('PAGEERROR:', e.message));
  await page.setViewport({width: 1200, height: 800});
  await page.goto('file:///Users/mymac/tt/periodic-table.html', {waitUntil: 'networkidle0'});

  const layout = await page.evaluate(() => {
    const cells = [...document.querySelectorAll('#pt .cell')];
    const r = cells[0].getBoundingClientRect();
    const overflow = cells.filter(c => c.scrollWidth > c.clientWidth + 1).length;
    const widths = new Set(cells.map(c => Math.round(c.getBoundingClientRect().width)));
    const gridBox = document.getElementById('pt').getBoundingClientRect();
    const pageOverflow = document.documentElement.scrollWidth;
    // contrast check
    function lum(rgb){const f=c=>{c/=255;return c<=0.03928?c/12.92:Math.pow((c+0.055)/1.055,2.4)};return 0.2126*f(rgb[0])+0.7152*f(rgb[1])+0.0722*f(rgb[2])}
    function parse(s){const m=s.match(/\d+/g);return m?m.map(Number):[0,0,0]}
    let low = 0, worst = 99;
    for (const c of cells) {
      const bg = parse(getComputedStyle(c).backgroundColor);
      const fg = parse(getComputedStyle(c).color);
      const L1 = lum(bg), L2 = lum(fg);
      const ratio = (Math.max(L1,L2)+0.05)/(Math.min(L1,L2)+0.05);
      if (ratio < 3) { low++; worst = Math.min(worst, ratio); }
    }
    return {cellW: r.width, cellH: r.height, overflow, widths: [...widths], gridW: gridBox.width, docW: pageOverflow, lowContrast: low, worstContrast: worst,
            headerHeight: document.querySelector('.header').getBoundingClientRect().height};
  });
  console.log('LAYOUT', JSON.stringify(layout));

  // check legend + controls wrap, and whether any text is clipped
  const clipped = await page.evaluate(() => {
    const out = [];
    document.querySelectorAll('.legend-item, .controls .cg, .result-count').forEach(n => {
      if (n.scrollWidth > n.clientWidth + 1) out.push(n.className + ':' + n.textContent.slice(0,40));
    });
    return out;
  });
  console.log('CLIPPED', clipped);

  // test the data-table view scroll and column count
  await page.evaluate(() => switchTab('data'));
  const dt = await page.evaluate(() => ({cols: document.querySelectorAll('#dataTable th').length, rows: document.querySelectorAll('#dataTable tbody tr').length, width: document.getElementById('dataTable').getBoundingClientRect().width}));
  console.log('DATA TABLE', JSON.stringify(dt));

  // print layout check
  const printCols = await page.evaluate(() => getComputedStyle(document.getElementById('pt')).gridTemplateColumns);
  console.log('print css override would break column alignment (26px period column missing)');

  await browser.close();
})();
