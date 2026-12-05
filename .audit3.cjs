const puppeteer = require('puppeteer');
(async () => {
  const b = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'] });
  const p = await b.newPage();
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto('file:///Users/mymac/tt/periodic-table.html', { waitUntil: 'domcontentloaded' });
  await new Promise(r => setTimeout(r, 600));

  // find where NaN appears in N dossier with context
  const ctx = await p.evaluate(() => {
    showDetail(BY_S.get('N'));
    const out = [];
    document.querySelectorAll('#dossier .dbody .db, #dossier h5, #dossier table tr').forEach(node => {
      if (/NaN/.test(node.textContent)) out.push(node.textContent.slice(0, 160));
    });
    return out;
  });
  console.log('N dossier NaN rows:', JSON.stringify(ctx));

  // chem tab NaN context
  await p.evaluate(() => document.querySelector('.tab[data-tab="chem"]').click());
  await new Promise(r => setTimeout(r, 400));
  const chemNaN = await p.evaluate(() => [...document.querySelectorAll('#chem-view *')].filter(e => !e.children.length && /NaN/.test(e.textContent)).map(e => e.parentElement.textContent.slice(0,140)));
  console.log('CHEM NaN:', JSON.stringify(chemNaN));

  // data tab NaN context
  await p.evaluate(() => document.querySelector('.tab[data-tab="data"]').click());
  await new Promise(r => setTimeout(r, 600));
  const dataNaN = await p.evaluate(() => [...document.querySelectorAll('#data-view tbody tr')].filter(r => /NaN/.test(r.textContent)).slice(0,5).map(r => r.textContent.slice(0,200)));
  console.log('DATA NaN rows:', JSON.stringify(dataNaN));

  // compare panel
  const cmp = await p.evaluate(() => {
    state.compare = [1, 8, 26, 79, 118]; renderCompare();
    const cp = document.getElementById('cp'); cp.classList.add('active');
    const txt = cp.innerText;
    return { bad: (txt.match(/NaN|undefined|Infinity/g)||[]).slice(0,10), sample: txt.slice(0, 400) };
  });
  console.log('COMPARE:', JSON.stringify(cmp));

  const shells = await p.evaluate(() => ['H','He','Fe','Cu','La','U','Xe','Na','Cl','W','Pt','Ce','Gd'].map(s => { const e = BY_S.get(s); return s+' ec='+e.ec+' shells='+JSON.stringify(e.shells)+' unpaired='+e.unpaired+' mu='+e.mu_eff+' chi='+e.mu_chi; }));
  console.log('SHELLS:\n  ' + shells.join('\n  '));
  await b.close();
  console.log('ERRORS', errs);
})();
