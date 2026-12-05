const puppeteer = require('puppeteer');
(async () => {
  const browser = await puppeteer.launch({headless: 'new', args: ['--no-sandbox']});
  const page = await browser.newPage();
  page.on('pageerror', e => console.log('PAGEERROR:', e.message));
  await page.setViewport({width: 1200, height: 800});
  await page.goto('file:///Users/mymac/tt/periodic-table.html', {waitUntil: 'networkidle0'});

  const filt = await page.evaluate(() => {
    const out = {};
    ['halogen','alkali','noble','metal','nonmetal','metalloid','transition','lanthanide','actinide','gas','liquid','solid','natural','synthetic','stable','radioactive'].forEach(f => {
      state.filter = f; out[f] = matches('').length;
    });
    state.filter = '';
    return out;
  });
  console.log('FILTERS', JSON.stringify(filt));

  const qs = await page.evaluate(() => {
    const out = {};
    ['mp>1500','workfunction>4','wf<4','res<1e-6','half>1000','discover>1900','use=catalyst','name=iron','Fe','Fe2O3','!bp','mp 1000-2000','refractory','ferromagnetic','steel','gas'].forEach(q => out[q] = matches(q).length);
    return out;
  });
  console.log('QUERIES', JSON.stringify(qs));

  const temp = await page.evaluate(() => {
    document.getElementById('tempUnit').value = 'C';
    renderTable();
    switchTab('eng');
    const row = document.querySelector('#engTables table tr').textContent.trim();
    switchTab('trends');
    const trend = document.getElementById('trends-view').textContent.slice(0, 80);
    switchTab('phys');
    const phys = document.getElementById('phys-view').textContent.slice(0, 120);
    document.getElementById('cellValue').value = 'mp'; renderTable();
    const cell = document.querySelector('#pt .cell').textContent;
    document.getElementById('tempUnit').value = 'K';
    return {row, trend, phys, cell};
  });
  console.log('TEMP', JSON.stringify(temp));

  const tool = await page.evaluate(() => {
    switchTab('tools');
    const res = {};
    document.getElementById('formulaInput').value = 'Ca(OH)2'; tools.formula(); res.formula = document.getElementById('formulaResult').textContent.slice(0,120);
    document.getElementById('solM').value = '0.1'; document.getElementById('solV').value = '2'; tools.solution(); res.sol = document.getElementById('solResult').textContent;
    document.getElementById('pHConc').value = '0.01'; document.getElementById('pHKa').value = '4.76'; tools.pH(); res.ph = document.getElementById('phResult').textContent;
    document.getElementById('hlIso').value = '2'; document.getElementById('hlT').value = '1000'; tools.hl(); res.hl = document.getElementById('hlResult').textContent;
    document.getElementById('dilC1').value = '12'; document.getElementById('dilV1').value = '50'; document.getElementById('dilC2').value = '0.5'; tools.dil(); res.dil = document.getElementById('dilResult').textContent;
    document.getElementById('hcT').value = '500'; tools.hc(); res.hc = document.getElementById('hcResult').textContent;
    document.getElementById('cellV2').value = '1.1'; tools.cell(); res.cell = document.getElementById('cellResult').textContent;
    document.getElementById('gasP').value = '101.325'; document.getElementById('gasV').value = '22.414'; document.getElementById('gasT').value = '273.15'; tools.gas(); res.gas = document.getElementById('gasResult').textContent;
    document.getElementById('selCriteria').value = 'mp>1500 refractory'; tools.select(); res.select = document.getElementById('selResult').textContent.slice(0,150);
    document.getElementById('unitVal').value = '500'; document.getElementById('unitFrom').value = 'degC'; tools.unit(); res.unit = document.getElementById('unitResult').textContent;
    document.getElementById('actEl1').value = 'Zn'; document.getElementById('actEl2').value = 'Cu'; tools.activity(); res.act = document.getElementById('actResult').textContent.slice(0,120);
    return res;
  });
  console.log('TOOLS', JSON.stringify(tool, null, 1));

  const cmp = await page.evaluate(() => {
    const before = state.compare.slice();
    toggleCompare(3);
    const after = state.compare.slice();
    toggleCompare(3);
    return {before, after, now: state.compare.slice(), panel: document.getElementById('cp').style.display};
  });
  console.log('COMPARE', JSON.stringify(cmp));

  const derived = await page.evaluate(() => {
    const out = [];
    for (const s of ['Cu','Al','Fe','W','Na','Si','Ag','Au','C','Pd','H']) {
      const e = ELEMENTS.find(x => x.s === s); computeDerived(e);
      out.push({s, ve: e.ve, edens: e.edens, fermi: e.fermi, unf: e.unf, dn: e.dn, fn: e.fn, rich1000: e.rich, vp25d: e.vp25d, kalpha: e.kalpha, plasma: e.plasma, unpaired: e.unpaired});
    }
    return out;
  });
  console.log('DERIVED', JSON.stringify(derived));

  const vp = await page.evaluate(() => {
    const out = [];
    for (const s of ['Fe','Cu','W','N2'.replace('N2','N'),'Hg','C']) {
      const e = ELEMENTS.find(x => x.s === s);
      const fit = vpFit(e);
      out.push({s, bp: e.bp, A: fit && +fit.A.toFixed(2), B: fit && Math.round(fit.B), at298: vpAt(e, 298.15), at_bp: e.bp ? vpAt(e, e.bp) : null, dHvap_fit: fit ? +(fit.B * 8.314462 / 1000).toFixed(1) : null, dHvap: e.hv});
    }
    return out;
  });
  console.log('VP', JSON.stringify(vp, null, 1));

  await browser.close();
})();
