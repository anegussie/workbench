const puppeteer = require('puppeteer');
(async () => {
  const b = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'] });
  const p = await b.newPage();
  const errs = [];
  p.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') errs.push(m.text()); });
  p.on('pageerror', e => errs.push('pageerror: ' + e.message));
  await p.setViewport({ width: 1400, height: 900 });

  // 1. compare state restored from hash
  await p.goto('file://' + __dirname + '/periodic-table.html#cp=26-29&c=rho&v=mp&T=C', { waitUntil: 'networkidle0' });
  const cmp = await p.evaluate(() => ({
    compare: state.compare,
    panelActive: document.getElementById('cp').classList.contains('active'),
    panelHtml: document.getElementById('cc').textContent.trim().slice(0, 120),
    selCells: [...document.querySelectorAll('.cell.sel')].length,
    colorBy: document.getElementById('colorBy').value,
    cellValue: document.getElementById('cellValue').value,
    tempUnit: document.getElementById('tempUnit').value,
    legend: document.getElementById('legend').textContent.trim().slice(0, 80)
  }));
  console.log('hash restore:', JSON.stringify(cmp, null, 1));

  // 2. search behaviour
  const search = async (q) => {
    await p.evaluate(q => { document.getElementById('search').value = q; document.getElementById('search').dispatchEvent(new Event('input')); }, q);
    return await p.evaluate(() => document.getElementById('count').textContent);
  };
  for (const q of ['mp>1500', 'mp > 1500', 'melting point>1500', 'density<5', 'rho < 5', 'bandgap>1, ferromagnetic', 'curie > 300', 'z=26', '26', 'cu', 'steel', 'risk>=6', 'recycle=high', 'supercritical']) {
    console.log('  search "' + q + '" -> ' + await search(q));
  }

  // 3. cell click / keyboard / tooltip
  await p.evaluate(q => { document.getElementById('search').value = ''; document.getElementById('search').dispatchEvent(new Event('input')); }, '');
  const cell = await p.$('.cell[data-z="26]');
  await cell.click();
  const det = await p.evaluate(() => ({ open: document.getElementById('dp').classList.contains('active'), title: document.getElementById('db').querySelector('h2').textContent, sections: document.querySelectorAll('#db .ds h3').length, svgs: document.querySelectorAll('#db svg').length }));
  console.log('dossier:', JSON.stringify(det));
  const missing = await p.evaluate(() => [...document.querySelectorAll('#db .vl')].filter(n => n.textContent === '-').length);
  console.log('  dash cells in Fe dossier:', missing);
  await p.keyboard.press('Escape');

  // 4. tool reports render for all defaults
  await p.evaluate(() => switchTab('tools'));
  const tools = await p.evaluate(() => {
    const ids = ['formulaOut','solOut','gasOut','phaseOut','heatOut','actOut','htOut','phOut','cellOut','pctOut','alloyOut','vpOut','galOut','subOut','partOut','wireOut','insOut','unitOut','selOut'];
    return ids.map(id => { const n = document.getElementById(id); return [id, n ? n.textContent.trim().slice(0,60) : 'MISSING']; });
  });
  console.log('tools:', JSON.stringify(tools, null, 1));

  // 5. numeric sanity spot checks against known values
  const sanity = await p.evaluate(() => {
    const g = s => BY_S.get(s);
    return {
      Cu_cond: g('Cu').cond, Cu_wfk: g('Cu').wfk, Cu_tc: g('Cu').tc,
      Fe_unpaired: g('Fe').unpaired, Fe_ve: g('Fe').ve, Fe_fermi: g('Fe').fermi,
      C_ve: g('C').ve, C_mvol: g('C').mvol,
      O2_cp_g: g('O').cp_g, H_cp_g: g('H').cp_g,
      U235_specact: g('U').specact,
      kalpha_W: g('W').kalpha, kalpha_Cu: g('Cu').kalpha,
      Na_rion: g('Na').rion, Fe_rion: g('Fe').rion,
      W_skin1k: g('W').skin1k, effus_Cu: g('Cu').effus,
    };
  });
  console.log('sanity:', JSON.stringify(sanity, null, 1));
  console.log('errors:', errs);
  await b.close();
})().catch(e => { console.error('FAIL', e); process.exit(1); });
