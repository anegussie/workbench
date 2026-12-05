const puppeteer = require('puppeteer');
(async () => {
  const b = await puppeteer.launch({headless: 'new'});

  async function fresh(url) {
    const p = await b.newPage();
    const errs = [];
    p.on('pageerror', e => errs.push('PAGEERROR: ' + e.message));
    p.on('console', m => { if (m.type() === 'error') errs.push('CONSOLE: ' + m.text()); });
    await p.goto(url, {waitUntil: 'networkidle0'});
    return {p, errs};
  }

  // hash restore, fresh page
  const {p, errs} = await fresh('file:///Users/mymac/tt/periodic-table.html#q=refractory&c=risk&cp=26-78&t=table&sel=26');
  const st = await p.evaluate(() => ({
    hash: location.hash,
    search: state.search, colorBy: state.colorBy, tab: state.tab, compare: state.compare,
    cpActive: document.getElementById('cp').classList.contains('active'),
    ccText: document.getElementById('cc').innerText.slice(0, 100),
    count: document.getElementById('count').textContent,
    selCells: document.querySelectorAll('#pt .cell.sel').length,
    detailOpen: document.getElementById('dp').classList.contains('active')
  }));
  console.log('hash restore:', JSON.stringify(st, null, 1));
  console.log('errors:', errs);

  // materials null cells, fresh
  const t2 = await fresh('file:///Users/mymac/tt/periodic-table.html?t=mats');
  const mnull = await t2.p.evaluate(() => [...document.querySelectorAll('#matsTable td')].filter(t => t.textContent.trim() === 'null').length);
  console.log('materials "null" cells:', mnull);
  const row = await t2.p.evaluate(() => [...document.querySelectorAll('#matsTable tbody tr')].slice(0,12).map(r => [...r.children].map(c => c.textContent).join(' | ')));
  row.forEach(r => console.log('  ', r));

  // scan every tab for literal undefined / null text (leaf nodes)
  const t3 = await fresh('file:///Users/mymac/tt/periodic-table.html');
  for (const tab of ['table','trends','chem','eng','mats','phys','tools','data']) {
    await t3.p.evaluate(t => switchTab(t), tab);
    const found = await t3.p.evaluate(() => {
      const out = [];
      document.querySelectorAll('.view, #pt, #cp, .legend, .detail-card').forEach(node => {
        node.querySelectorAll('td, th, li, p, span, div, b').forEach(n => {
          if (n.children.length === 0 && /(undefined|NaN|\bnull\b)/.test(n.textContent)) out.push(n.textContent.trim().slice(0, 80));
        });
      });
      return out;
    });
    if (found.length) console.log('literal placeholder text in ' + tab + ':', JSON.stringify(found.slice(0, 10)));
  }

  // detail card scan for every element: any "null"/"undefined" printed
  const badDetail = [];
  for (let z = 1; z <= 118; z++) {
    const res = await t3.p.evaluate(z => {
      showDetail(elByZ(z));
      const txt = document.getElementById('dp').innerText;
      return /(undefined|NaN|\bnull\b)/.test(txt) ? txt.match(/[^|]{0,40}(undefined|NaN|null)[^|]{0,40}/g) : null;
    }, z);
    if (res) badDetail.push(z + ': ' + res.join(' || ').slice(0, 120));
  }
  console.log('detail cards with literal null/undefined:', badDetail.length);
  badDetail.slice(0, 20).forEach(x => console.log('  ', x));

  await b.close();
})();
