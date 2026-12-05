const puppeteer = require('puppeteer');
(async () => {
  const browser = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'] });
  const page = await browser.newPage();
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  await page.goto('file:///Users/mymac/tt/periodic-table.html', { waitUntil: 'networkidle0' });
  await page.evaluate(() => switchTab('tools'));
  await new Promise(r => setTimeout(r, 500));

  const outs = await page.evaluate(() => [...document.querySelectorAll('[id$="Out"]')].map(o => ({ id: o.id, text: o.textContent.replace(/\s+/g, ' ').trim() })));
  outs.forEach(o => console.log('[' + o.id + '] ' + (o.text.length > 400 ? o.text.slice(0, 400) + '...' : o.text)));
  console.log('errors:', errs);

  // edge-case inputs: empty fields, zero, negative, huge numbers
  const tests = [
    ['formulaIn', ''], ['formulaIn', 'H2O'], ['formulaIn', 'X9Y2'], ['formulaIn', 'Fe2O3.3H2O'],
    ['solM', '0'], ['solV', '-1'], ['gasT', '0'], ['gMass', ''], ['wireAwg', '0'], ['wireL', '0'],
    ['insD', '0'], ['alloyIn', 'Fe 50'], ['alloyIn', 'Cu88 Sn12'], ['alloyIn', 'iron 60 nickel 40'],
    ['pctIn', 'Fe70 Ni30'], ['vpT', '-5'], ['cellT', '0'], ['aTime', '']
  ];
  for (const [id, val] of tests) {
    const r = await page.evaluate(([id, val]) => {
      const inp = document.getElementById(id);
      if (!inp) return { id, missing: true };
      inp.value = val;
      inp.dispatchEvent(new Event('input'));
      const outId = id.replace(/In|Input$/, 'Out') || null;
      return { id, val, out: (document.querySelector('.calc') ? '' : '') };
    }, [id, val]);
    void r;
  }
  await new Promise(r => setTimeout(r, 300));
  const outs2 = await page.evaluate(() => [...document.querySelectorAll('[id$="Out"]')].map(o => ({ id: o.id, text: o.textContent.replace(/\s+/g, ' ').trim().slice(0, 200) })));
  console.log('\nAfter edge-case inputs:');
  outs2.forEach(o => console.log('[' + o.id + '] ' + o.text));
  console.log('errors:', errs);
  await browser.close();
})();
