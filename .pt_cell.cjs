const puppeteer = require('puppeteer');
(async () => {
  const b = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', args: ['--no-sandbox'] });
  const p = await b.newPage();
  await p.goto('file:///Users/mymac/tt/periodic-table.html', { waitUntil: 'networkidle0' });
  await p.evaluate(() => document.querySelector('[data-tab=tools]').click());
  await p.waitForSelector('#cellOut');
  const out = await p.evaluate(() => {
    const r = [];
    document.querySelectorAll('.chip[data-cat]').forEach(c => {
      c.click();
      r.push(c.textContent + ' -> ' + document.getElementById('cellOut').textContent.replace(/\s+/g, ' ').slice(0, 230));
    });
    document.getElementById('cellQ').value = 1000; cellReport();
    r.push('Nernst Q=1000 -> ' + document.getElementById('cellOut').textContent.replace(/\s+/g, ' ').slice(0, 300));
    document.getElementById('cellQ').value = 1;
    const sel = document.getElementById('cellCat');
    return { r, options: sel.options.length, first: sel.options[0].textContent, cardW: document.getElementById('cellCat').closest('.calc').scrollWidth };
  });
  out.r.forEach(x => console.log(x));
  console.log('options', out.options, '| first:', out.first, '| cardW', out.cardW);
  await b.close();
})();
