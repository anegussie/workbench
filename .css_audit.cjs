const puppeteer = require('puppeteer');
(async () => {
  const browser = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'] });
  const page = await browser.newPage();
  const html = require('fs').readFileSync('/Users/mymac/tt/periodic-table.html', 'utf8');
  const cssBlock = html.slice(html.indexOf('<style'), html.indexOf('</style>'));
  await page.goto('file:///Users/mymac/tt/periodic-table.html', { waitUntil: 'networkidle0' });
  await page.evaluate(async () => {
    for (const t of TABS) { switchTab(t); await new Promise(r => setTimeout(r, 150)); }
    showDetail(BY_Z.get(26));
    state.compare = [26, 79, 8, 3];
    document.getElementById('cp').classList.add('active');
    renderCompare();
    document.getElementById('tt').classList.add('show');
    document.querySelectorAll('.sortable th').forEach(th => th.classList.add('sorted'));
    document.body.classList.add('comparing');
  });
  const usedClasses = await page.evaluate(() => {
    const set = new Set();
    document.querySelectorAll('*').forEach(n => (n.getAttribute('class') || '').split(/\s+/).filter(Boolean).forEach(c => set.add(c)));
    return [...set];
  });
  const jsPart = html.slice(html.indexOf('</style>'));
  const classSelectors = [...new Set((cssBlock.match(/[.#][A-Za-z][A-Za-z0-9_-]*/g) || []))];
  const unused = [];
  for (const sel of classSelectors) {
    if (sel[0] === '.') {
      const c = sel.slice(1);
      if (!usedClasses.includes(c) && !jsPart.includes("'" + c + "'") && !jsPart.includes('"' + c + '"') && !jsPart.includes('.' + c)) unused.push(sel);
    } else {
      const id = sel.slice(1);
      if (!html.includes('id="' + id + '"') && !jsPart.includes("'" + id + "'")) unused.push(sel);
    }
  }
  console.log('CSS chars:', cssBlock.length, '| selectors:', classSelectors.length, '| DOM classes seen:', usedClasses.length);
  console.log('Unused selector candidates (' + unused.length + '):');
  unused.forEach(u => {
    const i = cssBlock.indexOf(u);
    console.log('  ' + u + ': ' + cssBlock.slice(Math.max(0,i-40), i + 120).replace(/\n/g, ' ').trim());
  });
  // duplicate rule detection
  const rules = (cssBlock.match(/[^\n{]+\{[^}]*\}/g) || []);
  const seen = {};
  rules.forEach(r => { const key = r.split('{')[0].trim(); seen[key] = (seen[key]||0)+1; });
  const dups = Object.entries(seen).filter(([k,v]) => v > 1);
  console.log('Duplicate selector definitions:', dups.map(([k,v]) => k + ' x' + v).join(', ') || 'none');
  await browser.close();
})();
