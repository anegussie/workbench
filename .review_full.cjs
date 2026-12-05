const puppeteer = require('puppeteer');

(async () => {
  const browser = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'] });
  const page = await browser.newPage();
  const logs = [];
  page.on('console', m => { const t = m.text(); if (t && !logs.includes(`[${m.type()}] ${t}`)) logs.push(`[${m.type()}] ${t}`); });
  page.on('pageerror', e => logs.push('[pageerror] ' + e.message));
  await page.setViewport({ width: 1400, height: 900 });
  await page.goto('file://' + __dirname + '/periodic-table.html', { waitUntil: 'networkidle0' });

  // 1. find any rendered NaN / undefined / [object Object] per tab
  const tabs = ['table', 'trends', 'chem', 'eng', 'mats', 'phys', 'tools', 'data'];
  for (const t of tabs) {
    await page.evaluate(t => document.querySelector(`[data-tab="${t}"]`).click(), t);
    const bad = await page.evaluate(() => {
      const out = [];
      document.querySelectorAll('.view, #table-view, .card, .ds, .tool-out, table').forEach(n => {
        const txt = n.textContent;
        const m = txt.match(/.{0,40}(NaN|undefined|\[object Object\]|Infinity).{0,40}/g);
        if (m) out.push(...m);
      });
      return [...new Set(out)].slice(0, 15);
    });
    console.log(`[${t}] suspicious: ${bad.length}`);
    bad.forEach(b => console.log('   ' + b.replace(/\s+/g, ' ').trim()));
  }

  // 2. accessibility: aria roles, labels, keyboard focus
  const a11y = await page.evaluate(() => {
    const tabs = [...document.querySelectorAll('.tab')];
    const selects = [...document.querySelectorAll('select,input[type=text]')].map(s => ({
      id: s.id, labelled: !!s.getAttribute('aria-label') || !!s.getAttribute('label')
    }));
    const buttons = [...document.querySelectorAll('button')].map(b => ({
      id: b.id, txt: (b.textContent || '').trim().slice(0, 20), aria: b.getAttribute('aria-label')
    }));
    const clickableNoKey = [...document.querySelectorAll('.cell')].slice(0, 1).map(c => c.getAttribute('tabindex'));
    return {
      tabCount: tabs.length,
      tabAria: tabs.map(t => t.getAttribute('aria-selected')).join(','),
      views: [...document.querySelectorAll('.view')].map(v => v.id),
      unlabelledSelects: selects.filter(s => !s.labelled),
      unlabelledButtons: buttons.filter(b => !b.txt && !b.aria),
      cellTabindex: clickableNoKey,
      cellTotal: document.querySelectorAll('.cell').length
    };
  });
  console.log('=== a11y ===');
  console.log(JSON.stringify(a11y, null, 2));

  // 3. overflow / clipping at multiple widths
  for (const w of [1400, 1100, 900, 720, 600, 420]) {
    await page.setViewport({ width: w, height: 800 });
    await page.evaluate(() => document.querySelector('[data-tab="table"]').click());
    const r = await page.evaluate(() => {
      const pt = document.getElementById('pt');
      const wrap = document.getElementById('table-wrap') || document.querySelector('.table-wrap');
      return {
        ptWidth: pt.getBoundingClientRect().width,
        viewport: window.innerWidth,
        docScrollX: document.documentElement.scrollWidth > window.innerWidth,
        legendOverflow: document.querySelector('.legend').getBoundingClientRect().width > window.innerWidth,
        cellSize: getComputedStyle(document.documentElement).getPropertyValue('--cell').trim()
      };
    });
    console.log(`w=${w} pt=${r.ptWidth} cell=${r.cellSize} docOverflowX=${r.docScrollX} legendOverflow=${r.legendOverflow}`);
    await page.screenshot({ path: __dirname + `/rev_${w}.png` });
  }

  // 4. tool calculators: run every tool with defaults and with garbage input
  await page.setViewport({ width: 1400, height: 1200 });
  await page.evaluate(() => document.querySelector('[data-tab="tools"]').click());
  const toolIds = await page.evaluate(() => [...document.querySelectorAll('#tools-view [id^="t_"], #tools-view .tool')].map(e => e.id || e.className));
  console.log('=== tools ===');
  console.log(toolIds.join(', '));

  const toolResults = await page.evaluate(() => {
    const out = [];
    document.querySelectorAll('#tools-view .tool-out, #tools-view .out, #tools-view .result').forEach(n => {
      out.push((n.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 120));
    });
    return out;
  });
  console.log('outputs: ' + toolResults.length);
  toolResults.forEach(t => console.log('  ' + t));

  await browser.close();
  console.log('=== logs ===');
  logs.forEach(l => console.log(l));
})();
