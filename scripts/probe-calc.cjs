'use strict';
const PW_PATH = '/opt/homebrew/lib/node_modules/@playwright/cli/node_modules/playwright';
const pw = require(PW_PATH);
(async () => {
  const browser = await pw.chromium.launch({ channel: 'chrome' });
  const page = await browser.newPage();
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  await page.goto(require('url').pathToFileURL(require('path').resolve(__dirname, '..', 'periodic-table.html')).href, { waitUntil: 'load' });
  const r = await page.evaluate(() => {
    const out = {};
    switchTab('tools');
    // thermal stress: alloy vs element
    tools.tsA = '304 stainless'; tools.tsB = 'Al';
    tools.tsT1 = 20; tools.tsT2 = 200; tools.tsL = 1000; tools.tsMode = 'biaxial';
    thermalStressReport();
    out.stress_alloy = document.getElementById('tsOut').textContent.slice(0, 220);
    // thermal stress: pure element part
    tools.tsA = 'Al'; thermalStressReport();
    out.stress_elem = document.getElementById('tsOut').textContent.slice(0, 160);
    // polymer: should degrade gracefully
    tools.tsA = 'PEEK'; thermalStressReport();
    out.stress_polymer = document.getElementById('tsOut').textContent.slice(0, 160);
    // transient: alloy and element
    tools.trM = '304 stainless'; tools.trShape = 'plate'; tools.trL = 25; tools.trH = 500;
    tools.trT1 = 20; tools.trT2 = 200; tools.trF = 0.9;
    transientReport();
    out.trans_alloy = document.getElementById('trOut').textContent.slice(0, 220);
    tools.trM = 'Al'; transientReport();
    out.trans_elem = document.getElementById('trOut').textContent.slice(0, 220);
    // part weight with alloy
    tools.partM = 'Ti-6Al-4V'; tools.partShape = 'plate'; tools.partL = 300; tools.partW = 200; tools.partT = 10;
    partReport();
    out.part = document.getElementById('partOut').textContent.slice(0, 200);
    // matOptions coverage
    out.hasMatOpts = typeof matOptions === 'function';
    const sel = document.getElementById('tsB');
    out.tsB_selected = sel.value;
    out.tsB_options = sel.options.length;
    // --- new mechanical / electrical / civil tools ---
    tools.beamM = '304 stainless'; tools.beamSup = 'simple'; tools.beamL = 1000; tools.beamP = 1000;
    tools.beamShape = 'rect'; tools.beamB = 50; tools.beamH = 10;
    beamReport();
    out.beam = document.getElementById('beamOut').textContent.slice(0, 220);
    tools.beamSup = 'cant'; beamReport();
    out.beam_cant = document.getElementById('beamOut').textContent.slice(0, 140);
    tools.buckM = '304 stainless'; tools.buckEnd = 'pp'; tools.buckL = 1000; tools.buckShape = 'rect'; tools.buckB = 20; tools.buckH = 20;
    buckReport();
    out.buck = document.getElementById('buckOut').textContent.slice(0, 220);
    tools.torsM = '304 stainless'; tools.torsD = 20; tools.torsL = 500; tools.torsT = 50;
    torsReport();
    out.tors = document.getElementById('torsOut').textContent.slice(0, 200);
    tools.pcbW = 10; tools.pcbOz = 1; tools.pcbDT = 10; tools.pcbWhere = 'out';
    pcbReport();
    out.pcb = document.getElementById('pcbOut').textContent.slice(0, 180);
    tools.rebarD = 16; tools.rebarCover = 40; tools.rebarFy = 500; tools.rebarW = 200; tools.rebarFck = 30;
    rebarReport();
    out.rebar = document.getElementById('rebarOut').textContent.slice(0, 200);
    // fuzz: nonsense values must not produce NaN/Infinity in output
    for(const f of ['beamReport','buckReport','torsReport','pcbReport','rebarReport']){
      const vals = {beamReport:{beamL:0,beamP:-1,beamB:-5,beamH:0,beamShape:'circle',beamSup:'cant'},
                    buckReport:{buckL:-100,buckB:0,buckH:-1,buckEnd:'fc'},
                    torsReport:{torsD:0,torsL:-1,torsT:NaN},
                    pcbReport:{pcbW:-1,pcbOz:0,pcbDT:500},
                    rebarReport:{rebarD:-2,rebarCover:-1,rebarFy:0,rebarW:0,rebarFck:1}}[f];
      Object.assign(tools, vals);
      window[f]();
    }
    const fuzzOut = ['beamOut','buckOut','torsOut','pcbOut','rebarOut'].map(id => document.getElementById(id).textContent).join(' ');
    out.fuzz_nan = /NaN|Infinity/.test(fuzzOut);
    // --- spec sheet ---
    const fe = elByZ(26);
    const sheet = specSheet(fe);
    out.spec_len = sheet.length;
    out.spec_has_mass = sheet.includes('Atomic mass');
    out.spec_us = (state.units = 'US', specSheet(fe).slice(0, 80));
    state.units = 'SI';
    // --- CSV of materials table ---
    state.units = 'US'; renderMaterials();
    const mt = document.getElementById('matsTable');
    out.matsHeader = mt.querySelector('thead th:nth-child(5)').textContent;
    out.matsCsv = tableToCsv(mt).split('\n')[0].slice(0, 90);
    out.matsCsvRows = tableToCsv(mt).split('\n').length;
    state.units = 'SI'; renderMaterials();
    // --- hash sel param ---
    state.selected = 26; updateHash();
    out.hash_sel = location.hash.includes('sel=26');
    state.selected = null; updateHash();
    // --- US lengths in part report ---
    state.units = 'US';
    tools.partM = '304 stainless'; tools.partShape = 'plate'; tools.partL = 300; tools.partW = 200; tools.partT = 10;
    partReport();
    out.part_us = document.getElementById('partOut').textContent.slice(0, 160);
    state.units = 'SI';
    return out;
  });
  console.log(JSON.stringify(r, null, 1));
  console.log('pageerrors:', errs.length ? errs : 'none');
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });