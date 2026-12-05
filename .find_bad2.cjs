const puppeteer = require('puppeteer');
(async () => {
  const b = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'] });
  const p = await b.newPage();
  await p.goto('file:///Users/mymac/tt/periodic-table.html', { waitUntil: 'networkidle0' });
  await new Promise(r => setTimeout(r, 400));
  const hits = await p.evaluate(() => {
    document.querySelector('.tab[data-tab="chem"]').click();
    const out = [];
    document.querySelectorAll('#chem-view table').forEach((tb, i) => {
      tb.querySelectorAll('td,th').forEach(td => { if (/NaN|undefined/.test(td.textContent)) out.push('chem tbl '+i+': '+td.textContent.slice(0,60)); });
    });
    document.querySelector('.tab[data-tab="data"]').click();
    document.getElementById('dataTable').querySelectorAll('td').forEach(td => { if (/NaN|undefined/.test(td.textContent)) out.push('data cell: ' + td.textContent.slice(0,80)); });
    ['eng','mats','phys','tools'].forEach(v => document.querySelectorAll('#'+v+'-view td').forEach(td => { if (/NaN|undefined/.test(td.textContent)) out.push(v+' cell: ' + td.textContent.slice(0,60)); }));
    return out.slice(0, 25);
  });
  console.log(hits.length ? hits.join('\n') : 'no bad cells');
  await b.close();
})();
