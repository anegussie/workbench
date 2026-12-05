const puppeteer = require('/Users/mymac/node_modules/puppeteer');
(async () => {
  const b = await puppeteer.launch({headless: 'new', args: ['--no-sandbox']});
  const p = await b.newPage();
  const errs = [];
  p.on('pageerror', e => errs.push('pageerror: ' + e.message));
  await p.goto('file:///Users/mymac/tt/periodic-table.html', {waitUntil: 'networkidle0'});

  const dbg = await p.evaluate(() => {
    const out = {};
    for (const q of ['conductors', 'liquid at room temperature', 'insulators', 'superconductors',
                     'wiring', 'magnets', 'alloys', 'ceramics', 'glass', 'battery materials']) {
      const {conds, words} = parseQuery(q);
      out[q] = {conds, words, n: ELEMENTS.filter(matches).length};
    }
    return out;
  });
  console.log('--- parseQuery diagnostics (state.search not set, so n uses current state) ---');
  Object.entries(dbg).forEach(([q, v]) => console.log(JSON.stringify({q, conds: v.conds, words: v.words, n: v.n})));

  /* use the real UI path: type into the search box and read the result count */
  const uiResults = await p.evaluate(async () => {
    const qs = ['wire', 'conductors', 'insulator', 'liquid at room temperature', 'glass',
               'ceramic', 'alloys', 'battery', 'well recycled', 'radioactive', 'heavy metal',
               'strong', 'recyclable', 'semiconductor', 'natural=true', 'cas 7440-46-2'];
    const box = document.getElementById('search');
    const res = [];
    for (const q of qs) {
      box.value = q;
      box.dispatchEvent(new Event('input'));
      const shown = document.querySelectorAll('.cell:not(.dim)').length;
      res.push([q, state.search, shown, document.getElementById('count').textContent.trim()]);
    }
    box.value = ''; box.dispatchEvent(new Event('input'));
    return res;
  });
  console.log('--- search box behaviour ---');
  uiResults.forEach(([q, st, shown, cnt]) => console.log(('  "' + q + '"').padEnd(34) + '-> ' + String(shown).padStart(4) + ' cells  (count text: ' + cnt + ')'));

  /* locate every NaN/undefined that actually reaches the page */
  const bad = await p.evaluate(() => {
    const found = [];
    for (const t of TABS) {
      switchTab(t);
      const txt = document.getElementById(t + '-view').textContent;
      let m;
      const re = /NaN|undefined/g;
      while ((m = re.exec(txt)) !== null) found.push('tab ' + t + ': ...' + txt.slice(Math.max(0, m.index - 40), m.index + 30) + '...');
    }
    for (let z = 1; z <= 118; z++) {
      showDetail(elByZ(z));
      const txt = document.getElementById('db').textContent;
      let m; const re = /NaN|undefined/g;
      while ((m = re.exec(txt)) !== null) found.push('dossier Z=' + z + ': ...' + txt.slice(Math.max(0, m.index - 45), m.index + 25) + '...');
      closeDetail();
    }
    return found;
  });
  console.log('--- NaN/undefined leaks (' + bad.length + ') ---');
  bad.forEach(x => console.log('  ' + x));
  console.log('errors:', errs.length ? errs.join('; ') : 'none');
  await b.close();
})();
