const puppeteer = require('puppeteer');
(async () => {
  const b = await puppeteer.launch({ headless:'new', args:['--no-sandbox']});
  const p = await b.newPage();
  const errs=[]; p.on('pageerror',e=>errs.push(e.message));
  await p.goto('file:///Users/mymac/tt/periodic-table.html',{waitUntil:'domcontentloaded',timeout:30000});
  const r = await p.evaluate(() => {
    [26,47,79].forEach(z => document.querySelector('.cell[data-z="'+z+'"]').dispatchEvent(new MouseEvent('click',{shiftKey:true,bubbles:true})));
    const cp = document.getElementById('cp'); const rect = cp.getBoundingClientRect();
    return {comparing: document.body.classList.contains('comparing'), compare: state.compare, width: Math.round(rect.width), display: getComputedStyle(cp).display, rows: cp.querySelectorAll('tr').length, selCells: document.querySelectorAll('.cell.sel').length};
  });
  console.log('COMPARE:', JSON.stringify(r));
  // removal by second shift-click
  const r2 = await p.evaluate(() => {
    document.querySelector('.cell[data-z="47"]').dispatchEvent(new MouseEvent('click',{shiftKey:true,bubbles:true}));
    return {compare: state.compare, sel: document.querySelectorAll('.cell.sel').length};
  });
  console.log('AFTER REMOVAL:', JSON.stringify(r2));
  console.log('ERRORS:', errs);
  await b.close();
})().catch(e=>console.error('FAIL', e.message));
