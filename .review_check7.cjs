const puppeteer = require('puppeteer');
(async () => {
  const b = await puppeteer.launch({headless: 'new'});
  const p = await b.newPage();
  const errs = [];
  p.on('pageerror', e => errs.push('PAGEERROR: ' + e.message));
  await p.goto('file:///Users/mymac/tt/periodic-table.html', {waitUntil: 'networkidle0'});

  // 1. saved filter that carries a tab
  await p.evaluate(() => {
    document.getElementById('saveName').value = 'refractory on materials tab';
    document.getElementById('search').value = 'mp>1500';
    state.search = 'mp>1500'; state.tab = 'mats'; renderTable();
    document.getElementById('saveFilter').click();
  });
  await p.evaluate(() => document.querySelector('.chip[data-i="0"]').click());
  console.log('saved-chip click -> tab:', await p.evaluate(() => ({stateTab: state.tab, activeTab: document.querySelector('.tab.active').dataset.tab, matsViewDisplay: document.getElementById('mats-view').style.display, tableDisplay: document.getElementById('table-view').style.display})));

  // 2. "and" in a query
  await p.evaluate(() => { document.getElementById('search').value = 'en>2 and mp>1000'; document.getElementById('search').dispatchEvent(new Event('input')); });
  console.log('query "en>2 and mp>1000":', await p.evaluate(() => document.getElementById('count').textContent));
  await p.evaluate(() => { document.getElementById('search').value = 'en>2, mp>1000'; document.getElementById('search').dispatchEvent(new Event('input')); });
  console.log('query "en>2, mp>1000":', await p.evaluate(() => document.getElementById('count').textContent));

  // 3. query with unknown property name
  await p.evaluate(() => { document.getElementById('search').value = 'foo>3'; document.getElementById('search').dispatchEvent(new Event('input')); });
  console.log('query "foo>3":', await p.evaluate(() => document.getElementById('count').textContent));

  // 4. query with unit-ish text "melting point > 1000"
  await p.evaluate(() => { document.getElementById('search').value = 'melting point > 1000'; document.getElementById('search').dispatchEvent(new Event('input')); });
  console.log('query "melting point > 1000":', await p.evaluate(() => document.getElementById('count').textContent));

  // 5. copy-link hash content
  await p.evaluate(() => { state.search = 'refractory'; state.colorBy = 'tc'; state.cellValue = 'tc'; state.tempUnit = 'C'; state.units = 'US'; state.compare = [26, 78]; state.tab = 'eng'; updateHash(); });
  console.log('hash:', await p.evaluate(() => location.hash));

  // 6. resistivity cell formatting via UI select
  await p.evaluate(() => { document.getElementById('search').value = ''; state.search=''; document.getElementById('colorBy').value = 'res'; document.getElementById('colorBy').dispatchEvent(new Event('change')); document.getElementById('cellValue').value = 'res'; document.getElementById('cellValue').dispatchEvent(new Event('change')); });
  console.log('S resistivity cell:', await p.evaluate(() => document.querySelector('.cell[data-z="16"] .val').textContent));
  console.log('legend:', await p.evaluate(() => document.getElementById('legend').innerText.split('\n')[3]));

  // 7. data-tab sort with nulls + CSV export sanity (build the string in page)
  await p.evaluate(() => switchTab('data'));
  const csvHead = await p.evaluate(() => {
    const cols = DATA_COLS.concat(numProps()); const uniq = [...new Set(cols)];
    return {cols: uniq.length, dupRaw: cols.length - uniq.length, sample: ELEMENTS[0][DATA_COLS[0]]};
  });
  console.log('CSV columns:', JSON.stringify(csvHead));

  // 8. detail card: is the Wikipedia link present and valid?
  await p.evaluate(() => showDetail(elByZ(43)));
  const links = await p.evaluate(() => [...document.querySelectorAll('#dp a')].map(a => a.href).slice(0, 6));
  console.log('detail links:', links);

  console.log('errors:', errs.length ? errs : 'none');
  await b.close();
})();
