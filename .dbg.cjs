const puppeteer = require('puppeteer');
(async () => {
  const b = await puppeteer.launch({ head: 'new' });
  const p = await b.newPage();
  p.on('pageerror', e => console.log('ERR', e.message));
  await p.goto('file:///Users/mymac/tt/periodic-table.html', { waitUntil: 'networkidle2' });
  await p.setViewport({ width: 1400, height: 900 });
  const cell = await p.$('.cell[data-z="26"]');
  await cell.focus();
  const ae = await p.evaluate(() => document.activeElement.className + ' | ' + document.activeElement.getAttribute('data-z'));
  console.log('active after focus:', ae);
  await p.keyboard.press('ArrowDown');
  console.log('active after ArrowDown:', await p.evaluate(() => document.activeElement.getAttribute('data-z')));
  await p.keyboard.press('Enter');
  console.log('modal active:', await p.evaluate(() => document.getElementById('dp').classList.contains('active')));
  await p.keyboard.press('Escape');
  console.log('focus back:', await p.evaluate(() => document.activeElement.getAttribute('data-z')));

  await p.evaluate(() => { state.compare = [26, 79, 8]; renderCompare(); positionCompare(); });
  const cp = await p.evaluate(() => {
    const el = document.getElementById('cp');
    const r = el.getBoundingClientRect();
    return { cls: el.className, pos: getComputedStyle(el).position, w: r.width, h: r.height, x: r.x, y: r.y, display: getComputedStyle(el).display, children: el.children.length, html: el.innerHTML.slice(0, 200) };
  });
  console.log('compare panel:', JSON.stringify(cp));
  await b.close();
})();
