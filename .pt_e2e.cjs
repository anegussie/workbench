// E2E check of periodic-table.html in real Chrome (no pixel review, geometry + DOM assertions)
const puppeteer = require('puppeteer-core');
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

(async () => {
  const browser = await puppeteer.launch({
    executablePath: CHROME,
    headless: 'new',
    args: ['--no-sandbox', '--hide-scrollbars']
  });
  const page = await browser.newPage();
  await page.setViewport({ width: 1400, height: 900 });
  const errors = [];
  page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') errors.push(m.text()); });
  page.on('error', e => errors.push('page error: ' + e.message));
  await page.goto('file:///Users/mymac/tt/periodic-table.html', { waitUntil: 'networkidle0' });

  const summary = await page.evaluate(() => {
    const cells = [...document.querySelectorAll('.cell')];
    const rects = cells.map(c => {
      const r = c.getBoundingClientRect();
      return { z: +c.querySelector('.z').textContent, x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), bg: c.style.background };
    });
    const overlaps = [];
    for (let i = 0; i < rects.length; i++) {
      for (let j = i + 1; j < rects.length; j++) {
        const a = rects[i], b = rects[j];
        if (a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h) {
          overlaps.push([a.z, b.z]);
        }
      }
    }
    return {
      cellCount: cells.length,
      overlaps: overlaps.length,
      tableWidth: Math.round(document.getElementById('pt').getBoundingClientRect().width),
      sampleCell: rects[0],
      legend: document.querySelectorAll('.legend-item').length,
      bodyScrollW: document.body.scrollWidth,
      viewportW: window.innerWidth
    };
  });
  console.log('TABLE:', JSON.stringify(summary));

  // detail modal for Fe
  await page.evaluate(() => {
    const cell = [...document.querySelectorAll('.cell')].find(c => c.querySelector('.sym').textContent === 'Fe');
    cell.click();
  });
  const modal = await page.evaluate(() => {
    const dc = document.getElementById('dc');
    const r = dc.getBoundingClientRect();
    return {
      open: document.getElementById('dp').classList.contains('active'),
      w: Math.round(r.width), h: Math.round(r.height),
      viewportH: window.innerHeight,
      vp: document.getElementById('vpOut').textContent,
      sections: [...document.querySelectorAll('#db .ds h3')].map(h => h.textContent),
      rows: document.querySelectorAll('#db .di').length,
      overflow: dc.scrollHeight > dc.clientHeight ? 'scrolls' : 'fits'
    };
  });
  console.log('MODAL:', JSON.stringify(modal));
  await page.screenshot({ path: '/tmp/pt-modal.png' });
  await page.keyboard.press('Escape');

  // tabs
  for (const tab of ['trends', 'chem', 'eng', 'phys', 'data']) {
    await page.evaluate(t => document.querySelector('[data-tab="' + t + '"]').click(), tab);
    const info = await page.evaluate(t => {
      const v = document.getElementById(t + '-view');
      return {
        visible: v.style.display === 'block',
        tables: v.querySelectorAll('table').length,
        rows: v.querySelectorAll('tbody tr').length,
        widest: Math.max(...[...v.querySelectorAll('table')].map(t => Math.round(t.getBoundingClientRect().width))),
        overflowX: document.body.scrollWidth > window.innerWidth
      };
    }, tab);
    console.log('TAB ' + tab + ':', JSON.stringify(info));
    await page.screenshot({ path: '/tmp/pt-' + tab + '.png' });
  }

  // trends grid geometry
  await page.evaluate(() => document.querySelector('[data-tab="trends"]').click());
  const trend = await page.evaluate(() => {
    const cells = [...document.querySelectorAll('.mini-cell')];
    return { mini: cells.length, width: Math.round(document.querySelector('.mini-pt').getBoundingClientRect().width), sample: cells[0].textContent };
  });
  console.log('TRENDS:', JSON.stringify(trend));

  // compare mode
  await page.evaluate(() => document.querySelector('[data-tab="table"]').click());
  const cmp = await page.evaluate(() => {
    const pick = s => [...document.querySelectorAll('.cell')].find(c => c.querySelector('.sym').textContent === s);
    const mk = el => { const e = new MouseEvent('click', { shiftKey: true }); el.dispatchEvent(e); };
    mk(pick('C')); mk(pick('O')); mk(pick('Fe'));
    return document.getElementById('cc').textContent.replace(/\s+/g, ' ').slice(0, 300);
  });
  console.log('COMPARE:', cmp);

  // filters + colour-by property
  const filters = await page.evaluate(() => {
    document.getElementById('filter').value = 'gas';
    document.getElementById('filter').dispatchEvent(new Event('change'));
    const count = document.getElementById('count').textContent;
    document.getElementById('colorBy').value = 'young';
    document.getElementById('colorBy').dispatchEvent(new Event('change'));
    document.getElementById('cellValue').value = 'mp';
    document.getElementById('cellValue').dispatchEvent(new Event('change'));
    const legend = document.getElementById('legend').textContent.replace(/\s+/g, ' ');
    const sample = [...document.querySelectorAll('.cell')].slice(0, 3).map(c => c.textContent.trim());
    document.getElementById('filter').value = '';
    document.getElementById('filter').dispatchEvent(new Event('change'));
    return { count, legend, sample };
  });
  console.log('FILTERS:', JSON.stringify(filters));

  // CSV export content
  const csv = await page.evaluate(() => {
    const cols = DATA_COLS.concat(numProps());
    const uniq = [...new Set(cols)];
    const lines = [uniq.join(',')];
    for (const e of ELEMENTS) {
      lines.push(uniq.map(c => {
        let v = e[c];
        if (v === null || v === undefined) return '';
        if (Array.isArray(v)) v = v.join('; ');
        v = String(v).replace(/"/g, '""');
        return v.includes(',') ? '"' + v + '"' : v;
      }).join(','));
    }
    return { lines: lines.length, header: lines[0].slice(0, 120), row: lines[1].slice(0, 160) };
  });
  console.log('CSV:', JSON.stringify(csv));

  // property query search
  const q = await page.evaluate(() => {
    document.getElementById('search').value = 'mp>3000';
    document.getElementById('search').dispatchEvent(new Event('input'));
    const shown = [...document.querySelectorAll('.cell')].filter(c => !c.classList.contains('dim')).map(c => c.querySelector('.sym').textContent);
    document.getElementById('search').value = '';
    document.getElementById('search').dispatchEvent(new Event('input'));
    return { count: shown.length, els: shown.join(' ') };
  });
  console.log('QUERY mp>3000:', JSON.stringify(q));

  // trends grid geometry (lanthanide row placement)
  const grid = await page.evaluate(() => {
    document.querySelector('[data-tab="trends"]').click();
    document.getElementById('trendProp').value = 'curie';
    document.getElementById('trendProp').dispatchEvent(new Event('change'));
    const get = z => {
      const c = document.querySelector('.mini-cell[data-z="' + z + '"]');
      const r = c.getBoundingClientRect();
      return { x: Math.round(r.x), y: Math.round(r.y) };
    };
    return { Cs: get(55), La: get(57), Lu: get(71), Ac: get(89), No: get(102), LaY: get(57).y, period7Y: get(87).y, note: document.querySelectorAll('.trend-note').length };
  });
  console.log('GRID:', JSON.stringify(grid));

  // responsive check
  await page.setViewport({ width: 700, height: 900 });
  await page.evaluate(() => document.querySelector('[data-tab="table"]').click());
  const narrow = await page.evaluate(() => ({
    tableWidth: Math.round(document.getElementById('pt').getBoundingClientRect().width),
    viewport: window.innerWidth,
    bodyScroll: document.body.scrollWidth,
    cell: Math.round(document.querySelector('.cell').getBoundingClientRect().width),
    nameHidden: getComputedStyle(document.querySelector('.cell .name')).display
  }));
  console.log('NARROW:', JSON.stringify(narrow));

  console.log('CONSOLE ERRORS:', errors.length ? errors : 'none');
  await browser.close();
})();
