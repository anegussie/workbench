const puppeteer = require('puppeteer');

(async () => {
  const b = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox', '--disable-gpu'] });
  const p = await b.newPage();
  await p.goto('file:///Users/mymac/tt/periodic-table.html', { waitUntil: 'networkidle0' });
  const used = await p.evaluate(() => {
    const set = new Set();
    const visitAll = () => {
      document.querySelectorAll('*').forEach(n => {
        n.classList.forEach(c => set.add('.' + c));
        if (n.id) set.add('#' + n.id);
        n.querySelectorAll('*').forEach(m => {});
      });
    };
    // force every view to be rendered and visible so we capture all classes
    for (const t of TABS) { switchTab(t); }
    switchTab('table');
    state.compare = [26, 79]; document.getElementById('cp').classList.add('active'); positionCompare(); renderCompare();
    for (let z = 1; z <= 118; z++) showDetail(elByZ(z));
    closeDetail();
    // also cell variants
    for (const cv of ['', 'en', 'm', 'mp', 'bp', 'rho']) { state.cellValue = cv; renderTable(); }
    for (const cb of ['category', 'block', 'phase']) { state.colorBy = cb; renderTable(); }
    state.saved = [{ name: 'x', q: 'mp>1000', filter: '', color: 'phase', value: 'en', temp: 'C', units: 'US', tab: 'table' }];
    persistSaved(); renderSaved();
    visitAll();
    // capture classes present in any inline markup strings inside views
    return [...set];
  });
  const html = require('fs').readFileSync('periodic-table.html', 'utf8');
  const css = html.match(/<style>([\s\S]*?)<\/style>/)[1];
  const rules = [...css.matchAll(/([^\{\n@]+)\{([^}]*)\}/g)].map(m => ({ sel: m[1].trim(), body: m[2].trim() })).filter(r => r.sel && !r.sel.startsWith('@'));
  const unused = [];
  for (const r of rules) {
    for (const one of r.sel.split(',')) {
      const s = one.trim();
      if (!s || s.startsWith('@')) continue;
      const core = s.replace(/\[[^\]]+\]/g, '').replace(/:.*$/, '').trim();
      if (!core || core === ':root') continue;
      const tokens = core.match(/[.#][A-Za-z0-9_-]+/g) || [];
      const allPresent = tokens.every(t => used.includes(t));
      if (!allPresent) unused.push(s + ' {' + r.body.slice(0, 40) + '}');
    }
  }
  console.log('unused/never-rendered CSS rules (' + unused.length + '):');
  unused.forEach(u => console.log('  ' + u));
  await b.close();
})().catch(e => console.error('ERR', e.stack));
