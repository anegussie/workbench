const puppeteer = require('puppeteer');
(async () => {
  const b = await puppeteer.launch({headless: 'new'});
  const p = await b.newPage();
  await p.goto('file:///Users/mymac/tt/periodic-table.html', {waitUntil: 'networkidle0'});
  const hits = await p.evaluate(() => {
    const out = [];
    document.querySelectorAll('*').forEach(n => {
      if (n.children.length === 0 && n.textContent.trim() === 'null') {
        out.push({tag: n.tagName, id: n.id, parent: n.parentElement ? (n.parentElement.id || n.parentElement.tagName) : '', path: n.closest('.view') ? n.closest('.view').id : (n.closest('#pt') ? 'pt' : 'other')});
      }
    });
    return out;
  });
  console.log(JSON.stringify(hits, null, 1));

  // check mats table rows with null in E column
  await p.evaluate(() => switchTab('mats'));
  const rows = await p.evaluate(() => [...document.querySelectorAll('#matsTable tbody tr')].map(r => [...r.children].map(c => c.textContent).join(' | ')));
  console.log(rows.filter(r => r.includes('null')).join('\n'));
  console.log('total mat rows', rows.length);
  await b.close();
})();
