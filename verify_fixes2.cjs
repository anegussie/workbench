const puppeteer = require('/Users/mymac/node_modules/puppeteer');
(async () => {
  const b = await puppeteer.launch({headless: 'new', args: ['--no-sandbox']});
  const p = await b.newPage();
  const errs = [];
  p.on('pageerror', e => errs.push('pageerror: ' + e.message));
  p.on('console', m => { if (m.type() === 'error') errs.push('console: ' + m.text()); });
  await p.goto('file:///Users/mymac/tt/periodic-table.html', {waitUntil: 'networkidle0'});

  /* 1. every preset chip must return at least one element */
  const presetResults = await p.evaluate(() => {
    const out = [];
    for (const ch of document.querySelectorAll('#presets .chip')) {
      const q = ch.dataset.q;
      const prev = state.search;
      const {conds, words} = parseQuery(q);
      const hit = ELEMENTS.filter(el => {
        if (state.filter) { /* ignore filter here */ }
        for (const [k, o, v] of conds) if (!evalCond(el, k, o, v)) return false;
        for (const txt of words) {
          const flag = WORD_FLAGS[txt];
          if (flag) { if (!flag(el)) return false; continue; }
          const hay = searchHaystack(el);
          if (txt.length <= 3) {
            const re = new RegExp('\\b' + txt + '\\b');
            if (el.s.toLowerCase() !== txt && !el.n.toLowerCase().startsWith(txt) && !re.test(hay)) return false;
          } else if (!hay.includes(txt)) { if (!hay.includes(stemOf(txt))) return false; }
        }
        return true;
      });
      out.push([ch.textContent, q, hit.length, hit.slice(0, 6).map(e => e.s).join(',')]);
      state.search = prev;
    }
    return out;
  });
  console.log('--- presets ---');
  let zeroPresets = 0;
  presetResults.forEach(([label, q, n, ex]) => {
    if (n === 0) { zeroPresets++; console.log('  ZERO HITS: ' + label + ' (' + q + ')'); }
    else console.log('  ' + label.padEnd(22) + q.padEnd(34) + n + '  e.g. ' + ex);
  });
  console.log('presets with no results:', zeroPresets);

  /* 2. plain-word search behaviour */
  const queries = ['wire', 'wiring', 'conductor', 'insulator', 'semiconductor', 'magnet', 'magnetic',
    'batteries', 'battery', 'conductors', 'strong', 'stiff', 'hard', 'lightweight', 'recycled',
    'recycle=high', 'supply=scarce', 'uses=wiring', 'discoverer=Scheele', 'natural=true',
    'cas 7440-44-0', 'cas 7440-46-2', 'mp between 500 and 1000', 'group 15', 'phase gas',
    'heavy metals', 'heat sink', 'superconductor', 'ferromagnetic', 'liquid mercury'];
  const res = await p.evaluate(qs => qs.map(q => [q, ELEMENTS.filter(el => {
    const {conds, words} = parseQuery(q);
    for (const [k, o, v] of conds) if (!evalCond(el, k, o, v)) return false;
    for (const txt of words) {
      const flag = WORD_FLAGS[txt];
      if (flag) { if (!flag(el)) return false; continue; }
      const hay = searchHaystack(el);
      if (txt.length <= 3) {
        const re = new RegExp('\\b' + txt.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b');
        if (el.s.toLowerCase() !== txt && !el.n.toLowerCase().startsWith(txt) && !re.test(hay)) return false;
      } else if (!hay.includes(txt)) { if (!hay.includes(stemOf(txt))) return false; }
    }
    return true;
  })]), queries);
  console.log('--- word searches ---');
  res.forEach(([q, hits]) => console.log('  "' + q + '" -> ' + hits.length + ' (' + hits.slice(0, 8).map(e => e.s).join(' ') + ')'));

  /* 3. trends display mode persists across property changes and in the URL */
  const trend = await p.evaluate(() => {
    switchTab('trends');
    document.getElementById('trendMode').value = 'list';
    renderTrends();
    const keptAfterPropChange = (() => {
      document.getElementById('trendProp').value = 'rho';
      renderTrends();
      return state.trendMode + '/' + document.getElementById('trendMode').value + '/' + !!document.querySelector('#trends-view table');
    })();
    updateHash();
    return {mode: state.trendMode, afterPropChange: keptAfterPropChange, hash: location.hash};
  });
  console.log('trends mode: state=' + trend.mode + ' after prop change=' + trend.afterPropChange + ' hash=' + trend.hash);

  /* 4. hash round trip including tm and comma-separated compare list */
  const p2 = await b.newPage();
  await p2.goto('file:///Users/mymac/tt/periodic-table.html#q=refractory&c=tc&v=mp&T=C&U=US&tr=rho&tm=list&t=trends&cp=26,79', {waitUntil: 'networkidle0'});
  const restored = await p2.evaluate(() => ({search: state.search, colorBy: state.colorBy, cellValue: state.cellValue, tempUnit: state.tempUnit, units: state.units, trendProp: state.trendProp, trendMode: state.trendMode, tab: state.tab, compare: state.compare, panelOpen: document.getElementById('cp').classList.contains('active'), ccRows: document.querySelectorAll('#cc tr, #cp tr').length, selectValues: {cb: document.getElementById('colorBy').value, cv: document.getElementById('cellValue').value}}));
  console.log('deep link restore:', JSON.stringify(restored));
  await p2.close();

  /* 5. keyboard tab navigation with real keystrokes */
  await p.evaluate(() => { switchTab('table'); document.querySelector('.tab[data-tab="table"]').focus(); });
  await p.keyboard.press('ArrowRight');
  const t1 = await p.evaluate(() => state.tab);
  await p.keyboard.press('ArrowRight');
  const t2 = await p.evaluate(() => state.tab);
  await p.keyboard.press('ArrowLeft');
  const t3 = await p.evaluate(() => state.tab);
  console.log('tab arrow nav: table -> ' + t1 + ' -> ' + t2 + ' -> back ' + t3);

  /* 6. data-tab sort direction indicator + actual ordering */
  const sortTest = await p.evaluate(() => {
    switchTab('data');
    document.querySelector('th[data-col="z"]').click();          // z ascending first click
    const first3 = [...document.querySelectorAll('#dataTable tbody tr')].slice(0, 3).map(r => r.children[0].textContent);
    document.querySelector('th[data-col="rho"]').click();
    const rhoOrder = [...document.querySelectorAll('#dataTable tbody tr')].slice(0, 3).map(r => r.children[0].textContent + '=' + r.querySelector('td:nth-child(32)').textContent);
    const head = document.querySelector('th[data-col="rho"]').textContent;
    const aria = document.querySelector('th[data-col="rho"]').getAttribute('aria-sort');
    document.querySelector('th[data-col="rho"]').click();
    const reversed = [...document.querySelectorAll('#dataTable tbody tr')].slice(0, 3).map(r => r.children[0].textContent);
    return {byZ: first3, byRhoFirstThree: rhoOrder, header: head.trim(), aria, reversedTop3: reversed};
  });
  console.log('data sort:', JSON.stringify(sortTest));

  /* 7. CAS now shows up in dossiers and CSV */
  const casCheck = await p.evaluate(() => {
    const out = {};
    for (const z of [6, 17, 55]) { showDetail(elByZ(z)); out[elByZ(z).s] = document.getElementById('db').textContent.match(/CAS[^0-9]*(\d{2,7}-\d{2}-\d)/)?.[1] || 'missing'; closeDetail(); }
    return out;
  });
  console.log('CAS in dossier:', JSON.stringify(casCheck));

  console.log('errors:', errs.length ? errs.join('; ') : 'none');
  await b.close();
})();
