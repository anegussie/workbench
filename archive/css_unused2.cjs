const puppeteer = require('/Users/mymac/node_modules/puppeteer');
(async () => {
  const b = await puppeteer.launch({headless: 'new', args: ['--no-sandbox']});
  const p = await b.newPage();
  await p.goto('file:///Users/mymac/tt/periodic-table.html', {waitUntil: 'networkidle0'});

  /* render everything that can exist so no live selector is missed */
  await p.evaluate(() => {
    state.compare = [26, 79]; document.getElementById('cp').classList.add('active'); renderCompare(); positionCompare();
    switchTab('table'); renderTable();
    for (const t of TABS) { switchTab(t); }
    showDetail(elByZ(26));
    closeDetail();
    document.getElementById('tt').style.display = 'block';
  });

  const unused = await p.evaluate(() => {
    const css = [...document.querySelectorAll('style')].map(s => s.textContent).join('\n');
    // split rules while keeping @media wrappers
    const out = [];
    const walk = (text) => {
      let i = 0;
      while (i < text.length) {
        const at = text.indexOf('{', i);
        if (at === -1) break;
        let head = text.slice(i, at).trim();
        // find matching close brace
        let depth = 1, j = at + 1;
        while (j < text.length && depth > 0) { if (text[j] === '{') depth++; else if (text[j] === '}') depth--; j++; }
        const body = text.slice(at + 1, j - 1);
        if (head.startsWith('@')) { walk(body); }
        else {
          head.split(',').forEach(sel => {
            sel = sel.trim();
            if (!sel) return;
            let ok = false;
            try { ok = document.querySelectorAll(sel).length > 0; } catch (e) { ok = true; }
            if (!ok) out.push(sel + ' { ' + body.replace(/\s+/g, ' ').slice(0, 70) + ' }');
          });
        }
        i = j;
      }
    };
    walk(css);
    return out;
  });
  console.log('selectors that match nothing in the rendered DOM (' + unused.length + '):');
  unused.forEach(u => console.log('  ' + u));
  await b.close();
})();
