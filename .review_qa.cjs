const puppeteer = require('puppeteer');
(async () => {
  const browser = await puppeteer.launch({ head: 'new' });
  const page = await browser.newPage();
  await page.setViewport({ width: 1400, height: 900 });
  const errs = [];
  page.on('pageerror', e => errs.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') errs.push(m.type() + ': ' + m.text()); });
  await page.goto('file:///Users/mymac/tt/periodic-table.html', { waitUntil: 'networkidle2' });

  const out = {};
  out.count = await page.evaluate(() => ({
    cells: document.querySelectorAll('#pt .cell').length,
    empty: document.querySelectorAll('#pt .cell.empty').length,
    emptyNote: document.getElementById('emptyNote').hidden,
    legendItems: document.querySelectorAll('.legend-item').length,
    legendText: [...document.querySelectorAll('.legend-item')].map(l=>l.textContent.trim())
  }));

  out.tabs = await page.evaluate(() => {
    const r = {};
    for (const t of ['table','trends','chem','eng','mats','phys','tools','data']) {
      switchTab(t);
      const v = document.getElementById(t + '-view');
      r[t] = { chars: v.textContent.length, tables: v.querySelectorAll('table').length, svgs: v.querySelectorAll('svg').length };
    }
    switchTab('table');
    return r;
  });

  out.naN = await page.evaluate(() => {
    switchTab('tools');
    const bad = [];
    document.querySelectorAll('#tools-view *').forEach(n => {
      if (n.children.length === 0 && /NaN|undefined|Infinity/.test(n.textContent)) bad.push(n.textContent.slice(0,60));
    });
    switchTab('table');
    return bad;
  });

  out.detail = await page.evaluate(() => {
    const r = {};
    for (const z of [1, 8, 26, 79, 92, 118, 43, 61]) {
      showDetail(elByZ(z));
      r[z] = document.getElementById('db').textContent.length;
    }
    closeDetail();
    return r;
  });

  out.badDetail = await page.evaluate(() => {
    const bad = [];
    for (const z of [1,8,26,79,92,118,43,61,117]) {
      showDetail(elByZ(z));
      const t = document.getElementById('db').textContent;
      if (/NaN|undefined|Infinity|\[object/.test(t)) bad.push(z + ': ' + (t.match(/[^ ]{0,40}(NaN|undefined|Infinity|\[object)[^ ]{0,20}/)||[''])[0]);
    }
    closeDetail();
    return bad;
  });

  out.grid = await page.evaluate(() => {
    const cells = [...document.querySelectorAll('#pt .cell:not(.empty)')];
    const box = document.getElementById('pt').getBoundingClientRect();
    const first = cells[0].getBoundingClientRect();
    const last = cells[cells.length-1].getBoundingClientRect();
    return { ptWidth: box.width, ptHeight: box.height, firstCell: {x:first.x,y:first.y,w:first.width}, lastCell:{x:last.x,y:last.y,w:last.width}, wrapOverflow: document.querySelector('.table-wrap').scrollWidth > document.querySelector('.table-wrap').clientWidth };
  });

  out.overflow = await page.evaluate(() => {
    const bad = [];
    document.querySelectorAll('*').forEach(el => {
      if (el.scrollWidth > el.clientWidth + 2 && el.clientWidth > 0 && (el.tagName==='TABLE'||el.classList.contains('view'))) bad.push(el.tagName + ' ' + (el.id||el.className) + ' ' + el.scrollWidth + '>' + el.clientWidth);
    });
    return bad;
  });

  console.log(JSON.stringify(out, null, 1));
  console.log('ERRORS:', errs.length ? errs.join('\n') : 'none');
  await page.screenshot({ path: '.review_table.png', fullPage: false });
  await browser.close();
})();
