const puppeteer = require('puppeteer');
(async () => {
  const browser = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'] });
  const page = await browser.newPage();
  page.on('pageerror', e => console.log('PAGEERROR', e.message));
  await page.goto('file:///Users/mymac/tt/periodic-table.html', { waitUntil: 'networkidle0' });
  await page.evaluate(() => switchTab('tools'));
  await new Promise(r => setTimeout(r, 800));

  // grab every calculator card's rendered output text
  const cards = await page.evaluate(() => [...document.querySelectorAll('.calc, .tool, .calc-card')].map(c => ({
    title: c.querySelector('h2,h3,.ct,legend,strong,b') ? c.querySelector('h2,h3,.ct,legend,strong,b').textContent.trim() : '',
    text: c.textContent.replace(/\s+/g, ' ').slice(0, 420)
  })));
  console.log('cards found:', cards.length);
  cards.slice(0, 20).forEach(c => console.log('\n## ' + c.title + '\n' + c.text));
  await browser.close();
})();
