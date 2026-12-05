const puppeteer = require('/Users/mymac/node_modules/puppeteer');
(async () => {
  const b = await puppeteer.launch({headless: 'new', args: ['--no-sandbox']});
  const p = await b.newPage();
  const errs = [];
  p.on('pageerror', e => errs.push('pageerror: ' + e.message));
  p.on('console', m => { if (m.type() === 'error') errs.push('console: ' + m.text()); });
  await p.goto('file:///Users/mymac/tt/periodic-table.html', {waitUntil: 'networkidle0'});

  /* legend gradient must match the colours actually painted in the grid */
  const legendCheck = await p.evaluate(() => {
    switchTab('table'); state.colorBy = 'en'; renderTable();
    const swatches = [...document.querySelectorAll('#legend .swatch, #legend .sw')].map(s => s.style.background || s.getAttribute('data-c'));
    const ramp = [0, 0.25, 0.5, 0.75, 1].map(t => rampColor(t));
    return {legendHTML: document.getElementById('legend').innerHTML.slice(0, 400), ramp};
  });
  console.log('legend:', legendCheck.legendHTML.replace(/\n/g, ''), '\n  ramp endpoints:', legendCheck.ramp.join(' '));

  /* clipped-text detection across tabs */
  const clipped = await p.evaluate(() => {
    const out = [];
    for (const t of TABS) {
      switchTab(t);
      document.querySelectorAll('#' + t + '-view *').forEach(el => {
        if (el.scrollWidth > el.clientWidth + 2 && getComputedStyle(el).overflow !== 'visible' && el.textContent.trim().length > 3) {
          out.push(t + ' ' + (el.className || el.tagName) + ' clipped ' + el.textContent.trim().slice(0, 40));
        }
      });
    }
    return out.slice(0, 25);
  });
  console.log('clipped text elements:', clipped.length ? clipped.join('\n  ') : 'none');

  /* overlap detector between major panels at several widths */
  await p.evaluate(() => { location.hash = ''; restoreHash(); state.compare = [26, 79]; document.getElementById('cp').classList.add('active'); renderCompare(); switchTab('table'); renderTable(); });
  for (const w of [1600, 1400, 1280, 1120, 1000, 900, 800, 700, 620, 500, 400]) {
    await p.setViewport({width: w, height: 900});
    const r = await p.evaluate(() => {
      const box = sel => { const e = document.querySelector(sel); if (!e) return null; const b = e.getBoundingClientRect(); return {l: Math.round(b.left), r: Math.round(b.right), t: Math.round(b.top), b: Math.round(b.bottom)}; };
      const cp = box('#cp'), pt = box('#pt'), lg = box('#legend'), hd = box('.header'), ctr = box('.controls');
      const overflow = [...document.querySelectorAll('.qr-grid *, .ind-card, table.qr-table')].filter(e => e.getBoundingClientRect().right > window.innerWidth + 1 && getComputedStyle(e).parentElement !== null);
      return {vw: window.innerWidth, docScroll: document.documentElement.scrollWidth, pt, cp, lg, ctr, overflowing: overflow.slice(0, 4).map(e => e.className + '@' + Math.round(e.getBoundingClientRect().right))};
    });
    const cpActive = r.cp && r.cp.r > 0;
    const horizontalOverlap = cpActive && r.pt && r.cp.l < r.pt.r && r.cp.t < r.pt.b && r.cp.b > r.pt.t;
    console.log(`  ${w}px: docScroll=${r.docScroll} grid=[${r.pt.l}..${r.pt.r}] panel=[${r.cp.l}..${r.cp.r}] ${horizontalOverlap ? 'OVERLAP (grid vs panel)' : 'ok'}${r.overflowing.length ? ' overflowing: ' + r.overflowing.join(', ') : ''}`);
  }

  /* dossier: every element gets the section headers we expect */
  const dossier = await p.evaluate(() => {
    const counts = {};
    const sample = [];
    for (let z = 1; z <= 118; z++) {
      showDetail(elByZ(z));
      const secs = [...document.querySelectorAll('#db .qr-section h3, #db h3, #db .sec')].map(h => h.textContent.trim());
      counts[secs.length] = (counts[counts[secs.length] || 0] || 0) + 1;
      if (z === 26 || z === 118) sample.push([elByZ(z).s, secs.join(' | ')]);
    }
    closeDetail();
    return {distribution: counts, sample};
  });
  console.log('dossier section counts:', JSON.stringify(dossier.distribution));
  dossier.sample.forEach(([s, secs]) => console.log('  ' + s + ': ' + secs));

  /* tooltips never leave the viewport */
  await p.evaluate(() => switchTab('table'));
  const ttTest = [];
  for (const [x, y] of [[10, 200], [1270, 200], [640, 700]]) {
    await p.setViewport({width: 1280, height: 900});
    const el = await p.evaluate(([x, y]) => {
      const cell = [...document.querySelectorAll('.cell')].find(c => { const b = c.getBoundingClientRect(); return b.left <= x && b.right >= x; }) || document.querySelector('.cell');
      showTT(BY_Z.get(+cell.dataset.z), cell);
      const r = document.getElementById('tt').getBoundingClientRect();
      return {cellX: Math.round(r.left), right: Math.round(r.right), bottom: Math.round(r.bottom), w: Math.round(r.width), vw: window.innerWidth, vh: window.innerHeight};
    }, [x, y]);
    ttTest.push(el);
  }
  console.log('tooltip placement samples:', JSON.stringify(ttTest));
  console.log('  any off-screen:', ttTest.some(t => t.right > t.vw || t.left < 0 || t.bottom > t.vh ? 'yes' : 'no'));

  /* compare panel CSV */
  const cmpCsv = await p.evaluate(async () => {
    state.compare = [26, 79, 78];
    document.getElementById('cp').classList.add('active'); renderCompare(); positionCompare();
    const btn = document.querySelector('#cp button[data-action="csv"], #cp .csv, #cc button');
    const real = HTMLAnchorElement.prototype.click;
    let href = null;
    HTMLAnchorElement.prototype.click = function(){ if (this.href.startsWith('blob:')) href = this.href; };
    const buttons = [...document.querySelectorAll('#cp button')];
    const csvBtn = buttons.find(bt => /csv/i.test(bt.textContent));
    if (csvBtn) csvBtn.click();
    HTMLAnchorElement.prototype.click = real;
    if (!href) return {error: 'no compare CSV button found', buttons: buttons.map(b => b.textContent)};
    const txt = await (await fetch(href)).text();
    return {lines: txt.split('\n').length, header: txt.split('\n')[0].slice(0, 120)};
  });
  console.log('compare CSV:', JSON.stringify(cmpCsv));

  /* print emulation */
  try {
    await p.emulate({media: 'print'});
    const info = await p.evaluate(() => ({
      mediaPrint: matchMedia('print').matches,
      controls: getComputedStyle(document.querySelector('.controls')).display,
      tabs: getComputedStyle(document.querySelector('.tabs')).display,
      legend: getComputedStyle(document.getElementById('legend')).display,
      gridCols: getComputedStyle(document.getElementById('pt')).gridTemplateColumns.slice(0, 60),
      bodyBg: getComputedStyle(document.body).backgroundColor
    }));
    console.log('print view:', JSON.stringify(info));
    await p.pdf({path: '/Users/mymac/tt/qa_print.pdf', format: 'A4', printBackground: true});
    console.log('PDF written (size check needed)');
    await p.emulate({media: 'screen'});
  } catch (e) { console.log('print emulation failed:', e.message); }

  console.log('errors:', errs.length ? errs.join('\n') : 'none');
  await b.close();
})();
