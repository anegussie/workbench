const puppeteer = require('/Users/mymac/node_modules/puppeteer');
(async () => {
  const b = await puppeteer.launch({headless: 'new', args: ['--no-sandbox']});
  const p = await b.newPage();
  await p.goto('file:///Users/mymac/tt/periodic-table.html', {waitUntil: 'networkidle0'});
  await p.evaluate(() => {
    state.compare = [26, 79]; document.getElementById('cp').classList.add('active'); renderCompare(); positionCompare();
    switchTab('table'); renderTable();
    TABS.forEach(t => { switchTab(t); showDetail(elByZ(26)); closeDetail(); });
    document.getElementById('tt').style.display = 'block';
  });
  const unused = await p.evaluate(() => {
    const css = [...document.querySelectorAll('style')].map(s => s.textContent).join('\n');
    const out = [];
    const walk = (text) => {
      let i = 0;
      while (i < text.length) {
        const at = text.indexOf('{', i); if (at === -1) break;
        const head = text.slice(i, at).trim();
        let depth = 1, j = at + 1;
        while (j < text.length && depth > 0) { if (text[j] === '{') depth++; else if (text[j] === '}') depth--; j++; }
        const body = text.slice(at + 1, j - 1);
        if (head.startsWith('@')) walk(body);
        else head.split(',').forEach(sel => {
          sel = sel.trim(); if (!sel) return;
          const base = sel.replace(/:(hover|focus|focus-visible|active|visited|first-child|last-child|nth-child\([^)]*\)|before|after|first-of-type|last-of-type|odd|even|disabled|checked|placeholder|selected)[^()]*/g, '');
          const cls = [...base.matchAll(/\.([A-Za-z][A-Za-z0-9_-]*)/g)].map(m => m[1]);
          const ids = [...base.matchAll(/#([A-Za-z][A-Za-z0-9_-]*)/g)].map(m => m[1]);
          const tagSel = base.replace(/\.[A-Za-z0-9_-]+/g, '').replace(/#[A-Za-z0-9_-]+/g, '').replace(/\[[^\]]*\]/g, '').trim();
          let ok = true;
          try { ok = document.querySelectorAll(base).length > 0; } catch (e) { ok = true; }
          if (!ok) {
            // also test whether each class/id token exists anywhere (JS-generated markup)
            const missingTokens = [...cls, ...ids].filter(t => !document.body.innerHTML.includes(t) && !cssSrcHasToken(t));
            if (missingTokens.length) out.push(sel + '   -> missing: ' + missingTokens.join(','));
          }
        });
        i = j;
      }
    };
    function cssSrcHasToken() { return false; }
    return out;
  });
  console.log('rules whose selectors never match (' + unused.length + '):');
  unused.forEach(u => console.log('  ' + u));
  await b.close();
})();
