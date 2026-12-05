const puppeteer = require('puppeteer-core');
(async () => {
  const browser = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new', args: ['--no-sandbox','--hide-scrollbars'] });
  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 900 });
  await page.goto('file:///Users/mymac/tt/periodic-table.html', { waitUntil: 'networkidle0' });
  const audit = await page.evaluate(() => {
    const out = { overflow: [], smallText: [], contrastIssues: [] };
    for (const cell of document.querySelectorAll('.cell')) {
      const cr = cell.getBoundingClientRect();
      for (const span of cell.querySelectorAll('span')) {
        const r = span.getBoundingClientRect();
        if (r.right > cr.right + 0.5 || r.left < cr.left - 0.5 || r.bottom > cr.bottom + 0.5) {
          out.overflow.push({ sym: cell.querySelector('.sym').textContent, span: span.className || span.textContent, w: +r.width.toFixed(1), cw: +cr.width.toFixed(1) });
        }
      }
      const bg = cell.style.background;
      const m = bg.match(/(\d+),\s*(\d+),\s*(\d+)/);
      if (m) {
        const lum = 0.2126*+m[1] + 0.7152*+m[2] + 0.0722*+m[3];
        const col = cell.style.color;
        const cm = col.match(/(\d+),\s*(\d+),\s*(\d+)/);
        if (cm) {
          const tlum = 0.2126*+cm[1] + 0.7152*+cm[2] + 0.0722*+cm[3];
          const ratio = (Math.max(lum, tlum) + 0.05) / (Math.min(lum, tlum) + 0.05);
          if (ratio < 3.5) out.contrastIssues.push({ sym: cell.querySelector('.sym').textContent, ratio: +ratio.toFixed(2), bg, color: col });
        }
      }
    }
    return out;
  });
  console.log(JSON.stringify(audit, null, 1));
  // colour-by property sweep: make sure every property renders a gradient
  const sweep = await page.evaluate(() => {
    const bad = [];
    for (const opt of document.getElementById('colorBy').options) {
      document.getElementById('colorBy').value = opt.value;
      document.getElementById('colorBy').dispatchEvent(new Event('change'));
      const set = new Set([...document.querySelectorAll('.cell')].map(c => c.style.background));
      if (set.size < 2) bad.push(opt.value + ' (only ' + set.size + ' colours)');
    }
    return bad;
  });
  console.log('FLAT COLOUR SCALES:', sweep.length ? sweep : 'none');
  await browser.close();
})();
