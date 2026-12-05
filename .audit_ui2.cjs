const puppeteer = require('puppeteer');
(async () => {
  const browser = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'] });
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push('PAGEERROR: ' + e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push('CONSOLE: ' + m.text()); });
  await page.goto('file:///Users/mymac/tt/periodic-table.html', { waitUntil: 'networkidle0' });
  await new Promise(r => setTimeout(r, 400));

  // duplicate ids
  const dupIds = await page.evaluate(() => {
    const seen = {}; document.querySelectorAll('[id]').forEach(el => seen[el.id] = (seen[el.id]||0)+1);
    return Object.keys(seen).filter(k => seen[k] > 1);
  });
  console.log('duplicate ids:', dupIds.length ? dupIds.join(', ') : 'none');

  // temperature unit select affects displayed values consistently
  const tempConsistency = await page.evaluate(() => {
    document.getElementById('tempUnit').value = 'C';
    document.getElementById('tempUnit').dispatchEvent(new Event('change'));
    renderTable();
    const cellText = document.querySelector('.cell[data-z="26"] .val').textContent;
    const legend = document.getElementById('legend').textContent;
    showDetail(26);
    const d = document.getElementById('dossier').textContent;
    return { cellText, legendHasC: legend.includes('°C'), dossierMelt: (d.match(/Melting point[^0-9]*([0-9.]+)/)||[])[1], hasDegC: d.includes('°C'), hasK: /[0-9]+ K/.test(d) };
  });
  console.log('temperature unit consistency:', JSON.stringify(tempConsistency));

  // US units toggle
  const usUnits = await page.evaluate(() => {
    document.getElementById('unitsSys').value = 'US';
    document.getElementById('unitsSys').dispatchEvent(new Event('change'));
    renderTable();
    showDetail(26);
    return { cellVal: document.querySelector('.cell[data-z="26"] .val').textContent, densityInDossier: (document.getElementById('dossier').textContent.match(/Density.{0,30}/)||[''])[0], legend: document.getElementById('legend').textContent.slice(0,80) };
  });
  console.log('US unit mode:', JSON.stringify(usUnits));
  await page.evaluate(() => { document.getElementById('unitsSys').value='SI'; document.getElementById('unitsSys').dispatchEvent(new Event('change')); });

  // saved filters round trip
  const saved = await page.evaluate(() => {
    document.getElementById('saveName').value = 'refractory test';
    state.search = 'mp>1800'; state.colorBy = 'phase'; renderTable();
    document.getElementById('saveFilter').click();
    const chips = [...document.querySelectorAll('#savedChips .chip')].map(c => c.textContent.trim());
    return { chips, count: state.saved.length };
  });
  console.log('saved filter round trip:', JSON.stringify(saved));

  // share link produces a hash
  const share = await page.evaluate(() => {
    document.getElementById('shareBtn').click();
    return location.hash.slice(0, 80);
  });
  console.log('share hash:', share || '(empty)');

  // CSV export works (intercept download)
  const csv = await page.evaluate(() => {
    let captured = null;
    const origCreate = URL.createObjectURL;
    URL.createObjectURL = (blob) => { captured = 'blob'; return origCreate(blob); };
    document.getElementById('exportBtn').click();
    URL.createObjectURL = origCreate;
    return captured;
  });
  console.log('CSV export triggered:', csv);

  console.log('errors:', errors.length ? JSON.stringify(errors) : 'none');
  await browser.close();
})();
