const puppeteer = require('puppeteer');
(async () => {
  const browser = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'] });
  const page = await browser.newPage();
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  await page.goto('file:///Users/mymac/tt/periodic-table.html', { waitUntil: 'networkidle0' });
  await page.evaluate(() => switchTab('data'));
  await new Promise(r => setTimeout(r, 300));

  for (const col of ['rho', 'mp', 'en', 'z', 'name', 'disc_year', 'susceptibility']) {
    const asc = await page.evaluate(c => { document.querySelector('#dataTable th[data-col="'+c+'"]').click(); return [...document.querySelectorAll('#dataTable tbody tr')].slice(0,3).map(tr=>tr.children[1].textContent.trim()); }, col);
    const desc = await page.evaluate(c => { document.querySelector('#dataTable th[data-col="'+c+'"]').click(); return [...document.querySelectorAll('#dataTable tbody tr')].slice(0,3).map(tr=>tr.children[1].textContent.trim()); }, col);
    console.log(col + ' asc:', asc.join(' | '), '| desc:', desc.join(' | '));
  }
  // CSV export: build it in-page and check header/row widths
  const csv = await page.evaluate(() => {
    const cols = DATA_COLS.concat(numProps());
    const uniq = [...new Set(cols)];
    const lines = [uniq.join(',')];
    for(const e of ELEMENTS){ lines.push(uniq.map(c => { let v=e[c]; if(v===null||v===undefined) return ''; if(Array.isArray(v)) v=v.join('; '); v=String(v).replace(/"/g,'""'); return /[,\n]/.test(v)?'"'+v+'"':v; }).join(',')); }
    const parsed = lines.map(l => l.split(',').length);
    return { headerCols: uniq.length, inconsistentRows: parsed.filter(n => n !== uniq.length).length, sample: lines[0].slice(0,200), emptyCols: uniq.filter(c => ELEMENTS.every(e => e[c] === undefined || e[c] === null)).length };
  });
  console.log('CSV:', JSON.stringify(csv));
  const filtered = await page.evaluate(() => { state.search='refractory'; renderTable(); renderData(); return { shown: ELEMENTS.filter(e=>matches(e,state.search)).length, rows: document.querySelectorAll('#dataTable tbody tr').length }; });
  console.log('search filtering in data tab:', JSON.stringify(filtered));
  console.log('errors:', errs);
  await browser.close();
})();
