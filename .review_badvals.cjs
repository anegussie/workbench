const puppeteer = require('puppeteer');

(async () => {
  const b = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox', '--disable-gpu'] });
  const p = await b.newPage();
  const errs = [];
  p.on('pageerror', e => errs.push('PAGEERROR: ' + e.message));
  p.on('console', m => { if (m.type() === 'error') errs.push('CONSOLE: ' + m.text()); });
  await p.goto('file:///Users/mymac/tt/periodic-table.html', { waitUntil: 'networkidle0' });

  const sweep = await p.evaluate(() => {
    const bad = [];
    const scan = (label, txt) => {
      let rest = txt;
      for (let g = 0; g < 60; g++) {
        const m = rest.match(/NaN|undefined|Infinity|null/i);
        if (!m) break;
        bad.push(label + ' [' + m[0] + '] ...' + rest.slice(Math.max(0, m.index - 70), m.index + 40).replace(/\s+/g, ' ') + '...');
        rest = rest.slice(m.index + m[0].length);
      }
    };
    for (const t of TABS) { switchTab(t); scan(t, document.getElementById(t + '-view').textContent); }
    switchTab('table');
    for (let z = 1; z <= 118; z++) { showDetail(elByZ(z)); scan(elByZ(z).s + ' dossier', document.getElementById('db').textContent); }
    closeDetail();
    state.compare = [1, 2]; renderCompare();
    scan('compare', document.getElementById('cc').textContent);
    return bad;
  });
  console.log('BAD VALUES (' + sweep.length + '):');
  sweep.forEach(s => console.log(' - ' + s));

  const qs = ['26', 'iron', 'Fe', 'cas 7440-41-6', 'CAS', 'steel', 'not metal', 'nonmetal', 'metalloid', 'transition', 'noble', 'z=26', 'atomic number 26', 'period 4', 'group 1', 'block d', 'mp>1500', 'en>2', 'rho<1', 'discovered 1789', 'battery'];
  const res = await p.evaluate(qs => qs.map(q => { state.search = q; renderTable(); const m = ELEMENTS.filter(e => matches(e)); return [q, m.length, m.slice(0, 8).map(e => e.s).join(' ')]; }), qs);
  res.forEach(r => console.log(('[' + String(r[0]) + ']').padEnd(22), String(r[1]).padStart(4), r[2]));

  const keys = await p.evaluate(() => Object.keys(ELEMENTS[25]).sort().join(', '));
  console.log('\nelement keys:', keys);
  console.log('numeric props:', await p.evaluate(() => numProps().length));
  console.log('errors:', errs.length ? errs : 'none');
  await b.close();
})().catch(e => console.error('ERR', e.stack));
