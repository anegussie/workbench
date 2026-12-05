const puppeteer = require('puppeteer');
(async () => {
  const b = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'] });
  const p = await b.newPage();
  const errs = [];
  p.on('pageerror', e => errs.push(e.message));
  p.on('console', m => { if (m.type() === 'error') errs.push('console.error: ' + m.text()); });
  await p.setViewport({ width: 1400, height: 900 });
  await p.goto('file://' + __dirname + '/periodic-table.html', { waitUntil: 'networkidle0' });

  // find literal NaN / undefined / [object Object] occurrences in rendered views
  for (const t of ['table', 'trends', 'chem', 'eng', 'mats', 'phys', 'tools', 'data']) {
    await p.evaluate(t => document.querySelector(`[data-tab="${t}"]`).click(), t);
    const hits = await p.evaluate(t => {
      const v = document.getElementById(t + '-view');
      const out = [];
      v.querySelectorAll('*').forEach(n => {
        if (n.children.length === 0) {
          const tx = n.textContent;
          if (/NaN|undefined|\[object Object\]/.test(tx)) out.push(tx.slice(0, 120));
        }
      });
      return out.slice(0, 25);
    }, t);
    console.log('TAB ' + t + ': ' + hits.length + ' suspicious leaf nodes');
    hits.forEach(h => console.log('   ' + h));
  }

  // tool calculator: exercise every tool
  const tools = await p.evaluate(() => {
    document.querySelector('[data-tab="tools"]').click();
    return [...document.querySelectorAll('#tools-view input, #tools-view select')].map(i => ({ id: i.id, type: i.type, val: i.value }));
  });
  console.log('\nTOOLS inputs: ' + tools.length);
  console.log(tools.slice(0, 60).map(t => t.id + '=' + t.val).join(' | '));

  // compare flow
  await p.evaluate(() => document.querySelector('[data-tab="table"]').click());
  await p.evaluate(() => {
    onElementClick(elByZ(26), {}); onElementClick(elByZ(8), {}); toggleCompare();
  });
  const cmp = await p.evaluate(() => ({ text: document.getElementById('cc').textContent.length, bad: /undefined|NaN/.test(document.getElementById('cc').textContent) }));
  console.log('\ncompare: ' + JSON.stringify(cmp));

  // URL hash round trip
  const hash = await p.evaluate(() => {
    document.getElementById('colorBy').value = 'bp';
    document.getElementById('cellValue').value = 'mp';
    document.getElementById('filter').value = 'metal';
    document.getElementById('search').value = 'carbon';
    updateHash();
    return location.hash;
  });
  console.log('hash: ' + hash);
  const restored = await p.evaluate(h => {
    location.hash = h; restoreHash();
    return { colorBy: document.getElementById('colorBy').value, cellValue: document.getElementById('cellValue').value, filter: document.getElementById('filter').value, search: document.getElementById('search').value };
  }, hash);
  console.log('restored: ' + JSON.stringify(restored));

  // export CSV
  const csv = await p.evaluate(() => {
    const r = typeof exportCSV === 'function' ? 'exportCSV exists' : 'no exportCSV fn';
    return r;
  });
  console.log('export: ' + csv);

  // keyboard nav
  await p.evaluate(() => { document.querySelector('[data-tab="table"]').click(); elByZ(26); });
  const kb = await p.evaluate(() => {
    const results = [];
    document.getElementById('search').value = '';
    document.getElementById('search').dispatchEvent(new Event('input'));
    // simulate arrow keys
    window.dispatchEvent(new KeyboardEvent('keydown', { key: '/' }));
    results.push('slash focus: ' + (document.activeElement && document.activeElement.id));
    return results;
  });
  console.log('keyboard: ' + kb.join(', '));

  // localStorage
  const ls = await p.evaluate(() => ({ saved: localStorage.getItem('pt_saved') || null, keys: Object.keys(localStorage) }));
  console.log('localStorage: ' + JSON.stringify(ls));

  console.log('\nERRORS: ' + (errs.length ? errs.join('\n') : 'none'));
  await b.close();
})();
