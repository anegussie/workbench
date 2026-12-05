const puppeteer = require('puppeteer');
(async () => {
  const browser = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'] });
  const page = await browser.newPage();
  page.on('pageerror', e => console.log('PAGEERROR', e.message));
  await page.goto('file:///Users/mymac/tt/periodic-table.html', { waitUntil: 'networkidle0' });
  await page.evaluate(() => switchTab('trends'));
  await new Promise(r => setTimeout(r, 500));

  const info = await page.evaluate(() => ({
    propSelect: [...document.querySelectorAll('#trendProp option')].map(o => o.value).slice(0, 40),
    modeButtons: [...document.querySelectorAll('.view button, .view .chip')].map(b => b.textContent.trim()).slice(0, 12),
    barCount: document.querySelectorAll('.bt .bf').length,
    sampleText: document.querySelector('.view').textContent.replace(/\s+/g, ' ').slice(0, 600)
  }));
  console.log('trends:', JSON.stringify(info, null, 1).slice(0, 1200));

  // choose a wide-range property (resistivity) and confirm sensible spread
  await page.evaluate(() => {
    const sel = document.getElementById('trendProp') || document.querySelector('[id*="trend"]');
    if (sel) { sel.value = 'res'; sel.dispatchEvent(new Event('change')); }
    renderTrends();
  });
  await new Promise(r => setTimeout(r, 400));
  const bars = await page.evaluate(() => {
    const bf = [...document.querySelectorAll('.bt .bf')];
    const w = bf.map(b => parseFloat(b.style.width)).filter(x => !isNaN(x));
    return { count: w.length, min: Math.min(...w), max: Math.max(...w), allZero: w.every(x => x < 1), label: document.querySelector('.view h2,h3,h4') && document.querySelector('.view h2,h3,h4').textContent };
  });
  console.log('resistivity trend bars:', JSON.stringify(bars));

  // C-F conversion in trend axis labels
  await page.evaluate(() => { document.getElementById('tempUnit').value = 'C'; document.getElementById('tempUnit').dispatchEvent(new Event('change')); renderTrends(); });
  await new Promise(r => setTimeout(r, 400));
  console.log('after temp unit C:', await page.evaluate(() => document.querySelector('.view').textContent.replace(/\s+/g,' ').slice(0, 300)));

  await browser.close();
})();
