const puppeteer = require('puppeteer');
(async () => {
  const browser = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'] });
  const page = await browser.newPage();
  const logs = [];
  page.on('console', m => { const t = m.text(); if (t) logs.push('[' + m.type() + '] ' + t); });
  page.on('pageerror', e => logs.push('[pageerror] ' + e.message));
  await page.setViewport({ width: 1400, height: 900 });
  await page.goto('file://' + __dirname + '/periodic-table.html', { waitUntil: 'networkidle0' });
  console.log('=== console ==='); logs.forEach(l => console.log('  ' + l));

  const r = await page.evaluate(() => {
    const out = {};
    out.count = document.getElementById('count').textContent;
    out.posMissing = ELEMENTS.filter(e => !POS[e.z]).map(e => e.s);
    out.dupIds = (() => { const seen = {}, dup = []; document.querySelectorAll('[id]').forEach(n => { if (seen[n.id]) dup.push(n.id); seen[n.id] = 1; }); return dup; })();
    out.tabErrors = {};
    for (const t of ['trends','chem','eng','mats','phys','tools','data']) {
      try { switchTab(t); } catch (e) { out.tabErrors[t] = e.message; }
    }
    out.redoxCount = allHalfReactions().length;
    out.redoxMissingN = ELEMENTS.filter(e => (e.redox||[]).some(x => !isNum(x[2]))).map(e => e.s);
    out.xsShape = ELEMENTS.filter(e => e.xs && e.xs.length).slice(0,2).map(e => e.xs[0]);
    out.searchWithSpace = (() => {
      const s = state.search; state.search = 'mp > 1500';
      const n = ELEMENTS.filter(e => matches(e)).length;
      state.search = s; return n;
    })();
    out.searchNoSpace = (() => { const s = state.search; state.search='mp>1500'; const n=ELEMENTS.filter(e=>matches(e)).length; state.search=s; return n; })();
    out.searchAliasSpace = (() => { const s=state.search; state.search='melting point > 1500'; const n=ELEMENTS.filter(e=>matches(e)).length; state.search=s; return n; })();
    out.searchBad = (() => { const s=state.search; state.search='foo=bar'; const n=ELEMENTS.filter(e=>matches(e)).length; state.search=s; return n; })();
    out.negProp = numProps().filter(k => PROPS[k] && PROPS[k].min < 0).map(k => [k, PROPS[k].min, PROPS[k].max]);
    out.nullProps = numProps().filter(k => !(isNum(PROPS[k].min) && isNum(PROPS[k].max))).map(k=>k);
    out.nanKeys = ELEMENTS.filter(e => Object.keys(e).some(k => Number.isNaN(e[k]))).map(e=>e.s);
    return out;
  });
  console.log('=== checks ==='); console.log(JSON.stringify(r, null, 2));
  await browser.close();
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
