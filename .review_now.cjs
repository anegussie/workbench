const puppeteer = require('puppeteer');

(async () => {
  const b = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox', '--disable-gpu'] });
  const p = await b.newPage();
  const errs = [];
  p.on('pageerror', e => errs.push('PAGEERROR: ' + e.message));
  p.on('console', m => { if (m.type() === 'error') errs.push('CONSOLE: ' + m.text()); });
  await p.goto('file:///Users/mymac/tt/periodic-table.html', { waitUntil: 'networkidle0' });

  // 1. NaN sweep across all tabs and dossiers
  const sweep = await p.evaluate(() => {
    const rx = /(NaN|undefined|Infinity|null)/;
    const bad = [];
    for (const t of TABS) {
      switchTab(t);
      const txt = document.getElementById(t + '-view').textContent;
      let i = txt.search(rx);
      while (i >= 0 && bad.length < 40) { bad.push(t + ': ...' + txt.slice(Math.max(0, i - 60), i + 30).replace(/\s+/g, ' ') + '...'); i = txt.search(rx, i + 30); }
    }
    switchTab('table');
    for (let z = 1; z <= 118; z++) {
      showDetail(elByZ(z));
      const h = document.getElementById('db').textContent;
      const i = h.search(rx);
      if (i >= 0) bad.push(elByZ(z).s + ': ...' + h.slice(Math.max(0, i - 60), i + 30).replace(/\s+/g, ' ') + '...');
    }
    closeDetail();
    return bad;
  });
  console.log('NaN sweep:', sweep.length ? sweep.join('\n') : 'clean');

  // 2. grid / cell integrity
  const gridInfo = await p.evaluate(() => {
    const cells = [...document.querySelectorAll('#pt .cell')];
    const missing = [];
    for (let z = 1; z <= 118; z++) if (!document.querySelector('#pt [data-z="' + z + '"]')) missing.push(z);
    return { cells: cells.length, empty: document.querySelectorAll('.cell.empty').length, missing };
  });
  console.log('grid:', JSON.stringify(gridInfo));

  // 3. duplicate ids
  const ids = await p.evaluate(() => {
    const all = [...document.querySelectorAll('[id]')].map(e => e.id);
    const dup = [...new Set(all.filter((v, i) => all.indexOf(v) > i))];
    return { total: all.length, dup };
  });
  console.log('ids:', JSON.stringify(ids));

  // 4. overlap at widths with compare open
  await p.evaluate(() => { state.compare = [26, 79]; document.getElementById('cp').classList.add('active'); document.getElementById('compareBtn').classList.add('on'); positionCompare(); renderCompare(); });
  for (const w of [360, 480, 620, 720, 800, 900, 1000, 1100, 1200, 1270, 1290, 1440, 1600]) {
    await p.setViewport({ width: w, height: 900 });
    const r = await p.evaluate(() => {
      positionCompare();
      const pt = document.getElementById('pt').getBoundingClientRect();
      const cp = document.getElementById('cp').getBoundingClientRect();
      const ov = pt.right > cp.left && cp.right > pt.left && pt.bottom > cp.top && cp.bottom > pt.top;
      return { ptW: Math.round(pt.width), ptRight: Math.round(pt.right), cpLeft: Math.round(cp.left), cpTop: Math.round(cp.top), overlap: ov, overflowX: document.body.scrollWidth > window.innerWidth };
    });
    console.log('w=' + w, JSON.stringify(r));
  }

  // 5. search behaviour
  const qs = ['z 26', 'boiling below 300', 'bp < 300', 'atomic number 26', 'number 26', 'abundance 1000', 'gas', 'liquid at room temperature', 'stable', 'CAS 7440-41-6', 'helium', 'H', 'not metal', 'mp between 500 and 1500'];
  const res = await p.evaluate(qs => qs.map(q => { state.search = q; renderTable(); const m = ELEMENTS.filter(e => matches(e)); return [q, m.length, m.slice(0, 8).map(e => e.s).join(' ')]; }), qs);
  res.forEach(r => console.log(('[' + String(r[0]) + ']').padEnd(30), String(r[1]).padStart(4), r[2]));

  // 6. tooltips & hover geometry (text clipping inside cells)
  const clipped = await p.evaluate(() => {
    state.cellValue = 'rho'; renderTable();
    const out = [];
    for (const c of document.querySelectorAll('#pt .cell:not(.empty)')) {
      const el = c.querySelector('.val');
      if (!el) continue;
      if (el.scrollWidth > el.clientWidth + 1) out.push(c.dataset.z + ':' + el.textContent + ' sw=' + el.scrollWidth + ' cw=' + el.clientWidth);
    }
    state.cellValue = 'en'; renderTable();
    return out;
  });
  console.log('clipped cell values:', clipped.length ? clipped.join('; ') : 'none');

  // 7. dossier keyboard nav + focus return
  const nav = await p.evaluate(() => { showDetail(elByZ(118)); step(1); return document.querySelector('#dc h2').textContent; });
  console.log('step from Og (+1):', nav);
  await p.evaluate(() => { showDetail(elByZ(1)); step(-1); return document.querySelector('#dc h2').textContent; }).then(v => console.log('step from H (-1):', v));

  console.log('errors:', errs.length ? errs.slice(0, 10) : 'none');
  await b.close();
})().catch(e => console.error('ERR', e.stack));
