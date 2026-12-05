const puppeteer = require('puppeteer-core');
(async () => {
  const b = await puppeteer.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:'new',args:['--no-sandbox']});
  const p = await b.newPage();
  p.on('pageerror', e => console.log('PAGEERROR', e.message));
  p.on('console', m => { if (m.type() === 'error') console.log('CONSOLE', m.text().slice(0,200)); });
  await p.goto('file:///Users/mymac/tt/periodic-table.html', {waitUntil:'networkidle0'});
  await p.evaluate(() => document.querySelector('[data-tab="phys"]').click());
  console.log(await p.evaluate(() => {
    const t = [...document.querySelectorAll('#phys-view .qr-section')].find(s => s.querySelector('h4').textContent.includes('Neutron'));
    return t.textContent.replace(/\s+/g,' ').slice(0, 700);
  }));
  await p.evaluate(() => { const c=[...document.querySelectorAll('.cell')].find(c=>c.querySelector('.sym').textContent==='Cd'); c.click(); });
  console.log(await p.evaluate(() => [...document.querySelectorAll('#db .di')].filter(d=>d.textContent.toLowerCase().includes('neutron')).map(d=>d.textContent)));
  await b.close();
})();
