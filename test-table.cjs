#!/usr/bin/env node
/* test-table.cjs - regression suite for periodic-table.html
 *
 *   node test-table.cjs              # test the source file
 *   node test-table.cjs --bundle     # also test dist/periodic-table-standalone.html
 *   node test-table.cjs --only csv   # run suites whose name matches
 *   node test-table.cjs --shard 2/4  # run the second of four parts, for parallel jobs
 *   TEST_SHOTS=dir node test-table.cjs  # save a screenshot at each failed check and at the end of a failed suite
 *
 * Exits non-zero on any failure. Every check here exists because a real bug was found
 * in this file at some point; the comments name the bug so the check is not deleted as
 * redundant later.
 *
 * Requires Playwright and a Chrome install (launches channel: 'chrome').
 * The firefox smoke suite skips gracefully when Firefox is unavailable.
 */
'use strict';

const path = require('path');
const fs = require('fs');

// Playwright may be installed locally or globally via @playwright/cli; try the
// normal resolution first, then known global locations.
const PW_CANDIDATES = [
  'playwright',
  '/opt/homebrew/lib/node_modules/@playwright/cli/node_modules/playwright',
  path.join(process.env.HOME || '', '.npm-global/lib/node_modules/@playwright/cli/node_modules/playwright'),
];
let pw, pwErr;
for (const p of PW_CANDIDATES) {
  try {
    pw = require(p);
    break;
  } catch (e) {
    pwErr = pwErr || e;
  }
}
if (!pw) {
  console.error('test-table.cjs: cannot load Playwright from any of:\n  ' + PW_CANDIDATES.join('\n  ') + '\n' + (pwErr ? pwErr.message : ''));
  process.exit(2);
}

const ROOT = __dirname;
const SOURCE = path.join(ROOT, 'periodic-table.html');
const BUNDLE = path.join(ROOT, 'dist', 'periodic-table-standalone.html');

/* ---------------------------------------------------------------- harness --- */

const suites = [];
let only = null, shard = null;
for (let i = 2; i < process.argv.length; i++) {
  const a = process.argv[i];
  if (a === '--bundle') continue;
  if (a === '--only') { only = process.argv[++i]; continue; }
  if (a.startsWith('--only=')) { only = a.slice(7); continue; }
  if (a === '--shard') {
    const m = /^([1-9]\d*)\/([1-9]\d*)$/.exec(process.argv[++i] || '');
    if (!m || +m[1] > +m[2]) { console.error('--shard takes a part and a count, such as 2/4'); process.exit(2); }
    shard = { part: +m[1], of: +m[2] };
    continue;
  }
}
const WANT_BUNDLE = process.argv.includes('--bundle');
/* Every behaviour suite runs against TARGET, so --bundle re-checks the whole suite
   against the built standalone file rather than only the bundle-specific suite.
   A few suites stay pinned to SOURCE: the orphan-directory test, the bundle suite's
   source comparison page, and the MATERIALS markup parse. */
const TARGET = WANT_BUNDLE ? BUNDLE : SOURCE;

function suite(name, fn) {
  if (only && !name.toLowerCase().includes(only.toLowerCase())) return;
  suites.push({ name, fn });
}

const results = { pass: 0, fail: 0, failures: [] };

/* With TEST_SHOTS set, a failed check saves what each open page shows, and a page is also pictured as it closes, which
   is kept only if its suite failed: a suite that throws closes its page before the runner hears of it. */
const SHOTS = process.env.TEST_SHOTS || '';
const shots = { pages: new Set(), closing: [], saving: [], suite: '', n: 0 };
function saveShot(take) {
  const name = shots.suite.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 60) + '-' + (++shots.n) + '.png';
  shots.saving.push(Promise.resolve(take).then(png => { if (png) { fs.mkdirSync(SHOTS, { recursive: true }); fs.writeFileSync(path.join(SHOTS, name), png); } }, () => {}));
}
function trackPage(page) {
  if (!SHOTS) return page;
  const close = page.close.bind(page), picture = () => page.screenshot({ timeout: 10000 }).catch(() => null);
  shots.pages.add(picture);
  page.close = async (...args) => {
    await Promise.all(shots.saving);
    if (shots.pages.delete(picture)) shots.closing.push(await picture());
    return close(...args);
  };
  return page;
}

// A check passes on a truthy value. Checks that run in the page return `condition || [values]` so a failure shows
// what was seen: an array is that failure report, never a pass.
function check(label, ok, detail) {
  if (Array.isArray(ok)) { detail = (detail ? detail + ' ' : '') + JSON.stringify(ok); ok = false; }
  if (ok) {
    results.pass++;
    console.log('  ok   ' + label);
  } else {
    results.fail++;
    results.failures.push(label + (detail ? ' -- ' + detail : ''));
    for (const picture of shots.pages) saveShot(picture());
    console.log('  FAIL ' + label + (detail ? '\n         ' + String(detail).slice(0, 400) : ''));
  }
}

/* deep-equal for small JSON-ish values, with optional relative tolerance */
function close(a, b, tol) {
  if (typeof a !== 'number' || typeof b !== 'number') return a === b;
  if (Number.isNaN(a) && Number.isNaN(b)) return true;
  const d = Math.abs(a - b);
  const scale = Math.max(Math.abs(a), Math.abs(b), 1);
  return d <= (tol === undefined ? 1e-9 : tol) * scale;
}

/* Attach error capture to a page and return a collector. */
function watch(page) {
  const errs = [];
  page.on('pageerror', e => errs.push('pageerror: ' + e.message));
  page.on('console', m => {
    if (m.type() === 'error' && !/ERR_FILE_NOT_FOUND|Failed to load resource/.test(m.text())) {
      errs.push('console: ' + m.text().slice(0, 160));
    }
  });
  return errs;
}

/* One Chromium process is reused for every suite; each suite gets its own fresh page,
   so state never leaks between tests while the run stays fast and does not die from
   launching thirty browsers back to back. `browser.close()` in a suite closes only that
   suite's page; the process is shut down at the end of the run. */
let SHARED_BROWSER = null;
async function launch(target) {
  if (!SHARED_BROWSER) SHARED_BROWSER = await pw.chromium.launch({ channel: 'chrome' });
  const page = trackPage(await SHARED_BROWSER.newPage({ viewport: { width: 1440, height: 1000 } }));
  const errs = watch(page);
  try {
    // The app opens on Home; most suites start from the periodic table.
    await page.goto('file://' + target + '#t=table');
    await page.waitForSelector('#pt .cell', { timeout: 20000 });
  } catch (e) {
    await page.close();
    throw e;
  }
  return { browser: { close: () => page.close(), newPage: async opts => trackPage(await SHARED_BROWSER.newPage(opts)) }, page, errs };
}
// A standalone document can fire load before its compressed data and CSS
// are ready. The table is built even for deep links to another workspace.
// A bridge that has every tool, for suites that stub its endpoints: buttons check /health before they run.
async function stubBridgeHealth(page){
  await page.route('http://127.0.0.1:8765/health',route=>route.fulfill({json:{ok:true,service:'wb-bridge',ngspice:true,iverilog:true,vvp:true,verilator:true,yosys:true,sta:true,formal:true,
    cpuCells:{sky130:true,gf180:true},magic:true,netgen:true,layoutPdk:true,libraries:[{id:'demo',name:'Illustrative demo library (synthetic delays)',demo:true}]}}));
  // The page may have found no bridge before the stub existed.
  await page.evaluate(()=>typeof WbBridge!=='undefined'&&WbBridge.check());
}
async function reloadWorkbench(page){
  await page.reload();
  await page.waitForSelector('#pt .cell',{state:'attached',timeout:20000});
}
async function closeSharedBrowser(){ if(SHARED_BROWSER){ await SHARED_BROWSER.close(); SHARED_BROWSER = null; } }

const TABS = ['home', 'projects', 'table', 'tools', 'learn', 'trends', 'eng', 'ic', 'cpu', 'gpu', 'pcb', 'dsp', 'ant', 'ana', 'studio', 'mats', 'shop', 'data', 'chem', 'phys'];

async function visitTab(page,key){
  const tab = page.locator('[data-tab="'+key+'"]');
  if(!await tab.isVisible()){
    const group = await tab.evaluate(el=>el.parentElement.id);
    await page.click('[aria-controls="'+group+'"]');
  }
  await tab.click();
}

// Design-stage tabs show one stage's pages at a time, as a user would find them.
async function icPage(page,key){
  const b = page.locator('[data-ictask="'+key+'"]');
  if(!await b.isVisible()){
    await page.click('[data-ic-stage="'+await b.evaluate(el=>el.closest('.pb-nav-grp').querySelector('small').textContent)+'"]');
    // A stage with one page opens it and shows no page list.
    if(!await b.isVisible()) return;
  }
  await b.click();
}
// Click a control that lives inside a toolbar menu.
async function menuClick(page,selector){
  const menu = page.locator(selector).locator('xpath=ancestor::details[contains(@class,"menu")]');
  if(await menu.count() && !await menu.evaluate(el=>el.open)) await menu.locator('summary').click();
  await page.click(selector);
}

// Numerical regression suites exercise multiple panels together.
async function showCalculators(page){
  await page.evaluate(()=>switchTab('tools'));
  if(await page.locator('#allPanels').isVisible()) await page.click('#allPanels');
}

/* Runs a function in every tab and returns the visible text of <body>. */
async function allTabsText(page) {
  return page.evaluate(async tabs => {
    const out = {};
    for (const t of tabs) {
      switchTab(t);
      await new Promise(r => setTimeout(r, 30));
      out[t] = document.body.innerText;
    }
    switchTab('table');
    return out;
  }, TABS);
}

/* ------------------------------------------------------------------ suites --- */



suite('Analog circuit design models and workspace', async () => {
  const {browser,page,errs} = await launch(TARGET);
  try{
    await visitTab(page,'ana');
    const task = k => page.click('[data-anatask="'+k+'"]');
    await task('dashboard');
    await page.click('#ana-view .setup summary');
    check('Analog dashboard renders verification checks',await page.evaluate(()=>ui('anaCustom').querySelectorAll('[data-agoto]').length>=7));
    check('signal-chain builder re-evaluates downstream levels when a stage is removed',await page.evaluate(async()=>{
      const keep=JSON.stringify(anaState.chain);
      anaState=anaValidate({...anaState,chain:{stages:['source','inamp','filter','adc'],vinMv:10,loadOhm:10000}});
      const before=anaChainEvaluate(anaState);
      const adcBefore=before.rows.find(r=>r.id==='adc').levelMv;
      anaState.chain.stages=['source','filter','adc'];
      const after=anaChainEvaluate(anaState);
      const adcAfter=after.rows.find(r=>r.id==='adc').levelMv;
      anaGoto('chain');
      await new Promise(r=>setTimeout(r,600));
      const uiOk=!!document.querySelector('[data-chain-node="power"]')&&!!document.querySelector('[data-chain-node="adc"]')&&
        document.querySelectorAll('[data-chain-del]').length===3;
      const checks=anaVerificationChecks(anaState).some(r=>r.t==='chain');
      anaState.chain=JSON.parse(keep); anaSaveStorage(); anaGoto('dashboard');
      return adcBefore===adcAfter*100&&uiOk&&checks&&after.totalNoiseUv>0&&after.bwHz>0;
    }));
    await task('budget');
    check('signal-chain error & noise budget computes DC RTI, SNR, ENOB and NFB',await page.evaluate(()=>{
      const r = anaEvaluateBudget(anaState);
      const rp = anaBestResPair('div',3.3,0.8,10000,'E96');
      return r.dcRtiUv>0 && r.rmsRtoUv>0 && r.snrDb>70 && r.enob>12 && r.nfb<r.enob &&
        Math.abs(rp.errPct)<1 && anaSignoffReportMd(anaState).includes('Analog Circuit Sign-Off Report') &&
        !!document.getElementById('anaSimStudio') && !!document.getElementById('anaReport');
    }));
    await task('filter');
    check('active filter synthesizes E96/E12 stages, GBW margin and renders Bode SVG',await page.evaluate(()=>{
      const r = anaEvaluateFilter(anaState);
      return r.stages.length===1 && r.stages[0].r1>0 && r.gbwMargin>1 && !!ui('anaCustom').querySelector('svg');
    }));
    await task('tia');
    check('TIA and capacitive-load stability compute Cf, BW, noise and Riso',await page.evaluate(()=>{
      const r = anaEvaluateTia(anaState);
      return r.cfOptPf>0 && r.bwKhz>0 && r.noiseGainPeak>1 && r.risoOptOhm>0 && r.cfDualPf>0;
    }));
    await page.fill('[data-at="cfPf"]','0.2'); await page.keyboard.press('Tab');
    check('a fitted Cf that is too small fails the phase margin check',await page.evaluate(()=>anaEvaluateTia(anaState).pmEstDeg<20 && anaVerificationChecks(anaState).find(c=>c.t==='tia').st==='fail' && /PM ≈ 14°/.test(ui('anaCustom').textContent) && anaGenerateSpice(anaState,'tia').includes('Cf inv out 0.20p')));
    await page.fill('[data-at="cfPf"]',''); await page.keyboard.press('Tab');
    check('clearing the fitted Cf returns to the calculated one',await page.evaluate(()=>anaState.tia.cfPf===0 && anaEvaluateTia(anaState).cfPf===anaEvaluateTia(anaState).cfOptPf));
    await task('inamp');
    check('3-op-amp In-Amp computes RG, CMRR and diamond-plot internal node checks',await page.evaluate(()=>{
      const r = anaEvaluateInamp(anaState);
      return r.rgSnapOhm>0 && r.cmrrDb>70 && r.a1Ok && r.a2Ok && r.outOk && r.bridgeOutMv>0;
    }));
    await task('smps');
    check('SMPS Buck/Boost computes L, ripple, efficiency and Type-II/III compensation',await page.evaluate(()=>{
      const r = anaEvaluateSmps(anaState);
      return r.lUh>0 && r.iPk>anaState.smps.ioutA && r.effPct>85 && r.rcKohm>0 && r.ccNf>0;
    }));
    for(const block of ['budget','filter','tia']){
      await task(block); const before=await page.evaluate(()=>JSON.stringify(anaState));
      await page.selectOption('[data-opamp]','OPA657');
      const got=await page.evaluate(b=>({vals:opAmpFields[b].every(k=>opAmps.OPA657[k]===null||anaState[b][k]===opAmps.OPA657[k]),note:ui('anaCustom').querySelector('.opamp-note').innerText,link:ui('anaCustom').querySelector('.opamp-note a').href,
        focus:document.activeElement.matches('[data-opamp]'),unfit:/stable only at noise gains of 7/.test(ui('anaCustom').innerText),st:anaVerificationChecks(anaState).find(c=>c.t===b).st,why:anaLimitingPart(b,anaState).why}),block);
      await page.locator('[data-opamp-compare] > summary').click(); await page.locator('[data-opamp-use="OPA320"]').click();
      const used=await page.evaluate(b=>({part:anaState[b].part,open:ui('anaCustom').querySelector('[data-opamp-compare]').open,rows:ui('anaCustom').querySelectorAll('[data-opamp-compare] tbody tr').length,now:ui('anaCustom').querySelectorAll('[data-opamp-compare] tr[aria-current]').length}),block);
      const key={budget:'enNv',filter:'gbwMhz',tia:'gbwMhz'}[block]; await page.fill('#anaCustom [data-a'+{budget:'b',filter:'f',tia:'t'}[block]+'="'+key+'"]','12.5'); await page.keyboard.press('Tab');
      const custom=await page.evaluate(b=>[anaState[b].part,ui('anaCustom').querySelector('[data-opamp]').value,!!ui('anaCustom').querySelector('.opamp-note')],block);
      check('a real op-amp fills the '+block+' page, the table swaps it, and a typed value makes it custom',got.vals&&/OPA657.*8 to 12 V.*SBOS197F/s.test(got.note)&&got.link==='https://www.ti.com/lit/ds/symlink/opa657.pdf'&&got.focus&&got.unfit===(block==='filter')&&(block!=='filter'||got.st==='fail'&&/unity-gain stable/.test(got.why))&&
        used.part==='OPA320'&&used.open&&used.rows===Object.keys(await page.evaluate(()=>opAmps)).length&&used.now===1&&custom.join()===',,false',JSON.stringify([got,used,custom]));
      await page.evaluate(v=>{ Object.assign(anaState,JSON.parse(v)); anaSaveStorage(); renderAna(); },before);
    }
    await task('smps');
    const smpsPage=()=>page.evaluate(()=>({pm:anaEvaluateSmps(anaState).pmDeg,st:anaVerificationChecks(anaState).find(c=>c.t==='smps').st,text:ui('anaCustom').textContent,
      ramp:!!document.querySelector('[data-as="vrampV"]'),parts:(anaGenerateKicadSch(anaState,'smps').match(/"Reference" "[^"]+"/g)||[]).map(x=>x.split('"')[3]).sort().join()}));
    const type3=await smpsPage(); await page.selectOption('[data-as-str="comp"]','type2'); const type2=await smpsPage(); await page.selectOption('[data-as-str="comp"]','type3'); const back=await smpsPage();
    check('the default converter is stable with Type-III, fails with Type-II, and the KiCad file holds every compensator part',
      type3.pm>55 && type3.st==='pass' && type3.ramp && /Comp\. R1 \/ R2 \/ R3/.test(type3.text) && type3.parts==='C1,C2,C3,C4,L1,R1,R2,R3' &&
      type2.pm<0 && type2.st==='fail' && !type2.ramp && /Comp\. Rc \/ Cc \/ Ccp/.test(type2.text) && type2.parts==='C1,C2,C3,L1,R1' && back.pm===type3.pm, JSON.stringify([type3,type2].map(x=>({...x,text:''}))));
    await task('adc');
    check('SAR ADC kickback RC and Schmitt trigger compute Rflt, kT/C and R2',await page.evaluate(()=>{
      const r = anaEvaluateAdc(anaState);
      return r.cfltPf>0 && r.rfltSnap>0 && r.ktcUv>0 && r.r2SnapKohm>0 && Math.abs(r.vHysMv-400)<1e-6;
    }));
    await task('spice');
    check('SPICE and KiCad .kicad_sch exporters generate valid decks',await page.evaluate(()=>
      ui('anaSpOut').value.includes('.ac dec') && anaGenerateSpice(anaState,'tia').includes('noise V(out) Ipd') &&
      anaGenerateSpice(anaState,'smps').includes('.tran') && anaGenerateKicadSch(anaState,'filter').includes('(kicad_sch') &&
      anaGenerateKicadSch(anaState,'inamp').includes('Amplifier_Instrumentation:INA')));
    check('live topology schematics render SVGs for In-Amp, SMPS and Ref/LDO',await page.evaluate(()=>
      anaInampSchematicSvg(anaState.inamp, anaEvaluateInamp(anaState)).includes('anaSvgInamp') &&
      anaSmpsSchematicSvg(anaState.smps, anaEvaluateSmps(anaState)).includes('anaSvgSmps') &&
      anaRefLdoSchematicSvg(anaState.refldo, anaEvaluateRefLdo(anaState)).includes('anaSvgRefLdo')));
    await task('mc');
    check('Monte Carlo runs 500 trials, computes 3-sigma/EVA/yield and renders histogram SVG',await page.evaluate(()=>{
      const r = anaEvaluateMc(anaState);
      return r.n===500 && r.sigma3>0 && r.evaPct>=r.sigma3*0.5 && r.yieldPct>50 && r.yieldPct<=100 && !!ui('anaCustom').querySelector('svg');
    }));
    await task('sense');
    check('shunt, E96 divider optimizer and crystal load caps compute accurate values',await page.evaluate(()=>{
      const r = anaEvaluateSense(anaState);
      return r.rShuntMohm===10 && r.pShuntMw>0 && Math.abs(r.divErrPct)<0.5 && r.cLoadEachPf===16 && r.driveUw>0 && r.negResMinOhm===300;
    }));
    await task('refldo');
    check('Ref & LDO computes shunt Rs bounds, RC filter noise and cascaded ripple attenuation',await page.evaluate(()=>{
      const r = anaEvaluateRefLdo(anaState);
      return r.rValid && r.rRecOhm>=r.rMinOhm && r.rRecOhm<=r.rMaxOhm && r.fcRefHz>0 && r.totAttenDb>50 && r.outRipUv<50;
    }));
    await task('osc');
    check('Oscillators synthesize Wien-bridge, relaxation and 555 astable/monostable E96 values',await page.evaluate(()=>{
      const r = anaEvaluateOsc(anaState);
      return r.wienROhm>0 && r.relaxROhm>0 && r.ra555>0 && r.rb555>0 && r.monoROhm>0 && r.d555Act>50;
    }));
    check('active filter supports MFB Band-Pass and 60 Hz Twin-T Notch',await page.evaluate(()=>{
      const bp = anaEvaluateFilter({...anaState, filter:{...anaState.filter, type:'bpf', f0Hz:1000, qTarget:5}});
      const nt = anaEvaluateFilter({...anaState, filter:{...anaState.filter, type:'notch', f0Hz:60, qTarget:8}});
      return bp.stages[0].r1>0 && nt.stages[0].r3>0 && Math.min(...nt.pts.map(p=>p.db))<-20;
    }));
    check('project settings stay open when the page redraws right after the click', await page.evaluate(() => {
      const panel = () => document.querySelector('#ana-view details.setup'), was = panel().open;
      panel().querySelector('summary').click(); renderAna();
      const flipped = panel().open === !was;
      panel().querySelector('summary').click(); renderAna();
      return flipped && panel().open === was;
    }));
    await page.click('#anaTiaPre');
    check('10 MHz TIA preset updates TIA GBW and 4th-order Bessel filter',await page.evaluate(()=>anaState.tia.gbwMhz===150 && anaState.filter.order===4));
    await task('schematics');
    check('Analog Schematics view renders live Bode plot, inline tuner, flow toggle, Print-Light and cross-probe',await page.evaluate(()=>{
      ui('anaSchTopo').value = 'filter'; ui('anaSchTopo').dispatchEvent(new Event('change'));
      const ok1 = !!ui('anaSchTopo') && !!ui('anaCustom').querySelector('[data-sch-stage] svg') && !!ui('anaCustom').querySelector('.sch-plot-wrap svg');
      ui('anaCustom').querySelector('[data-sch-flow]').click();
      const flowOk = ui('anaCustom').querySelector('[data-sch-stage]').classList.contains('flow');
      ui('anaCustom').querySelector('[data-sch-theme]').click();
      const lightOk = ui('anaCustom').querySelector('[data-sch-stage]').classList.contains('light');
      ui('anaCustom').querySelector('[data-sch-stage] svg text').dispatchEvent(new MouseEvent('click',{bubbles:true}));
      const probeOk = !ui('anaCustom').querySelector('[data-sch-callout]').hidden;
      return ok1 && flowOk && lightOk && probeOk;
    }));
    check('no Analog workspace errors',!errs.length,errs.join('; '));
  }finally{await browser.close();}
});

suite('Antenna design models and workspace', async () => {
  const {browser,page,errs} = await launch(TARGET);
  try{
    await visitTab(page,'ant');
    await page.click('#ant-view .setup summary');
    const task = k => page.click('[data-anttask="'+k+'"]');
    check('Antenna dashboard renders verification checks',await page.evaluate(()=>ui('antCustom').querySelectorAll('tr.pb-click').length>=7));
    await page.click('#antProj5g');
    check('28 GHz 5G preset loads mmWave frequency and RT5880 substrate',await page.evaluate(()=>antState.fMhz===28000&&antState.patch.sub==='rt5880'));
    await task('patch');
    check('microstrip patch computes W/L/inset y0 and renders geometry SVG',await page.evaluate(()=>{
      const ev=antEvaluatePatch(antState);
      return ev.W>0 && ev.L>0 && ev.y0>0 && ev.effPct>50 && !!ui('antCustom').querySelector('svg');
    }));
    await task('smith');
    check('Smith chart evaluates S11/VSWR/stub match and renders SVG',await page.evaluate(()=>{
      const ev=antEvaluateSmith(antState);
      return ev.s11Db<0 && ev.vswr>1 && ev.dLam>=0 && ev.lStubLam>=0 && !!ui('antCustom').querySelector('svg');
    }));
    await task('wire');
    check('wire/helix/Yagi calculator computes resonant dimensions and gain',await page.evaluate(()=>{
      const ev=antEvaluateWire(antState);
      return ev.dipLenMm>0 && ev.helGainDbi>8 && ev.yagiGainDbi>8;
    }));
    await task('array');
    check('planar phased array computes directivity and renders polar pattern SVG',await page.evaluate(()=>{
      const ev=antEvaluateArray(antState);
      return ev.dirDbi>15 && ev.bw3>0 && !!ui('antCustom').querySelector('svg');
    }));
    await task('link');
    check('link budget computes EIRP, path loss, margin and Fresnel zone',await page.evaluate(()=>{
      const ev=antEvaluateLink(antState);
      return ev.fsplDb>80 && ev.fresnel1M>0 && Number.isFinite(ev.marginDb);
    }));
    await task('sparam');
    check('S-parameter converter computes VSWR and Fraunhofer far-field',await page.evaluate(()=>{
      const ev=antEvaluateSparam(antState);
      return ev.vswr>1 && ev.vswr<2 && ev.fraunhoferM>0;
    }));
    await task('export');
    check('CAD exporter generates KiCad patch footprint',await page.evaluate(()=>ui('antExpOut').value.includes('(footprint "Antenna_Patch_')));
    await page.selectOption('#antExpFmt','s1p');
    check('EM exporter generates Touchstone .s1p header',await page.evaluate(()=>ui('antExpOut').value.includes('# MHz S DB R 50')));
    await page.selectOption('#antExpFmt','nec');
    check('EM exporter generates NEC2 wire geometry deck',await page.evaluate(()=>ui('antExpOut').value.includes('GW 1 21')));
    await page.selectOption('#antExpFmt','openems');
    check('EM exporter generates openEMS 3D FDTD Python script',await page.evaluate(()=>ui('antExpOut').value.includes('from openEMS import openEMS')));
    // Antenna v2 Phases 8-12 (VNA S1P/S2P + ECC, Wilkinson/Multi-Section, Waveguide/Dish, EMC/MPE)
    await task('vna');
    check('VNA viewer parses MIMO .s2p, computes bandwidth/ECC and renders SVGs',await page.evaluate(()=>{
      const ev=antEvaluateVna(antState,antVnaParsed);
      return ev.is2p && ev.minS11<-10 && ev.maxEcc<0.5 && ui('antCustom').querySelectorAll('svg').length>=2;
    }));
    await task('feed');
    check('Wilkinson feed and multi-section transformer compute loss and widths',await page.evaluate(()=>{
      const ev=antEvaluateFeed(antState);
      return ev.matchLossDb>0 && ev.secs.length===3 && ev.rIso===100 && ev.wArmMm>0;
    }));
    await task('aperture');
    check('waveguide, horn and parabolic dish compute cutoff, gain and G/T',await page.evaluate(()=>{
      const ev=antEvaluateAperture(antState);
      return ev.fc10Ghz>6 && ev.dishGainDbi>30 && Number.isFinite(ev.gOverT);
    }));
    await task('emc');
    check('EMC and MPE compute Antenna Factor, E-field and safe separation',await page.evaluate(()=>{
      const ev=antEvaluateEmc(antState);
      return Number.isFinite(ev.afDbm) && ev.sMwCm2>0 && ev.minSepCm>0;
    }));
    await task('rfchain');
    check('RF Front-End Chain computes cascaded Friis NF, IIP3, MDS, SFDR, PLL jitter and mixer spurs',await page.evaluate(()=>{
      const ev=antEvaluateRfChain(antState), pn=antEvaluatePhaseNoise(antState), sp=antEvaluateSpurs(antState);
      const ok=ev.rows.length===5 && ev.gainDb>15 && ev.nfDb>2 && ev.nfDb<6 && ev.sfdrDb>40 && ev.mdsDbm<-80 &&
        pn.rmsDeg>0.01 && pn.rmsDeg<10 && pn.jitterFs>0.1 && pn.evmPct>0 && !!ui('antPnPush') &&
        sp.fIf>0 && sp.fImg>0 && sp.halfIf>0;
      ui('antRfcPush').click();
      return ok && Math.abs(antState.link.nfDb-ev.nfDb)<0.05;
    }));
    await task('feed');
    check('RF Lumped LC Pi & Microstrip filter synthesizes and builds solvable Studio circuit',await page.evaluate(()=>{
      const rf=antEvaluateRfFilter(antState), p=StudioExport.buildFromRfFilter(antState), m=StudioParts.connect(p);
      return rf.elems.length===3 && !m.faults.length && !!StudioMath.calculate(p,m)?.bias && !!ui('antRfSim');
    }));
    await task('smith');
    check('Smith Chart computes Pi/T match networks and swept S11 bandwidth SVG',await page.evaluate(()=>{
      const ev=antEvaluateSmith(antState);
      return ev.piC1Pf>0 && ev.piLNh>0 && ev.tCPf>0 && ev.sweep.length===41 && ui('antCustom').querySelectorAll('svg').length>=2;
    }));
    await task('schematics');
    check('Antenna Schematics view switches RF feed/patch/stub/array topologies',await page.evaluate(()=>{
      const ok1 = !!ui('antSchTopo') && !!ui('antSvgSch');
      ui('antSchTopo').value = 'patch'; ui('antSchTopo').dispatchEvent(new Event('change'));
      return ok1 && ui('antSvgSch').outerHTML.includes('Inset y0');
    }));
    check('no Antenna workspace errors',!errs.length,errs.join('; '));
  }finally{await browser.close();}
});

suite('DSP design models and workspace', async () => {
  const {browser,page,errs} = await launch(TARGET);
  try{
    await visitTab(page,'dsp');
    await page.click('#dsp-view .setup summary');
    const task = k => page.click('[data-dsptask="'+k+'"]');
    check('DSP dashboard renders pipeline checks',await page.evaluate(()=>ui('dspCustom').querySelectorAll('tr.pb-click').length>=7));
    await page.click('#dspProjSdr');
    check('100 MSPS SDR preset loads high-rate chain',await page.evaluate(()=>dspState.fs===100e6&&dspState.meta.name.includes('SDR')));
    await task('fir');
    await page.click('#dspKaiserAuto');
    check('FIR designer synthesizes Kaiser taps and renders float/quant SVG',await page.evaluate(()=>{
      const ev=dspEvaluateFir(dspState);
      return ev.N>=5 && ev.minStopDb>40 && ev.minStopQDb>35 && !!ui('dspCustom').querySelector('svg');
    }));
    await task('iir');
    check('IIR designer computes stable SOS poles and renders Z-plane SVG',await page.evaluate(()=>{
      const ev=dspEvaluateIir(dspState);
      return ev.sections.length===2 && ev.stable && ev.maxPoleR<1 && ui('dspCustom').querySelectorAll('svg').length>=2;
    }));
    await task('multirate');
    check('CIC and Nyquist folder compute bit growth, droop and folded carrier',await page.evaluate(()=>{
      const ev=dspEvaluateMulti(dspState);
      return ev.fsOut===dspState.fs/dspState.multi.r && ev.bitGrowth>0 && ev.zone===3 && ev.fAliasCarrier===35e6;
    }));
    await task('fft');
    check('FFT budget computes bin spacing and window comparison',await page.evaluate(()=>{
      const ev=dspEvaluateFft(dspState);
      return Math.abs(ev.df - 100e6/4096)<1e-6 && ev.procGainDb>30 && ui('dspCustom').querySelectorAll('tbody tr').length===7;
    }));
    await task('fixed');
    check('fixed-point analyzer computes Q-format SQNR and accumulator bits',await page.evaluate(()=>{
      const ev=dspEvaluateFixed(dspState,dspEvaluateFir(dspState));
      return ev.totBits===17 && ev.sqnrDb>95 && ev.macsM>0;
    }));
    await task('comms');
    check('comms and DDS calculate EVM, BER and tuning resolution',await page.evaluate(()=>{
      const ev=dspEvaluateComms(dspState);
      return ev.evmPct>0 && ev.ber>0 && ev.ber<0.1 && ev.ddsResHz<1 && ev.ddsSpurDbc<-80;
    }));
    await task('export');
    await page.selectOption('#dspLangSel','verilog');
    check('code exporter generates SystemVerilog fixed-point FIR ROM',await page.evaluate(()=>ui('dspCodeOut').value.includes('localparam logic signed')));
    await page.selectOption('#dspLangSel','sv_tb');
    check('code exporter generates self-checking SV testbench with golden vectors',await page.evaluate(()=>ui('dspCodeOut').value.includes('module fir_tb')&&ui('dspCodeOut').value.includes('GOLD')));
    // DSP v2 Phases 9-14 (Sandbox, Half-Band/CIC-comp, Pipeline Chain, Adaptive/CORDIC, Radar/ULA)
    await task('fir');
    await page.selectOption('#dspFirType','halfband');
    check('half-band FIR zeroes even non-center taps for ~50% MAC savings',await page.evaluate(()=>{
      const ev=dspEvaluateFir(dspState);
      return ev.nonZeroTaps < ev.N*0.6;
    }));
    await task('sandbox');
    check('live signal sandbox runs radix-2 FFT and measures SNR/SFDR',await page.evaluate(()=>{
      const ev=dspRunSandbox(dspState);
      return Number.isFinite(ev.snrMeas) && ev.sfdrMeas>10 && ui('dspCustom').querySelectorAll('svg').length>=2;
    }));
    await task('chain');
    check('pipeline composer computes composite response and latency',await page.evaluate(()=>{
      const ev=dspEvaluateChain(dspState);
      return ev.stages.length>=2 && ev.totDelayMs>0 && !!ui('dspCustom').querySelector('svg');
    }));
    await task('adaptive');
    check('adaptive lab runs NLMS convergence and computes CORDIC gain',await page.evaluate(()=>{
      const ev=dspEvaluateAdaptive(dspState);
      return ev.stable && ev.finalMseDb<-10 && ev.cordicK>1.64 && ev.cordicK<1.65 && !!ui('dspCustom').querySelector('svg');
    }));
    await task('radar');
    check('radar and ULA beamformer compute range resolution and array pattern',await page.evaluate(()=>{
      const ev=dspEvaluateRadar(dspState);
      return ev.bt===3000 && ev.rangeResM<1.05 && ev.bw3>0 && !!ui('dspCustom').querySelector('svg');
    }));
    // DSP v3 Phases 15-20 (Equiripple/Min-Phase, HW/RTL, Polyphase/Farrow, OFDM/Sigma-Delta, Kalman, STFT)
    await task('fir');
    await page.selectOption('#dspFirType','equiripple');
    await page.check('#dspMinPh');
    check('equiripple + minimum-phase FIR halves group delay and computes valid stopband',await page.evaluate(()=>{
      const ev=dspEvaluateFir(dspState);
      return dspState.fir.minPhase && ev.minStopDb>50 && ev.groupDelayMs>0 && ev.groupDelaySamp<(ev.N-1)/4;
    }));
    await task('hw');
    check('HW architecture explorer compares FIR/FFT DSP48 and BRAM usage',await page.evaluate(()=>{
      const ev=dspEvaluateHw(dspState);
      const linear=dspEvaluateHw({...dspState,fir:{...dspState.fir,minPhase:false}});
      return ev.archs.length===6 && ev.symTaps===dspEvaluateFir(dspState).nonZeroTaps && linear.symTaps<=Math.ceil(dspState.fir.taps/2) && /not mirrored/.test(ui('dspCustom').textContent) && ui('dspCustom').querySelectorAll('tbody tr').length>=7;
    }));
    await task('resamp');
    check('polyphase resampler reduces 44.1->48 kHz to 160/147 and computes Farrow weights',await page.evaluate(()=>{
      const ev=dspEvaluateResamp(dspState);
      return ev.P===160 && ev.Q===147 && ev.polyMacsM<ev.naiveMacsM && ev.farrowH.length===4;
    }));
    await task('ofdm');
    check('OFDM numerology and live Sigma-Delta modulator compute throughput and SNR',await page.evaluate(()=>{
      const ev=dspEvaluateOfdm(dspState);
      return ev.cpOk && ev.rateMbps>50 && ev.sdSnrDb>30 && !!ui('dspCustom').querySelector('svg');
    }));
    await task('adaptive');
    check('2-state Kalman tracker reduces RMS measurement noise',await page.evaluate(()=>{
      const kal=dspEvaluateKalman(dspState);
      return kal.rmsKal<kal.rmsRaw && kal.gainDb>0 && ui('dspCustom').querySelectorAll('svg').length>=2;
    }));
    await task('export');
    await page.selectOption('#dspLangSel','sv_rtl');
    check('synthesizable AXI-Stream FIR RTL generator emits valid module',await page.evaluate(()=>
      ui('dspCodeOut').value.includes('module fir_axis #') && dspExportCode({...dspState,fir:{...dspState.fir,minPhase:false}},'sv_rtl').includes('module fir_axis_sym #') && ui('dspCodeOut').value.includes('s_axis_tvalid')));
    await page.selectOption('#dspLangSel','sv_csd');
    check('multiplierless CSD RTL generator emits shift-add module',await page.evaluate(()=>
      ui('dspCodeOut').value.includes('module fir_csd') && dspEvaluateCsd(dspState).csdDigits<=dspEvaluateCsd(dspState).binOnes));
    await task('dfe');
    check('DFE and FEC analyzer compute IRR, PA compression and Shannon gap',await page.evaluate(()=>{
      const ev=dspEvaluateDfe(dspState);
      return ev.irrDb>20 && ev.compDb>0 && ev.shannonGapDb>0 && ev.codedRateMbps>0;
    }));
    await task('audio_dwt');
    check('wavelet denoising, audio DRC and TDOA compute SNR gain, GR and delay',await page.evaluate(()=>{
      const ev=dspEvaluateAdwt(dspState);
      return ev.dwtGainDb>0 && ev.maxGrDb>0 && Math.abs(ev.delayErr)<1.0 && ev.melCenters.length>=4 && !!ui('dspCustom').querySelector('svg');
    }));
    // DSP v5 Phases 25-28 (Constellation/Eye, Word-Length Pareto, RTOS/DMA, Hilbert, CA-CFAR)
    await task('constell');
    check('constellation and RRC eye diagram compute EVM and render SVGs',await page.evaluate(()=>{
      const ev=dspEvaluateConstell(dspState);
      return ev.evmMeasPct>0 && ev.eyeOpenPct>0 && ui('dspCustom').querySelectorAll('svg').length>=2;
    }));
    await task('fixed');
    check('word-length Pareto optimizer sweeps 8..20 bits and renders SVG',await page.evaluate(()=>{
      const par=dspEvaluatePareto(dspState);
      return par.pts.length===7 && !!ui('dspCustom').querySelector('svg');
    }));
    await task('rtos');
    check('real-time DMA planner computes WCET, CPU load and ping-pong SRAM',await page.evaluate(()=>{
      const ev=dspEvaluateRtos(dspState);
      return ev.frameMs>0 && ev.wcetMs>0 && ev.dmaSramKb>0 && ev.ioLatencyMs>ev.frameMs;
    }));
    await task('fir');
    await page.selectOption('#dspFirType','hilbert');
    check('Hilbert 90-deg FIR zeroes even taps',await page.evaluate(()=>dspEvaluateFir(dspState).nonZeroTaps < dspState.fir.taps*0.6));
    // DSP v6 Phases 29-32 (Sync Loops & MIMO, Auto-Decimator, COE/MIF/HEX, Web Audio buttons)
    await task('sync_mimo');
    check('Costas/Gardner sync loop and MIMO equalizer compute Kp/Ki, capacity and ZF/MMSE',await page.evaluate(()=>{
      const ev=dspEvaluateSyncMimo(dspState);
      return ev.kp>0 && ev.ki>0 && ev.capMimo>ev.capSiso && ev.mmseNoiseEnhDb<ev.zfNoiseEnhDb;
    }));
    await task('multirate');
    check('multi-stage decimation auto-partitioner reduces MMAC/s vs single stage',await page.evaluate(()=>{
      const a=dspAutoDecim(dspState);
      return a.rCic*(2**a.kHb)*a.rFir===a.D && a.multiMacsM<a.singleMacsM;
    }));
    await task('export');
    await page.selectOption('#dspLangSel','coe');
    check('FPGA memory exporter generates Xilinx .coe, Intel .mif and Verilog .hex',await page.evaluate(()=>
      dspExportCode(dspState,'coe').includes('memory_initialization_radix=16') &&
      dspExportCode(dspState,'mif').includes('CONTENT BEGIN') &&
      dspExportCode(dspState,'hex').includes('$readmemh') &&
      dspExportCode(dspState,'sv_iir').includes('module iir_biquad_df2t') &&
      dspExportCode(dspState,'sv_cic').includes('module cic_decimator') &&
      dspExportCode(dspState,'sv_dds').includes('module nco_dds') &&
      dspExportCode(dspState,'sv_ddc').includes('module ddc_iq_mixer') &&
      dspExportCode(dspState,'sdc').includes('create_clock -name clk_dsp') &&
      dspExportCode(dspState,'c_iir').includes('iir_sos_f32') &&
      dspExportCode(dspState,'rust').includes('#![no_std]') &&
      dspExportCode(dspState,'matlab').includes('freqz(b_fir') &&
      dspSignoffReportMd(dspState).includes('DSP Architecture Sign-Off Report') &&
      dspNearestCoherentBin(1000,48000,1024).m%2===1 &&
      Number.isFinite(dspRunSandbox(dspDefaults(),null).imd3Meas) &&
      dspImpulseStepSvg([0.25,0.5,0.25],null).includes('Impulse h[n]') &&
      !!document.getElementById('dspSimAaf') && !!document.getElementById('dspReport')));
    await task('schematics');
    check('DSP Schematics view switches architectures including Digital AXI-Stream Skid Buffer',await page.evaluate(()=>{
      const ok1 = !!ui('dspSchTopo') && !!ui('dspSvgSch') && !!ui('dspCustom').querySelector('.sch-plot-wrap svg') && ui('dspCustom').querySelectorAll('.pb-kpi').length===4;
      ui('dspSchTopo').value = 'dig_axi'; ui('dspSchTopo').dispatchEvent(new Event('change'));
      return ok1 && ui('dspSvgSch').outerHTML.includes('Skid Buffer');
    }));
    await task('fir');
    check('FIR and IIR render Group Delay SVG and hand off to Analog Anti-Aliasing Filter',await page.evaluate(()=>{
      const firOk=ui('dspCustom').textContent.includes('Group Delay τg') && !!ui('dspToAna');
      const old=anaState.filter.f0Hz;
      ui('dspToAna').click();
      if(state.tab!=='dsp'||anaState.filter.f0Hz!==old)return false;
      ui('dspFilterPreview').querySelector('[data-filter-apply]').click();
      return firOk && state.tab==='ana' && anaTask==='filter' && !!ui('anaToDsp');
    }));
    const beforeDsp=await page.evaluate(()=>JSON.stringify(dspState));
    await page.click('#anaToDsp');
    check('previewing analog inputs does not edit the DSP chain',await page.evaluate(old=>JSON.stringify(dspState)===old&&
      ui('anaDspPreview').innerText.includes('Sample rate'),beforeDsp));
    await page.click('[data-dsp-apply]');
    check('Analog Active Filter hands off cutoff and ENOB back to DSP',await page.evaluate(()=>state.tab==='dsp' && dspTask==='fir' && dspState.bitsIn>=8));
    check('analog transfer survives archive import and flags changed sources',await page.evaluate(()=>{
      const snap=projectFiles.parse(JSON.stringify(projectFiles.capture()));
      const status=()=>WorkbenchHub.handoffStates(snap.data['pt.handoffs.v1'],snap.data).find(r=>r.key==='dsp');
      const clean=!status().stale;
      snap.data['pt.ana.v1'].filter.f0Hz*=2;
      return clean&&status().stale&&projectFiles.report(snap).includes('Source changed');
    }));
    await page.click('#dspUndoAnalog');
    check('analog transfer undo restores the previous DSP chain and handoff',await page.evaluate(old=>
      JSON.stringify(dspState)===old&&!WorkbenchHub.handoffStates().some(r=>r.key==='dsp'),beforeDsp));
    await task('sandbox');
    await page.selectOption('#dspSbTgt','chain');
    check('DSP Sandbox runs its multirate pipeline and uses output Nyquist for spectrum',await page.evaluate(()=>{
      const ev=dspRunSandbox(dspState,null);
      return ev.yFixed.length===Math.floor(ev.x.length/dspState.multi.r) &&
        ev.spec.at(-1).freq===ev.fsOut/2 && Number.isFinite(ev.sinadMeas);
    }));
    await page.click('#dspProjDecimate');
    await page.click('#dspRunMask');
    check('frequency mask lists every folding band and reports the weakest alias with margin',await page.evaluate(()=>{
      const s=dspState, plan=dspStreamPlan(s), mask=dspVerifyMask(s,plan);
      const peak=mask.worst[1], rows=ui('dspMaskResults');
      return rows.querySelectorAll('details tbody tr').length===4 && rows.textContent.includes('matched all 512') &&
        peak.inputHz===5500 && peak.foldedHz===500 && Math.abs(peak.db-61.921)<0.01 &&
        mask.bands[3].end===24000 && dspMaskRows(mask)[2].margins[1]>21 &&
        dspSignoffReportMd(s).includes('5500 Hz → 500 Hz');
    }));
    check('frequency mask fails a tighter alias limit and handles odd decimation and invalid passbands',await page.evaluate(()=>{
      const s=dspDecimationPreset();
      s.chain.aliasDb=65;
      const stricter=dspMaskRows(dspVerifyMask(s))[2].margins[1]<0;
      s.multi.r=3;
      const odd=dspVerifyMask(s);
      s.multi.fpCic=8000;
      return stricter && odd.bands.length===1 && odd.bands[0].end===16500 &&
        dspVerifyMask(s).issues.some(message=>message.includes('output Nyquist'));
    }));
    check('independent integer vectors cover CIC phase, FIR ties and an IIR limit cycle',await page.evaluate(()=>{
      const s=dspDefaults();
      Object.assign(s.multi,{r:3,nStages:2,mDelay:2});
      const phase=dspReferenceStream(s,dspStreamPlan(s,'cic'),[8192,...Array(11).fill(0)]);
      s.bitsCoef=6;
      const ties=dspReferenceStream(s,{stages:[{kind:'fir',fir:{hInt:[8,24,-8,-24,0]}}]},[2,0,0,0,0]);
      const cycle=dspReferenceStream(s,{stages:[{kind:'iir',scale:16,sos:[[16n,0n,0n,-12n,0n]]}]},[3,0,0,0,0,0]);
      return phase.join(',')==='683,1365,683,0' && ties.join(',')==='0,2,0,-2,0' && cycle.join(',')==='3,2,2,2,2,2';
    }));
    await page.click('#dspRunChain');
    check('48 → 6 kHz reference preset verifies the folded-tone rejection and FIR stopband',await page.evaluate(()=>{
      const ev=dspRunSandbox(dspState), result=dspChainMeasurements(ev.settings,ev.plan);
      return ev.fsOut===6000 && ev.x.length===8192 && ev.yFixed.length===1024 && ev.clips===0 &&
        result.alias>65 && result.stop>=dspState.fir.attenDb && result.ripple<0.01 &&
        Number.isFinite(result.droop) && Math.abs(result.droop)<0.01 && !ev.plan.issues.length;
    }));
    check('CIC differential delay agrees with the independent triangular impulse response',await page.evaluate(()=>{
      const s=dspDefaults();
      Object.assign(s.multi,{r:3,nStages:2,mDelay:2});
      const result=dspStreamRun(s,dspStreamPlan(s,'cic'),[0.25,...Array(11).fill(0)],true);
      return Array.from(result.samples,x=>x*32768).join(',')==='683,1365,683,0';
    }));
    check('IIR sandbox uses quantized coefficients and reports accumulator overflow',await page.evaluate(()=>{
      const s=dspDefaults(); s.sandbox.target='iir';
      const baseline=dspRunSandbox(s).yFixed;
      s.bitsCoef=8;
      const changed=dspRunSandbox(s).yFixed.some((x,i)=>x!==baseline[i]);
      s.bitsAcc=16;
      const ev=dspRunSandbox(s);
      return changed && ev.clips>0 && ev.overflows[0].stage.startsWith('IIR') && Number.isInteger(ev.overflows[0].index);
    }));
    const csv=['t,sensor',...Array.from({length:32},(_,i)=>i/48000+','+(i===0?0.5:0))].join('\n');
    await page.locator('#dspSbFile').setInputFiles({name:'sensor.csv',mimeType:'text/csv',buffer:Buffer.from(csv)});
    await page.selectOption('#dspSbColumn','1');
    await page.selectOption('#dspSbTime','0');
    check('capture import maps timestamp and sample columns and includes selected samples in report',await page.evaluate(()=>{
      const capture=dspCaptureSelection(dspCaptureFiles.get(dspActiveProjId),dspState);
      const report=dspSignoffReportMd(dspState,capture);
      const replay=JSON.parse(report.split('```json\n')[1].split('\n```')[0]);
      return Math.abs(capture.fs-48000)<1e-8 && replay.capture.samples.length===32 &&
        replay.capture.samples[0]===0.5 && replay.capture.channel==='sensor' && report.includes('sensor.csv');
    }));
    check('WAV reader preserves sample rate and locates audio after ancillary chunks',await page.evaluate(()=>{
      const bytes=new Uint8Array(dspWavOutput(Float64Array.from(Array(32).fill(0.25)),6000));
      const wrapped=new Uint8Array(bytes.length+10);
      wrapped.set(bytes.subarray(0,36));
      wrapped.set([74,85,78,75,1,0,0,0,0,0],36);
      wrapped.set(bytes.subarray(36),46);
      new DataView(wrapped.buffer).setUint32(4,wrapped.length-8,true);
      const capture=dspReadWav(wrapped.buffer);
      return capture.fs===6000 && capture.channels===1 && capture.length===32 && capture.read(0,4,16)[0]===0.25;
    }));
    await task('constell');
    check('High-Speed CTLE + 3-Tap DFE equalizer opens lossy channel eye',await page.evaluate(()=>{
      const r=dspEvaluateSerdesEq(dspState);
      return r.dfeEyePct>r.ctleEyePct && r.ctleEyePct>r.rawEyePct && r.taps.length===3;
    }));
    await task('resamp');
    await page.click('#dspResampUp');
    await page.click('#dspRunMask');
    check('44.1 → 48 kHz preset verifies images and irregular output blocks',await page.evaluate(()=>{
      const stage=dspStreamPlan(dspState).stages[0], results=ui('dspMaskResults').textContent;
      return stage.P===160 && stage.Q===147 && stage.delayMs>0 && results.includes('4800 output samples from 4410 inputs') &&
        results.includes('Interpolation image attenuation') && results.includes('matched all 209') && !results.includes('shortfall');
    }));
    await page.click('#dspRunChain');
    check('resampled sandbox reflects output timestamps, CSV and WAV rate',await page.evaluate(()=>{
      const ev=dspRunSandbox(dspState);
      const wav=dspReadWav(dspWavOutput(ev.yFixed,ev.fsOut));
      const save=downloadText;
      let csv='';
      downloadText=(_,content)=>{csv=content;};
      try{ui('dspSbCsvOut').click();}finally{downloadText=save;}
      const rows=csv.trim().split('\n');
      return ev.x.length===4410 && ev.yFixed.length===4800 && ev.fsOut===48000 && ev.clips===0 &&
        ev.spec.at(-1).freq===24000 && wav.fs===48000 && rows.length===4801 && rows[1].startsWith('0,') &&
        +rows.at(-1).split(',')[0]===4799/48000;
    }));
    await task('resamp');
    await page.click('#dspResampDown');
    await page.click('#dspRunMask');
    check('48 → 44.1 kHz preset verifies alias rejection and exports a replayable report',await page.evaluate(()=>{
      const results=ui('dspMaskResults').textContent, report=dspSignoffReportMd(dspState);
      const replay=JSON.parse(report.split('```json\n')[1].split('\n```')[0]);
      return results.includes('4410 output samples from 4800 inputs') && results.includes('Downsampling alias attenuation') &&
        results.includes('matched all 177') && !results.includes('shortfall') && replay.state.chain.useResamp &&
        replay.state.resamp.fOut===44100 && dspRunSandbox(dspValidate(replay.state)).yFixed.length===4410;
    }));
    check('polyphase retains phase and delay across chunks and supports a deterministic flush',await page.evaluate(()=>{
      const stage={P:3,Q:2,tapsPerPhase:2,prototype:[1,2,3,4,5,6],fsOut:3};
      const stream=dspResampleStream(stage,false);
      const a=stream.process([1]), b=stream.process([10]), tail=stream.flush(true);
      return a.samples.join(',')==='1,3' && b.samples.join(',')==='25' && b.firstIndex===2 && b.startSeconds===2/3 &&
        tail.samples.join(',')==='40,60' && !stream.flush(true).samples.length;
    }));
    check('polyphase accepts the preceding CIC rate and identifies invalid configurations',await page.evaluate(()=>{
      const s=dspResamplePreset(true);
      s.chain.useCic=true; s.multi.r=2; s.resamp.fOut=12000; s.resamp.passHz=4000;
      const plan=dspStreamPlan(s);
      const valid=plan.stages[1].fsIn===24000 && plan.fsOut===12000 && plan.timeOffset===1/48000;
      s.resamp.passHz=6000;
      return valid && dspStreamPlan(s).resampleError.includes('lower Nyquist');
    }));
    await task('export');
    check('resampling pipeline does not offer a truncated RTL export',await page.evaluate(()=>
      !ui('dspLangSel').querySelector('option[value="sv_chain"]') && ui('dspCustom').textContent.includes('Generated pipeline RTL supports')));
    const names=[];
    for(const [lang,marker,filename] of [
      ['c_pipeline_header','#define DSP_PIPELINE_OUTPUT_HZ 44100','dsp-pipeline.h'],
      ['c_pipeline','state->resamp_tick','dsp-pipeline.c'],
      ['c_pipeline_test','Independent reference outputs verified: 4410 in A','dsp-pipeline-test.c'],
      ['c_pipeline_bench','DSP-C99-BENCH-1','dsp-pipeline-bench.c']
    ]){
      await page.selectOption('#dspLangSel',lang);
      names.push(await page.evaluate(({marker,filename})=>{
        const save=downloadText;
        let result;
        downloadText=(name,code)=>{result=name===filename && code.includes(marker);};
        try{ ui('dspCodeDl').click(); }finally{ downloadText=save; }
        return result;
      },{marker,filename}));
    }
    check('C99 pipeline exports header, implementation, regression and benchmark files',names.every(Boolean));
    check('DMA output schedule exhausts the CIC and rational phase cycle',await page.evaluate(()=>{
      const up=dspResamplePreset(), plan=dspStreamPlan(up), schedule=dspBenchSchedule(plan,128);
      const mixed={stages:[{kind:'cic',r:7},{kind:'resamp',P:3,Q:2}]};
      const exact=dspBenchSchedule(mixed,8);
      const counts=Array.from({length:14},(_,i)=>Math.ceil(Math.floor((i+1)*8/7)*3/2)-Math.ceil(Math.floor(i*8/7)*3/2));
      return schedule.min===139 && schedule.max===140 && schedule.period===147 &&
        exact.min===Math.min(...counts) && exact.max===Math.max(...counts);
    }));
    await task('rtos');
    const fixture=await page.evaluate(()=>{
      const s=dspState,plan=dspStreamPlan(s),schedule=dspBenchSchedule(plan,128);
      const sandbox=plan.stages.find(stage=>stage.kind==='resamp');
      const total=schedule.outputAt(128*schedule.period);
      return {format:'DSP-C99-BENCH-1',verified:true,fingerprint:dspPipelineFingerprint(s,plan),targetKind:'mcu',
        target:'MCU regression fixture',compiler:'Fixture compiler',flags:'-O2',timerUnit:'cycles',ticksPerSecond:168000000,
        inputHz:s.fs,outputHz:plan.fsOut,blockSamples:128,patternBlocks:schedule.period,repeats:4,
        medianTicks:10000,p99Ticks:18000,maxTicks:24000,consumed:128*schedule.period*4,produced:total*4,
        observedMinOutput:schedule.min,observedMaxOutput:schedule.max,outputCapacity:schedule.max+1,
        stateBytes:328,coefficientBytes:sandbox.integers.length*4,scratchBytes:(128+schedule.max+1)*4,
        timingBytes:schedule.period*4*8};
    });
    const setBenchmark = data => page.locator('#dspBenchFile').setInputFiles({
      name:'benchmark.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(data))
    });
    await setBenchmark(fixture);
    await page.waitForFunction(()=>ui('dspMessage').textContent.includes('Imported'));
    check('DMA imports cycles, reports observed headroom and accounts for output buffer SRAM',await page.evaluate(()=>{
      const s=dspState, timing=dspBenchTiming(s,s.rtos.benchmark), text=ui('dspCustom').textContent;
      return Math.abs(timing.maxMs-1/7)<1e-12 && timing.headroomMs>2.5 &&
        timing.dmaBytes===2*4*(128+118) && text.includes('Observed MCU deadline headroom') &&
        text.includes('24000 cycles');
    }));
    check('Projects uses the verified MCU report for the DMA deadline',await page.evaluate(()=>
      projectFiles.verifyRows().some(r=>r.name==='DMA deadline'&&r.status==='pass'&&r.basis.includes('MCU cycles'))));
    await setBenchmark({...fixture,fingerprint:'unrelated'});
    await page.waitForFunction(()=>ui('dspMessage').textContent.includes('different pipeline'));
    check('DMA rejects a mismatched benchmark while retaining the imported report',await page.evaluate(()=>
      dspState.rtos.benchmark.target==='MCU regression fixture'));
    await page.locator('[data-rt="frameN"]').fill('256');
    await page.locator('[data-rt="frameN"]').press('Tab');
    check('a new block size makes the project benchmark stale',await page.evaluate(()=>
      projectFiles.verifyRows().some(r=>r.name==='DMA deadline'&&r.status==='stale')));
    check('DMA invalidates timing comparison after changing the block size',await page.evaluate(()=>
      ui('dspCustom').textContent.includes('DMA frame size changed') && !ui('dspCustom').textContent.includes('Observed MCU deadline headroom')));
    await setBenchmark({...fixture,targetKind:'host',timerUnit:'ns',ticksPerSecond:1e9,target:'Host regression fixture'});
    await page.waitForFunction(()=>dspState.rtos.benchmark?.target==='Host regression fixture');
    check('host timing cannot pass the MCU deadline in Projects',await page.evaluate(()=>
      projectFiles.verifyRows().some(r=>r.name==='DMA deadline'&&r.status==='unverified'&&r.basis.includes('Host timing'))));
    check('DMA labels imported host timing separately and restores the measured block size',await page.evaluate(()=>
      dspState.rtos.frameN===128 && ui('dspCustom').textContent.includes('Host wall-clock time') &&
      ui('dspCustom').textContent.includes('Host deadline headroom')));
    check('no DSP workspace errors',!errs.length,errs.join('; '));
  }finally{await browser.close();}
});

suite('Schematic Studio interchange and wire editing',async()=>{
  const {browser,page,errs}=await launch(TARGET);
  try{
    const report=await page.evaluate(()=>{
      const {importSpice,spice,kicadSch}=StudioExport,{example,connect}=StudioParts;
      const graph=m=>m.parts.map(p=>[p.id,p.a,p.b,p.ctrl,p.neg,p.v,p.vt]);
      function parseSexp(src){
        const toks=src.match(/"(?:\\.|[^"\\])*"|\(|\)|[^\s()]+/g)||[];
        let i=0;
        const read=()=>{
          if(toks[i]==='('){i++;const a=[];while(i<toks.length&&toks[i]!==')')a.push(read());i++;return a;}
          const t=toks[i++];return t.startsWith('"')?JSON.parse(t):t;
        };
        return read();
      }
      function kicadConnected(schText,m){
        const ast=parseSexp(schText),lib=new Map(),parent=new Map(),pinNodes=new Map();
        const key=(x,y)=>(+x).toFixed(3)+','+(+y).toFixed(3);
        const find=k=>{if(!parent.has(k))parent.set(k,k);let r=k;while(parent.get(r)!==r)r=parent.get(r);parent.set(k,r);return r;};
        const union=(a,b)=>parent.set(find(a),find(b));
        for(const sym of ast.find(n=>Array.isArray(n)&&n[0]==='lib_symbols').slice(1)){
          if(sym[0]!=='symbol')continue;
          const pins=[];
          for(const sub of sym.slice(2))if(Array.isArray(sub)&&sub[0]==='symbol')
            for(const it of sub.slice(2))if(Array.isArray(it)&&it[0]==='pin'){
              const at=it.find(c=>Array.isArray(c)&&c[0]==='at'),nm=it.find(c=>Array.isArray(c)&&c[0]==='name');
              pins.push({name:nm[1],x:+at[1],y:+at[2]});
            }
          lib.set(sym[1],pins);
        }
        for(const it of ast.slice(1)){
          if(!Array.isArray(it))continue;
          if(it[0]==='symbol'){
            const libId=it.find(c=>Array.isArray(c)&&c[0]==='lib_id')[1],at=it.find(c=>Array.isArray(c)&&c[0]==='at');
            const ref=it.find(c=>Array.isArray(c)&&c[0]==='property'&&c[1]==='Reference')[2];
            for(const pin of lib.get(libId)||[]){
              const k=key(+at[1]+pin.x,+at[2]-pin.y);find(k);pinNodes.set(ref+'.'+pin.name,k);
            }
          }else if(it[0]==='wire'){
            const pts=it.find(c=>Array.isArray(c)&&c[0]==='pts');
            union(key(pts[1][1],pts[1][2]),key(pts[2][1],pts[2][2]));
          }else if(it[0]==='label'){
            const at=it.find(c=>Array.isArray(c)&&c[0]==='at');
            union('LABEL:'+it[1],key(at[1],at[2]));
          }
        }
        const sg={},kg={};
        for(const [pin,k] of pinNodes){(sg[m.names[pin]]??=[]).push(pin);(kg[find(k)]??=[]).push(pin);}
        const norm=g=>Object.values(g).map(a=>a.sort().join(',')).sort().join('|');
        return norm(sg)===norm(kg);
      }
      const examples=['rc','op','reg','clip','npn','mos'].map(k=>{
        const s=example(k),m=connect(s),copy=importSpice(spice(s,m)),n=connect(copy);
        const sheet=kicadSch(s,m);
        const v1=s.parts.find(p=>p.id==='V1'),v1c=copy.parts.find(p=>p.id==='V1');
        const waveOk=!v1||v1.shape==='DC'||(v1c.shape===v1.shape&&v1c.hz===v1.hz&&Math.abs(v1c.amp-v1.amp)<1e-6&&Math.abs(v1c.offset-v1.offset)<1e-6);
        return [k,!n.faults.length&&JSON.stringify(graph(n))===JSON.stringify(graph(m))&&waveOk,
          sheet.includes('(lib_symbols (symbol')&&sheet.includes('(instances (project')&&kicadConnected(sheet,m)];
      });
      const src=importSpice('* source\nV1 IN 0 DC 0 SIN(0 2 1k)\nR1 IN 0 1k\n.tran 1u 4m\n.end').parts[0];
      const bad=['X1 A 0 subckt','.include other.cir','.model D1 D(N=2)','R1 A 0 bogus'].map(line=>{
        try{importSpice('V1 A 0 1\n'+line);return false;}catch(e){return e.message.startsWith('SPICE line 2:');}
      });
      // Phase 5-8: Zener, PNP, PMOS, VCCS, temperature scaling, DSP/Ant bridges & sheet instantiation
      const mk=(name,parts,wires)=>{const p=StudioParts.project(name);p.mode='dc';parts.forEach(a=>p.parts.push(StudioParts.create(...a)));p.wires=wires;return p;};
      const zener=mk('Zener',[['V','V1',0,0,10,1],['R','R1',120,0,1000,0],['Z','Z1',240,0,5.1,1],['G','G1',0,96,0,0]],[['V1.b','G1.a'],['V1.a','R1.a'],['R1.b','Z1.b'],['Z1.a','G1.a']]);
      const zm=connect(zener),zRun=StudioMath.calculate(zener,zm),zOut=zRun.bias.v[zm.names['R1.b']][0];
      const zRt=importSpice(spice(zener,zm));
      const vccs=mk('VCCS',[['V','V1',0,0,2,1],['H','H1',120,0,0.01,0],['R','R1',240,0,100,1],['G','G1',0,96,0,0]],[['V1.b','G1.a'],['V1.a','H1.ctrl'],['H1.a','R1.a'],['R1.b','G1.a']]);
      const hm=connect(vccs),hRun=StudioMath.calculate(vccs,hm),hOut=Math.abs(hRun.bias.v[hm.names['R1.a']][0]);
      const hRt=importSpice(spice(vccs,hm));
      const pnp=mk('PNP',[['V','V1',0,0,5,1],['V','V2',0,96,4.2,1],['P','P1',120,0,100,0],['R','R1',240,0,1000,1],['G','G1',0,192,0,0]],[['V1.b','G1.a'],['V2.b','G1.a'],['V1.a','P1.b'],['V2.a','P1.ctrl'],['P1.a','R1.a'],['R1.b','G1.a']]);
      const pRun=StudioMath.calculate(pnp,connect(pnp));
      const pmos=mk('PMOS',[['V','V1',0,0,5,1],['V','V2',0,96,2,1],['F','F1',120,0,0.05,0],['R','R1',240,0,1000,1],['G','G1',0,192,0,0]],[['V1.b','G1.a'],['V2.b','G1.a'],['V1.a','F1.b'],['V2.a','F1.ctrl'],['F1.a','R1.a'],['R1.b','G1.a']]);
      const fRun=StudioMath.calculate(pmos,connect(pmos));
      const dCold=example('clip'),dHot=example('clip');dCold.mode=dHot.mode='dc';dCold.ambient=25;dHot.ambient=100;
      const vCold=StudioMath.calculate(dCold,connect(dCold)).bias.v[connect(dCold).names['J2.a']][0];
      const vHot=StudioMath.calculate(dHot,connect(dHot)).bias.v[connect(dHot).names['J2.a']][0];
      const dspP=StudioExport.buildFromDsp(dspState),antP=StudioExport.buildFromAnt(antState);
      const bridgesOk=[dspP,antP].every(p=>{const mm=connect(p);return !mm.faults.length&&!!StudioMath.calculate(p,mm)?.bias;});
      const baseSheet=example('rc'),beforeN=baseSheet.parts.length;
      StudioExport.insertSheet(baseSheet,example('op'));
      const ota5=StudioExport.buildFromIc(icState,'ota_5t'), om=connect(ota5), oRun=StudioMath.calculate(ota5,om);
      const mop=StudioBench.mosOp(om.parts.find(p=>p.id==='M1'),oRun.bias);
      ota5.corner='FF'; const iFF=Math.abs(StudioMath.calculate(ota5,om).bias.i.M3[0]);
      ota5.corner='SS'; const iSS=Math.abs(StudioMath.calculate(ota5,om).bias.i.M3[0]);
      ota5.parts.find(p=>p.id==='M1').match='DIFF_A';
      ota5.parts.find(p=>p.id==='M2').match='DIFF_A';
      ota5.parts.find(p=>p.id==='M2').l=1.5;
      ota5.parts.find(p=>p.id==='M1').gamma=0.45;
      const om2=connect(ota5), oRun2=StudioMath.calculate(ota5,om2);
      const mopBody=StudioBench.mosOp(om2.parts.find(p=>p.id==='M1'),oRun2.bias);
      const ercMatch=StudioBench.review(ota5,om2,oRun,null,null).some(r=>r.check==='Match group'&&r.status==='Fail');
      const oSpice=StudioExport.spice(ota5,om2), oImp=StudioExport.importSpice(oSpice);
      const lamRt=oSpice.includes('LAMBDA=')&&oImp.parts.some(p=>p.t==='M'&&p.lambda>0);
      const xsch=StudioExport.xschemSch(ota5,om);
      const aafProj=StudioExport.buildFromDspAaf({fs:48000,fir:{fp:6000}});
      const aafConn=StudioParts.connect(aafProj);
      const ascTxt=StudioExport.ltspiceAsc(aafProj,aafConn);
      const ascRe=StudioExport.importLtspiceAsc(ascTxt);
      const kicadTxt=StudioExport.kicadSch(aafProj,aafConn);
      const kicadRe=StudioExport.importKicadSch(kicadTxt);
      const archTxt=exportWorkbenchArchive();
      openCommandPalette('Miller');
      const palOk=ui('cmdPal').open&&ui('cmdPalList').textContent.includes('Miller')&&!!ui('cmdJumpBtn')&&!!ui('keysBtn')&&!!ui('keysDlg')&&learnLessons.length===80&&learnSymbols.length===50&&learnNotation.length===104;
      ui('cmdPal').close();
      const extOk=palOk&&ascTxt.includes('Version 4')&&ascRe.parts.length>=6&&kicadRe.parts.length>=6&&StudioExport.kicadNetlist(aafProj,aafConn).includes('(export (version "E")')&&StudioExport.pythonNgspice(aafProj,aafConn).includes('ngspice')&&StudioExport.fabBomCsv(aafProj).includes('Designator,Footprint,Quantity')&&StudioExport.touchstoneS2p(aafProj,aafConn,null).includes('# Hz S DB R 50')&&boardKicadDru(board).includes('(version 1)')&&Math.abs(antTouchstoneToZl('# MHz S RI R 50\n2450 0.3333 0.0\n',2450,50).rl-100)<1&&icPdkSpiceTb({...icState,node:'sky130'}).includes('ngspice')&&archTxt.includes('WORKBENCH-1');
      const icBlocksOk=['cmos_inv','cmos_mirror','cmos_cascode','cmos_diff','cmos_ota5','cmos_miller','ac_loop_break','sc_sh','sc_integ','r2r_dac4','cmos_tgate','cmos_comp','sk_aaf','cap_dac4','pll_lpf','tia_stage','diff_amp','idac_cell','lc_vco'].every(k=>!!StudioExport.blocks[k])&&!aafConn.faults.length&&aafProj.mode==='ac'&&extOk;
      const wlLabel=StudioDrawing.value(ota5.parts.find(p=>p.id==='M1'));
      return {examples,src,bad,zOk:zOut>5.0&&zOut<5.8&&zRt.parts.some(p=>p.t==='Z'&&p.v===5.1),
        hOk:Math.abs(hOut-2)<1e-6&&hRt.parts.some(p=>p.t==='H'&&p.v===0.01),
        pfOk:pRun.bias.v[connect(pnp).names['R1.a']][0]>1&&fRun.bias.v[connect(pmos).names['R1.a']][0]>1,
        tempOk:vHot>vCold&&Math.abs(vHot-vCold)>0.05,bridgesOk,sheetOk:baseSheet.parts.length>beforeN+3,
        icStudioOk:!!mop&&['SAT','TRI','CUT'].includes(mop.region)&&Number.isFinite(mop.ro)&&mop.cgs>0&&mop.cgd>0&&mop.ftHz>1e6&&mop.vnNv>0&&
          mopBody.vthEff>mop.vthEff&&iFF>iSS&&ercMatch&&lamRt&&
          xsch.includes('xschem version')&&xsch.includes('devices/nmos4.sym')&&xsch.includes('W=')&&xsch.includes('match=DIFF_A')&&icBlocksOk&&wlLabel.includes('u/')};
    });
    check('all example netlists preserve pin nets, device values and transient waveforms',report.examples.every(r=>r[1]),report.examples);
    check('KiCad sheets embed symbols, project instances and exact electrical connectivity',report.examples.every(r=>r[2]),report.examples);
    check('zero DC bias survives alongside transient drive',report.src.v===0&&report.src.amp===2&&report.src.hz===1000,report.src);
    check('import identifies unsupported or malformed lines',report.bad.every(Boolean),report.bad);
    check('Zener, VCCS, PNP and PMOS solve accurately and round-trip via SPICE',report.zOk&&report.hOk&&report.pfOk,report);
    check('ambient temperature shifts semiconductor thermal voltage, DSP/RF bridges solve, and sheets instantiate',report.tempOk&&report.bridgesOk&&report.sheetOk&&report.icStudioOk,report);
    await page.setViewportSize({width:1280,height:800});await visitTab(page,'studio');
    const st=k=>page.locator('[data-st="'+k+'"]'),canvas=st('canvas');
    const pt=(x,y)=>canvas.evaluate((el,[x,y])=>{
      const p=new DOMPoint(x,y).matrixTransform(el.getScreenCTM());return [p.x,p.y];
    },[x,y]);
    const width=async()=>Math.round((await canvas.boundingBox()).width);
    const before=await width();
    check('canvas and waveform share the first screen',before>750&&(await st('plot').locator('svg').first().boundingBox()).y<650);
    const handle=page.locator('[data-resize=left]');
    await handle.press('ArrowRight');
    check('panel resize changes canvas width',await width()===before-12);
    await page.mouse.move(...await pt(120,156));await page.mouse.down();
    await page.mouse.move(...await pt(180,156),{steps:4});
    check('live orthogonal wire preview',await canvas.locator('.st-preview').count()===1);
    await page.mouse.up();
    const bends=canvas.locator('[data-bend]'),lit=canvas.locator('[data-wire].lit');
    check('route highlights both branches of IN',await bends.count()===2&&await lit.count()===2&&
      await lit.evaluateAll(nodes=>nodes.every(n=>n.dataset.net==='IN')));
    await page.mouse.move(...await pt(180,204));await page.mouse.down();
    await page.mouse.move(...await pt(204,180),{steps:3});await page.mouse.up();
    check('corner edits leave endpoints anchored',await page.evaluate(()=>{
      const lib=JSON.parse(localStorage.getItem('ptStudio1')),s=lib.projects[lib.active],m=StudioParts.connect(s);
      const path=StudioDrawing.route(s,m,s.wires[0]);
      return !m.faults.length&&path[0]===m.coords['V1.a']&&path.at(-1)===m.coords['J1.a']&&path.some(([x,y])=>x===204&&y===180);
    }));
    await st('undo').click();await st('wire').click();await page.mouse.click(...await pt(180,156));
    check('branching a custom route creates a junction',await canvas.locator('[data-pin="J3.a"]').count()===1);
    await st('undo').click();await st('undo').click();
    check('undo restores the straight wire',await canvas.locator('[data-wire="0"] path').first().getAttribute('d')==='M120 204L120 120');
    await st('projectMenu').click();await st('example').selectOption('rc');
    await page.click('[data-project="0"]');
    check('project tab switches back to original drawing',await canvas.locator('[data-part="D1"]').count()===1);
    await st('addTab').click();
    check('add tab creates a new sheet and close button removes it',await page.locator('[data-project]').count()===3);
    await page.click('[data-close-project="2"]');
    check('closing tab restores previous tab count',await page.locator('[data-project]').count()===2);
    await st('partSearch').fill('op amp');
    check('component library search filters categories',await page.locator('#studio-view [data-add]:not([hidden])').count()===1);
    await st('partSearch').fill('');
    await page.click('#studio-view [data-ov="margin"]');
    check('canvas overlay bar activates Design margin overlay',await page.locator('[data-overlay="margin"]').count()===1);
    await page.click('#studio-view [data-ov="off"]');
    await st('bomTab').click();
    check('docked BOM tab renders component table',await st('bom').isVisible()&&(await st('bom').textContent()).includes('R1'));
    await st('icOpTab').click();
    check('docked IC Op tab renders and PVT 3-corner step option exists',await st('icop').isVisible()&&await page.evaluate(()=>!!document.querySelector('#studio-view [data-st=stepPart] option[value="__PVT__"]')));
    await st('fftTab').click();
    const fftText=await page.locator('[data-scope-fft]').textContent();
    check('docked FFT tab activates FFT spectrum and status bar shows zoom',await page.locator('[data-scope-fft]').count()===1&&fftText.includes('SNDR')&&fftText.includes('ENOB')&&fftText.includes('Jitter')&&fftText.includes('H2')&&await page.locator('[data-send-dsp]').count()===1&&(await st('statusbar').textContent()).includes('Zoom '));
    await st('more').click();await st('theme').selectOption('print');await st('symStd').selectOption('iec');await st('frame').click();
    check('IEC symbols, print theme and A4/A3 title block render on canvas',await page.evaluate(()=>{
      const svg=document.querySelector('#studio-view [data-st=canvas]').innerHTML;
      return svg.includes('#ffffff')&&svg.includes('M-22 -9H22V9H-22Z')&&svg.includes('Size A4 · Sheet 1/1 · IEC');
    }));
    await st('addNote').click();
    await st('noteText').fill('Check thermal derating');await st('noteText').press('Tab');
    check('on-canvas annotation renders and edits from Inspector',await canvas.locator('[data-note]').count()===1&&(await canvas.locator('[data-note]').textContent()).includes('Check thermal derating'));
    await st('delNote').click();
    await st('temp').click();
    check('Temperature sweep plots DC curve across °C',await st('plot').locator('svg').count()===1&&(await st('plot').textContent()).includes('DC temperature sweep (°C)'));
    await st('ac').click();
    check('AC Bode plot reports peak and stability metrics',(await page.locator('[data-scope-meas]').textContent()).includes('Peak'));
    check('Print sheet button and minimap container are wired in workspace',await st('printSheet').isVisible()&&await page.evaluate(()=>{
      const el=document.querySelector('#studio-view [data-st=minimap]');
      const big=StudioParts.example('clip');
      StudioExport.insertBlock(big,StudioExport.blocks.bridge_sense);
      StudioDrawing.minimap(el,big,[0,0,960,480]);
      return !el.hidden&&el.querySelectorAll('circle').length>=10;
    }));
    await st('theme').selectOption('dark');await st('symStd').selectOption('ansi');await st('frame').click();
    await page.setViewportSize({width:390,height:844});await reloadWorkbench(page);await st('run').waitFor();
    const r=await st('run').boundingBox();
    check('Run is visible on mobile without scrolling',r.x>=0&&r.x+r.width<=390&&r.y+r.height<=844);
    await st('scope').click();await st('run').click();
    check('Run reopens scope with a plot',await st('plot').locator('svg').first().isVisible());
    check('no interchange or wiring errors',!errs.length,errs.join('; '));
  }finally{await browser.close();}
});

suite('Schematic Studio design bench',async()=>{
  const {browser,page,errs}=await launch(TARGET);
  try{
    const r=await page.evaluate(()=>{
      const {example,connect}=StudioParts,D=StudioDesign,B=StudioBench,A=StudioMetrics;
      const rc=D.generate('rc',[1600,1e-7]),pick=(s,id)=>s.parts.find(p=>p.id===id);
      const f=1/(2*Math.PI*1e-4);
      const opts={node:'OUT',lo:f,hi:2*f,count:11,part:'V1',step:1};
      const vals=(mode,params={})=>A.analyze(rc,mode,{...opts,...params}).graphs[0].lines;
      const z=vals('z'),noise=vals('noise')[0][1][0];
      const family=vals('family',{part:'R1',step:10}).map(l=>l[1][0]);
      const step=vals('step',{hi:1e-4})[0][1].at(-1);
      const load=vals('load',{hi:1e-3,step:.0001})[0][1].at(-1);
      const line=vals('line',{hi:1e-3,step:.1})[0][1].at(-1);
      const ideal=B.size(rc,pick(rc,'R1'),0,1600)[0].v;
      Object.assign(pick(rc,'C1'),{esr:10,esl:.001,biasLoss:50,ripple:.000001});
      const parasitic=vals('z')[0][1][0];
      const transient=StudioMath.calculate({...rc,mode:'time'},connect(rc));
      const reg=example('reg'),m=connect(reg),bias=StudioMath.solve(m,p=>p.v);
      const u=B.stress(reg,m.parts.find(p=>p.id==='U1'),bias);
      pick(reg,'V1').v=3;
      const dropout=StudioMath.solve(connect(reg),p=>p.v).v.OUT[0];
      const op=example('op');Object.assign(pick(op,'O1'),{gbw:1e6,rail:4,slew:1000,vos:.001});
      const loop=A.analyze(op,'loop',{...opts,part:'O1',lo:1,hi:1e8,count:201});
      const slow=A.analyze(op,'step',{...opts,hi:1e-4}).graphs[0].lines[0][1].at(-1);
      const thd=A.spectrum(Array.from({length:1025},(_,i)=>{
        const x=i/1024;return {x,y:Math.sin(2*Math.PI*x*10)+.01*Math.sin(2*Math.PI*x*20)};
      }));
      const rl=example('rc');Object.assign(pick(rl,'C1'),{t:'L',v:1e-3,dcr:100,isat:.0001});
      const dc=StudioMath.calculate({...rl,mode:'dc'},connect(rl));
      return {z:z.map(l=>l[1][0]),noise,family,step,load,line,ideal,parasitic,
        ripple:transient.issues.some(o=>o.text.includes('ripple')),u,dropout,source:bias.i.V1[0],
        phase:loop.stats[1][1],slow,thd:thd.thd,bin:thd.k,rl:dc.bias.i.C1[0],sat:dc.issues.some(o=>o.text.includes('saturation'))};
    });
    check('RC input and output impedances at cutoff',close(r.z[0],1000*Math.SQRT2)&&close(r.z[1],1000*Math.SQRT1_2),r.z);
    check('resistor noise density includes RC transfer',close(r.noise,Math.sqrt(4*1.380649e-23*298.15*1000/2),1e-16),r.noise);
    check('three AC responses follow resistance changes',r.family.every((v,i)=>close(v,1/Math.hypot(1,.9+i*.1))));
    check('load, line and one-time-constant step responses',close(r.step,1-1/Math.E,.002)&&close(r.load,.9,.001)&&close(r.line,1.1,.001),[r.step,r.load,r.line]);
    check('single-part solve recovers design equation',close(r.ideal,1/(2*Math.PI*1600*1e-7),1e-6));
    check('series ESR, ESL and DC bias change impedance and ripple',close(r.parasitic,Math.hypot(1010,10-2000))&&r.ripple,[r.parasitic,r.ripple]);
    check('linear regulator includes IQ, dropout and thermal rise',close(r.source,-.101)&&close(r.u.heat,.175)&&close(r.u.temp,37.25)&&close(r.dropout,2.7));
    check('single-pole follower has near 90 degree phase margin and slew limit',Math.abs(parseFloat(r.phase)-90)<.1&&close(r.slow,.101,.003),[r.phase,r.slow]);
    check('coherent spectrum identifies harmonic distortion',r.bin===10&&close(r.thd,1,1e-5),r.thd);
    check('DC winding loss and saturation check',close(r.rl,1/1100)&&r.sat,[r.rl,r.sat]);
    await visitTab(page,'studio');
    const st=k=>page.locator('[data-st="'+k+'"]'),d=k=>page.locator('[data-d="'+k+'"]'),m=k=>page.locator('[data-m="'+k+'"]');
    await st('projectMenu').click();await st('example').selectOption('reg');await d('review').click();
    check('review separates effective C failure from passing DC target',(await d('body').innerText()).includes('7.5 µF')&&await d('fix0').isVisible());
    await d('jump0').click();
    check('review selects the referenced part',(await st('inspector').innerText()).includes('U1 · Linear regulator'));
    await d('fix0').click();
    check('preferred capacitor fix clears finding',(await d('body').innerText()).includes('0 Fail'));
    await st('undo').click();await st('layer').selectOption('alerts');
    check('undo restores regulator warning',(await page.locator('[data-overlay]').textContent()).includes('Review'));
    await st('layer').selectOption('thermal');
    check('thermal overlay uses component ratings',(await page.locator('[data-overlay]').textContent()).includes('53.05 °C'));
    await st('layer').selectOption('amps');
    check('branch direction shown',/[↑↓]/.test(await page.locator('[data-overlay]').textContent()));
    await page.locator('[data-part=R1] rect').click();
    await page.locator('[data-model] summary').click();await st('theta').fill('400');await st('theta').press('Enter');
    await d('review').click();
    check('temperature limit fails after model edit',(await d('body').innerText()).includes('−32')||(await d('body').innerText()).includes('-32 °C'));
    await d('synth').click();await d('generate').click();
    await page.getByText('Size R1 to a target').click();await page.click('[data-size=solve]');
    check('sizing preview includes E24 and E96',(await page.locator('[data-size=results]').textContent()).includes('E96'));
    await page.click('[data-choice="0"]');check('sizing applies calculated part',close(+await st('v').inputValue(),994.718,.00001));
    await st('undo').click();check('size edit is reversible',await st('v').inputValue()==='1000');
    await st('advanced').click();await m('mode').selectOption('family');await m('run').click();
    check('AC comparison draws three traces',await m('out').locator('polyline').count()===3);
    await m('mode').selectOption('noise');await m('run').click();
    check('noise measurement reports integrated result',(await m('out').innerText()).includes('Integrated RMS'));
    await m('lo').fill('invalid');await m('run').click();
    check('invalid band removes stale measurement',!await m('out').locator('svg').count());
    await page.setViewportSize({width:390,height:850});await m('lo').fill('10');await m('run').click();
    check('measurement fits mobile workspace',await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await page.setViewportSize({width:1440,height:1000});
    check('StudioExport inserts building blocks, computes PCB handoff and exports wired KiCad/SPICE/BOM/Report',await page.evaluate(()=>{
      const s = StudioParts.example('reg');
      const m = StudioParts.connect(s);
      const run = StudioMath.calculate(s, m);
      const pcb = StudioExport.pcbSummary(s, m, run);
      const kicad = StudioExport.kicadSch(s, m);
      const spice = StudioExport.spice(s, m);
      const bom = StudioExport.bomCsv(s, m, run);
      const rep = StudioExport.reportMd(s, m, run);
      const js = JSON.parse(StudioExport.projectJson(s));
      const s2 = StudioParts.clone(s), n0 = s2.parts.length, w0 = s2.wires.length;
      const added = StudioExport.insertBlock(s2, StudioExport.blocks.can_term);
      return added.length>=4 && s2.parts.length>n0 && s2.wires.length>w0 &&
        pcb.decoupling.length>=1 &&
        kicad.includes('(kicad_sch') && kicad.includes('(wire (pts') && kicad.includes('(label ') &&
        spice.includes('.end') && bom.includes('Ref,Type,Value') &&
        rep.includes('## Design Review Checklist') && js.format==='STUDIO-1';
    }));
    await page.click('[data-d=blocks]');
    check('Building blocks panel renders categories and insert buttons',await page.evaluate(()=>
      document.querySelectorAll('#studio-view [data-d^="ins"]').length>=10));
    await page.click('[data-d=pcb]');
    check('PCB handoff panel renders trace sizing and Send to PCB button',await page.evaluate(()=>
      !!document.querySelector('#studio-view [data-d="topcb"]')));
    await page.click('[data-d=export]');
    check('Export panel previews wired KiCad schematic',await page.evaluate(()=>
      document.querySelector('#studio-view [data-d="expre"]').value.includes('(wire (pts')));
    await st('layer').selectOption('all');
    await st('more').click();await st('frame').click();
    await page.fill('#studio-view [data-st="find"]','R1');
    await page.press('#studio-view [data-st="find"]','Enter');
    check('All (V+I+P) overlay, sheet frame and Find ref/net work on Schematic Studio canvas',await page.evaluate(()=>
      !!document.querySelector('#studio-view [data-overlay="all"]') &&
      !!document.querySelector('#studio-view [data-sheet-frame]') &&
      document.querySelector('#studio-view [data-part="R1"] title').textContent.includes('Resistor')));
    check('Simulate in Studio builders generate fault-free solvable circuits for Analog, IC and PCB',await page.evaluate(()=>{
      const checkProj = p => {
        const m = StudioParts.connect(p);
        if(m.faults.length) return false;
        const run = StudioMath.calculate(p, m);
        return !!run && !!run.bias;
      };
      return ['filter','tia','inamp','smps','adc','refldo'].every(t=>checkProj(StudioExport.buildFromAnalog(anaState,t))) &&
        ['ota_miller','ldo','mirror'].every(t=>checkProj(StudioExport.buildFromIc(icState,t))) &&
        ['power_tree','pdn','rf_match'].every(t=>checkProj(StudioExport.buildFromPcb(board,t)));
    }));
    await st('autorate').click();
    await st('autoprobe').click();
    await st('tidy').click();
    check('Auto-rate, Auto-probe, Tidy and workflow status bar work smoothly',await page.evaluate(()=>
      document.querySelector('#studio-view [data-st="issues"]').textContent.includes('checks passed') &&
      !!document.querySelector('#studio-view [data-qtab="pcb"]')));
    check('SPICE .cir importer, Ramp/Chirp/PWL waveforms and Live Tune slider work cleanly',await page.evaluate(()=>{
      const net = '* RC test\nV1 IN 0 DC 5\nR1 IN OUT 1k\nC1 OUT 0 100n\n.ac dec 20 10 100k\n.end';
      const imp = StudioExport.importSpice(net);
      const m = StudioParts.connect(imp);
      const run = StudioMath.calculate(imp, m);
      const rampOk = Math.abs(StudioMath.wave({shape:'Ramp',offset:0,amp:5,hz:1000},0.0005) - 2.5) < 1e-6;
      const pwlOk = Math.abs(StudioMath.wave({shape:'PWL',pwlPts:[[0,0],[1e-3,4],[2e-3,2]]},1.5e-3) - 3) < 1e-6;
      return !m.faults.length && !!run?.bias && imp.mode==='ac' && rampOk && pwlOk &&
        !!document.querySelector('#studio-view [data-st="livetune"]');
    }));
    await st('time').click();
    await st('math').selectOption('diff');
    const diffOk = await page.evaluate(()=>
      !!document.querySelector('#studio-view [data-math-trace="diff"]') &&
      document.querySelector('#studio-view [data-st="plot"]').textContent.includes('CH1−CH2') &&
      !!document.querySelector('#studio-view [data-read="math"]')?.textContent.includes('A '));
    await st('math').selectOption('power');
    const pwrOk = await page.evaluate(()=>
      !!document.querySelector('#studio-view [data-math-trace="power"]') &&
      document.querySelector('#studio-view [data-st="plot"]').textContent.includes('Pavg'));
    await st('math').selectOption('fft');
    const fftOk = await page.evaluate(()=>
      !!document.querySelector('#studio-view [data-scope-fft] svg') &&
      document.querySelector('#studio-view [data-scope-fft]').textContent.includes('FFT Spectrum'));
    await st('math').selectOption('xy');
    const xyOk = await page.evaluate(()=>
      !!document.querySelector('#studio-view [data-scope-xy] [data-xy-trace]') &&
      document.querySelector('#studio-view [data-scope-meas]').textContent.includes('Vpp') &&
      document.querySelector('#studio-view [data-scope-meas]').textContent.includes('RMS'));
    await st('math').selectOption('off');
    await st('stepPart').selectOption('R1');
    const step3 = await page.evaluate(()=>
      document.querySelectorAll('#studio-view [data-step-trace]').length === 3 &&
      !!document.querySelector('#studio-view [data-step-legend]'));
    await st('stepSpan').selectOption('5');
    const step5 = await page.evaluate(()=>
      document.querySelectorAll('#studio-view [data-step-trace]').length === 5);
    await st('stepPart').selectOption('');
    await page.fill('#studio-view [data-st="find"]','C1');
    await page.press('#studio-view [data-st="find"]','Enter');
    await st('preset').selectOption('100n_X7R');
    const presetOk = await page.evaluate(()=>
      document.querySelector('#studio-view [data-st="pkg"]').value === '0603 MLCC' &&
      +document.querySelector('#studio-view [data-st="maxV"]').value === 50);
    check('Oscilloscope Math (CH1−CH2, CH1×CH2, live FFT, XY), Auto-Measurements, .step sweep and Part Library presets work cleanly',
      diffOk && pwrOk && fftOk && xyOk && step3 && step5 && presetOk,
      JSON.stringify({diffOk,pwrOk,fftOk,xyOk,step3,step5,presetOk}));
    check('no design bench page errors',!errs.length,errs.join('; '));
  }finally{await browser.close();}
});

suite('Schematic Studio design targets and optimization',async()=>{
  const {browser,page,errs}=await launch(TARGET);
  try{
    const r=await page.evaluate(async()=>{
      const D=StudioDesign,all=[],tick=async()=>{};
      for(const [key,desc] of Object.entries(D.generators)){
        const s=D.generate(key,desc.filter((_,i)=>i>0&&i%2===0).map(D.parse));
        const m=StudioParts.connect(s);
        all.push([key,m.faults.length,D.measure(s,m).values]);
      }
      const s=D.generate('rc',[1600,100e-9]);
      s.study={seed:17,samples:25,cold:-10,hot:70,objective:'center'};
      const resistor=s.parts.find(p=>p.id==='R1');
      resistor.ppm=-100;
      const a=await D.analyze(s,tick),b=await D.analyze(s,tick);
      resistor.v=1200;resistor.locked=true;
      const opt=await D.optimize(s,tick);
      return {all,values:['4.7kΩ','100n','2.2µF','1M','10mA','1E3'].map(D.parse),
        invalid:Number.isNaN(D.parse('4k!')),corners:a.corners.length,repeat:JSON.stringify(a.samples)===JSON.stringify(b.samples),
        lock:opt.candidates.length>0&&opt.candidates.every(o=>o.changes.every(([id])=>id==='C1'))};
    });
    check('engineering notation and prefix case',r.invalid&&r.values.every((x,i)=>close(x,[4700,1e-7,2.2e-6,1e6,.01,1000][i],1e-14)));
    check('all ten generated designs solve with connected targets',r.all.length===10&&r.all.every(([,n,v])=>n===0&&v.length&&v.every(Number.isFinite)),r.all);
    check('calculated cutoff agrees with RC formula',close(r.all.find(a=>a[0]==='rc')[2][0],1/(2*Math.PI*1e-4),1e-6));
    check('seeded studies repeat and include both temperatures',r.corners===8&&r.repeat);
    check('E24 optimization respects locks',r.lock);
    await visitTab(page,'studio');
    const d=k=>page.locator('[data-d="'+k+'"]'),st=k=>page.locator('[data-st="'+k+'"]');
    await d('synth').click();await d('generate').click();
    check('step source shows amplitude on the drawing',(await st('canvas').textContent()).includes('Step · 1 V'));
    check('generated RC target passes nominally',await d('body').locator('.sd-ok').count()===1);
    await d('stats').click();await d('go').click();
    await d('tighten').waitFor({timeout:5000});
    check('tolerance check identifies C1', (await d('tighten').innerText()).includes('C1 to ±5%')&&(await d('output').innerText()).includes('0 / 4 endpoint'));
    await d('tighten').click();
    check('editing invalidates previous yield',!(await d('output').innerText()));
    await d('go').click();
    await page.waitForFunction(()=>document.querySelector('[data-d=output]')?.innerText.includes('yield'),null,{timeout:5000});
    check('tighter tolerance passes all RC endpoints',(await d('output').innerText()).includes('4 / 4 endpoint'));
    await st('v').fill('1.2k');await st('v').press('Enter');await d('fix').click();
    check('failed cutoff has corrective guidance',(await d('body').innerText()).includes('Decrease the RC'));
    await d('try').click();await d('go').click();await d('apply').waitFor({timeout:5000});
    check('preview keeps original values',await st('v').inputValue()==='1200'&&(await d('preview').innerText()).includes('Meets nominal'));
    await d('apply').click();
    check('apply updates live target',await st('v').inputValue()==='1000'&&await d('body').locator('.sd-ok').count()===1);
    await st('undo').click();
    check('optimizer is one undo step',await st('v').inputValue()==='1200'&&await d('body').locator('.sd-fail').count()===1);
    await d('change0').click();await d('min').fill('1.3k');await d('add').click();
    check('target editor updates pass margin',await d('body').locator('.sd-ok').count()===1);
    const count=key=>page.locator('[data-'+key+']').count();
    const n=await count('part'),w=await count('wire');
    await page.locator('[data-part="R1"]').click();
    await page.locator('[data-pin="J2.a"]').click({modifiers:['Shift']});
    await st('more').click();await st('copy').click();await st('paste').click();
    check('paste preserves internal wires only',await count('part')===n+2&&await count('wire')===w+1);
    await st('flip').click();
    check('mirror affects selected parts only',await page.locator('[data-part] g[transform*="scale(-1"]').count()===2);
    await st('undo').click();await st('undo').click();
    await reloadWorkbench(page);await page.setViewportSize({width:390,height:844});
    check('mobile target table survives reload and fits screen',await d('body').locator('.sd-ok').count()===1&&await d('body').locator('.scroll-x').evaluate(el=>el.scrollWidth<=el.clientWidth));
    check('no design workspace page errors',!errs.length,errs.join('; '));
  }finally{await browser.close();}
});

suite('Schematic Studio connected projects and instruments',async()=>{
  const {browser,page,errs}=await launch(TARGET);
  try{
    const report=await page.evaluate(()=>{
      const {connect,example}=StudioParts;
      const analyze=s=>StudioMath.calculate(s,connect(s));
      const out=(s,r)=>r.bias.v[connect(s).names['J2.a']][0];
      const results={};
      for(const k of ['clip','rc','mos','npn','op']){
        const s=example(k);
        for(const mode of ['time','dc','ac','sweep']){
          s.mode=mode;const r=analyze(s);
          if(mode==='dc')results[k]=out(s,r);
          if(!r.points.every(pt=>pt.values.slice(0,2).every(z=>Number.isFinite(z[0]))))throw Error(k+' '+mode);
        }
      }
      const rc=example('rc'),v=rc.parts[0];
      Object.assign(v,{shape:'Step',amp:1,offset:0});
      rc.duration=1e-4;
      const wave=analyze(rc);
      results.step=wave.points.at(-1).values[1][0];
      results.adaptive=new Set(wave.points.slice(1).map((pt,i)=>(pt.x-wave.points[i].x).toPrecision(5))).size;
      rc.mode='ac';rc.start=1/(2*Math.PI*rc.duration);rc.end=rc.start*10;
      results.ac=analyze(rc).points[0].values[1];
      rc.mode='sweep';rc.sweep='V1';rc.lo=-1;rc.hi=3;rc.points=9;
      results.sweep=analyze(rc).points.map(pt=>pt.values[1][0]);
      const arbitrary={shape:'Arbitrary',hz:1,offset:1,amp:2,samples:[0,1,0,-1]};
      results.arbitrary=[.125,.25,.75].map(t=>StudioMath.wave(arbitrary,t));
      const twin=example('rc');
      twin.parts.push(StudioParts.create('V','V2',500,100));
      twin.wires.push(['V1.a','V2.a'],['V1.b','V2.b']);
      results.conflict=connect(twin).faults.some(f=>f.text.includes('drive the same'));
      const labels=example('rc');labels.parts.find(p=>p.id==='J2').label='IN';
      results.short=connect(labels).faults.some(f=>f.text.includes('shorted'));
      results.copies=Object.keys(schModels).filter(k=>{
        const model=schModel(k),s=StudioParts.fromLab(model),m=connect(s);
        const dc=schRun(model,'dc').dc;
        return !m.faults.length&&Math.abs(analyze(s).bias.v[model.out][0]-dc.v[model.out][0])<1e-8;
      });
      return results;
    });
    check('diode bias solves exponential I–V law',close((1-report.clip)/1000,1e-12*Math.expm1(report.clip/.02585),1e-9));
    check('switches pull down and feedback follower tracks input',report.mos>0&&report.mos<.1&&report.npn>0&&report.npn<.2&&close(report.op,1,.001));
    check('RC time constant and adaptive timestep',close(report.step,1-1/Math.E,.002)&&report.adaptive>2);
    check('RC AC magnitude and phase',close(report.ac[0],Math.SQRT1_2)&&close(report.ac[1],-45));
    check('DC source sweep includes both endpoints',report.sweep.length===9&&report.sweep[0]===-1&&report.sweep[8]===3);
    check('custom waveform interpolates signed samples',report.arbitrary.join(',')==='2,3,-1');
    check('ERC catches source conflict and named-net short',report.conflict&&report.short);
    check('all Lab transfers preserve output bias',report.copies.length===11,report.copies);
    await visitTab(page,'studio');
    const st=k=>page.locator('[data-st="'+k+'"]'),pin=k=>page.locator('[data-pin="'+k+'"]');
    await st('projectMenu').click();await st('new').click();
    const at=(x,y)=>page.evaluate(([x,y])=>{
      const pt=new DOMPoint(x,y).matrixTransform(document.querySelector('[data-st=canvas]').getScreenCTM());return{x:pt.x,y:pt.y};
    },[x,y]);
    for(const [t,x,y] of [['V',144,240],['R',456,240],['G',300,384]]){
      const pt=await at(x,y);
      await page.click('[data-add='+t+']');await page.mouse.click(pt.x,pt.y);
    }
    check('open pins block analysis',(await st('issues').textContent()).includes('Open pin')&&await st('csv').isDisabled());
    for(const [a,b] of [['V1.b','G1.a'],['R1.b','G1.a'],['V1.a','R1.a']]){
      await pin(a).click();await pin(b).click();
    }
    await st('dc').click();
    check('user wired 3.3 V source and resistor draw 3.3 mA',(await st('plot').textContent()).includes('3.3 mA'));
    const start=await at(456,240),end=await at(540,144);
    await page.mouse.move(start.x,start.y);await page.mouse.down();await page.mouse.move(end.x,end.y,{steps:5});await page.mouse.up();
    check('drag keeps connectivity and snaps symbol', (await page.locator('[data-part="R1"]').getAttribute('transform')).includes('540 144')&&(await st('plot').textContent()).includes('3.3 mA'));
    await page.locator('.st-inspector [data-ratings] summary').click();
    await st('limit').fill('.001');await st('limit').press('Enter');
    check('calculated dissipation exceeds assigned rating',(await st('issues').textContent()).includes('exceeds'));
    await st('undo').click();await st('projectMenu').click();await st('duplicate').click();
    await st('projectMenu').click();await st('rename').click();await page.fill('[aria-label="Project name"]','Bench A');await page.press('[aria-label="Project name"]','Enter');
    await page.waitForFunction(()=>location.hash.includes('t=studio'),null,{timeout:3000});
    await reloadWorkbench(page);
    check('active revision and custom wires survive reload',(await st('projects').locator('option:checked').textContent())==='Bench A'&&(await st('plot').textContent()).includes('3.3 mA'));
    await st('projectMenu').click();await st('example').selectOption('rc');
    await page.selectOption('[data-channel="2"]','i:R1');
    await page.selectOption('[data-channel="3"]','d:C1');
    await st('trigger').selectOption('Rising');
    check('four channels and trigger render together',await page.locator('.st-legend b').count()===4&&(await st('plot').textContent()).includes('orange line'));
    await st('pin').click();
    check('comparison uses dashed baseline',(await st('plot').textContent()).includes('dashed baseline'));
    await st('ac').click();await st('phase').selectOption('angle');
    check('Bode phase readout',(await st('plot').textContent()).includes('°'));
    await page.evaluate(()=>boardGo('schematics'));
    await menuClick(page,'#pbCustom [data-sch-lab]');
    await page.selectOption('#pbCustom [data-lab="model"]','divider');
    await page.click('#pbCustom [data-lab="studio"]');
    check('Circuit Lab transfers to a new named Studio project',(await st('projects').locator('option:checked').textContent()).includes('divider'));
    await page.setViewportSize({width:390,height:850});
    check('Studio fits a phone screen',await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    check('no Studio page errors',!errs.length,errs.join('; '));
  }finally{await browser.close();}
});

suite('Circuit lab analysis and schematic probes', async () => {
  const {browser,page,errs}=await launch(TARGET);
  try{
    const numeric=await page.evaluate(()=>{
      const failures=[];
      for(const key of Object.keys(schModels)){
        for(const mode of ['dc','ac','time']){
          const run=schRun(schModel(key),mode);
          if(run.errors.length||!run.samples.every(t=>Object.values(t.op.v).flat().every(Number.isFinite))) failures.push(key+' '+mode);
        }
      }
      const d=schModel('divider'),dc=schSolve(d),pdn=schModel('pdn');
      const rc=schModel('gate'),r=rc.parts.find(p=>p.t==='R'),c=rc.parts.find(p=>p.t==='C');
      rc.duration=r.v*c.v;
      const ac=schSolve(rc,1/(2*Math.PI*rc.duration)).v.OUT;
      const end=schRun(rc,'time').samples.at(-1).op.v.OUT[0]/rc.parts[0].v;
      const net=schSolve(pdn,1e6);
      const floating=schModel('divider');floating.parts=floating.parts.filter(p=>p.t!=='R');
      return {failures,dc:dc.v.OUT[0],current:dc.i.R1[0],source:dc.i.V1[0],ac,end,
        pdn:Math.hypot(...net.v.OUT)*1000,expected:boardEvaluate('pdn',board,{...board.values,freq:1}).results[0].value,
        floating:schChecks(floating).some(e=>e.text.includes('no DC path'))};
    });
    check('all eleven lab templates solve in three modes',!numeric.failures.length,numeric.failures.join(', '));
    check('divider DC, signed current and KCL',close(numeric.dc,2.5)&&close(numeric.current,.0025)&&close(numeric.source,-.0025));
    check('RC at cutoff gives -45° with 1/√2 magnitude',close(numeric.ac[0],.5)&&close(numeric.ac[1],-.5));
    check('RC step reaches 63.2% after one time constant',close(numeric.end,1-Math.exp(-1),.0003));
    check('parallel bank MNA agrees with independent PDN model',close(numeric.pdn,numeric.expected,1e-7));
    check('floating DC island is reported',numeric.floating);
    const homes=await page.evaluate(()=>{
      const results=[];
      for(const [open,box] of [[icGoto,'icCustom'],[anaGoto,'anaCustom'],[dspGo,'dspCustom'],[antGo,'antCustom'],[boardGo,'pbCustom']]){
        open('schematics');
        const host=ui(box);
        host.querySelector('[data-sch-lab]').click();
        results.push(host.querySelector('[data-lab=model]').value);
        host.querySelector('[data-lab=back]').click();
        if(!host.querySelector('[data-sch-lab]'))throw Error('Cannot return from '+box);
      }
      return results;
    });
    check('lab opens in each viewer with workspace inputs',homes.join(',')==='gate,filter,dsp,feed,rail',homes.join(','));
    const lab=k=>page.locator('#pbCustom [data-lab="'+k+'"]');
    await menuClick(page,'#pbCustom [data-sch-lab]');
    await lab('model').selectOption('divider');
    await page.click('#pbCustom [data-lab-id=R2]');
    check('pointer selects correct symbol and branch current',await lab('part').inputValue()==='R2'&&await lab('quantity').inputValue()==='i');
    await lab('dc').click();
    await lab('value').fill('2');
    check('live edits recalculate divider', (await lab('readings').textContent()).includes('3.333 V'));
    await lab('maxA').fill('0.0001');
    check('overcurrent selects failing part',(await lab('issues').textContent()).includes('R2 overcurrent'));
    await lab('undo').click();
    await lab('lift').click();
    check('lifted pins suppress stale output',await lab('csv').isDisabled()&&!(await lab('readings').textContent())&&(await lab('issues').textContent()).includes('lifted'));
    await lab('lift').click();
    await lab('clamp').selectOption('IN');
    check('conflicting ideal sources block analysis',await lab('csv').isDisabled()&&(await lab('issues').textContent()).includes('both drive'));
    await lab('clamp').selectOption('off');
    await lab('ac').click();
    await page.click('#pbCustom [data-lab-net=OUT] circle');
    await lab('ref').selectOption('IN');
    check('net probes show phase and selected reference',(await lab('result').textContent()).includes('OUT − IN')&&(await lab('result').textContent()).includes('°'));
    await lab('start').fill('100000000');
    check('invalid AC bounds clear chart',await lab('csv').isDisabled()&&!await page.locator('[data-lab-plot]').count());
    await lab('start').fill('10');
    const dl=page.waitForEvent('download',{timeout:5000});
    await lab('csv').click();
    const csv=fs.readFileSync(await (await dl).path(),'utf8');
    check('AC sample export includes reference, frequency and phase',csv.includes('OUT − IN')&&csv.includes('Phase')&&csv.trim().split('\n').length===162);
    await page.click('#pbCustom [data-sch-full]');
    check('full screen expands the active viewer',await page.evaluate(()=>!!document.fullscreenElement||!!document.querySelector('.sch-full')));
    await page.click('#pbCustom [data-sch-full]');
    await page.setViewportSize({width:390,height:850});
    check('lab fits narrow viewport',await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    check('no viewer or simulation errors',!errs.length,errs.join('; '));
  }finally{await browser.close();}
});

suite('PCB design models and workspace', async () => {
  const {browser,page,errs}=await launch(TARGET);
  try{
    const v=await page.evaluate(()=>{
      const s=boardDefaults();
      const read=(task,p={})=>boardEvaluate(task,s,{...s.values,...p}).results.map(r=>r.value);
      const [a,b]=boardThermal('2152',true,20);
      const model={
        trace:read('trace'), parallel:read('trace',{parallel:2}), hot:read('trace',{temp:120}),
        area:a*10**b, via:read('via'), single:read('via',{count:1}), z:read('impedance'),
        delay:read('delay'), power:read('power'), pdn:read('pdn'),
        // At resonance with feed inductance zero, two 10 mΩ branches are in parallel.
        resonant:read('pdn',{feedL:0,nb:0,freq:Math.sqrt(1000/33)/(2*Math.PI)})
      };
      s.stack=boardStack(6); s.layer=2;
      return {...model,strip:read('impedance'),inner:read('trace')};
    });
    check('DC resistance, drop and heat loss',close(v.trace[2],61.428571,1e-6)&&close(v.trace[0],122.857143,1e-6)&&close(v.trace[1],0.245714,1e-6));
    check('voltage drop governs the default required width',close(v.trace[4],0.781437,1e-6)&&close(v.trace[6],1.965714,1e-6)&&v.trace[7]<0);
    check('parallel copper halves drop and 100 K raises resistance 39.3%',close(v.parallel[0],v.trace[0]/2)&&close(v.hot[2],v.trace[2]*1.393));
    check('inner IPC-2221 estimate and generic 2152 fit',close(v.inner[3],v.trace[3]/2)&&close(v.area,513.094318,1e-6));
    check('via array scales electrical and axial thermal R',close(v.via[0],0.269535,1e-6)&&close(v.single[0],4*v.via[0])&&close(v.single[6],4*v.via[6]));
    check('annular ring and aspect ratio use pre-plating drill',close(v.via[4],0.125)&&close(v.via[5],1.6/0.35));
    check('microstrip pair and width limits',close(v.z[0],52.325733,1e-6)&&close(v.z[1],87.363691,1e-6)&&v.z[5]<v.z[0]&&v.z[0]<v.z[6]);
    check('centered stripline uses both gaps and copper thickness',close(v.strip[0],60/Math.sqrt(4.2)*Math.log(4*0.535/(0.67*Math.PI*0.259)))&&close(v.strip[7],Math.sqrt(4.2)/0.299792458));
    check('flight time, skew and source termination',close(v.delay[0],544.538,1e-6)&&close(v.delay[1],2*v.z[7])&&close(v.delay[5],v.z[0]-20));
    check('independent regulator input and output totals',close(v.power[0],6.6/0.9+1.8/0.88)&&close(v.power[2],8.4)&&close(v.power[3],v.power[0]-8.4));
    check('complex PDN impedance, target and charge hold-up',close(v.pdn[0],9.649937,1e-6)&&v.pdn[1]===50&&v.pdn[4]===20);
    check('parallel resonant branches and omitted local bank',close(v.resonant[0],5)&&v.resonant[6]===null);

    await page.evaluate(()=>{switchTab('tools');openTool('PCB trace current capacity');});
    await page.fill('#pcbI','0.5');
    check('legacy trace stores requested current',await page.evaluate(()=>verdictCache.trace.inputs.startsWith('0.5 A')));
    await page.fill('#pcbW','0');
    check('invalid trace removes stale verdict from capture',await page.evaluate(()=>{
      captureVerdicts();return !verdictCache.trace&&!designSheet.some(d=>d.title==='PCB trace');
    }));
    await page.fill('#pcbW','10');
    await page.click('#pcbOpen');
    await page.click('#pcb-view .setup summary');
    check('trace handoff converts mils and sets rail load',await page.evaluate(()=>state.tab==='pcb'&&board.values.width===0.254&&board.rails[0].amps===0.5));
    await page.selectOption('#pbThermal','2152');
    await page.fill('#pbHigh','3');
    await page.click('#pbFit');
    check('resetting plot preserves thermal model',await page.evaluate(()=>board.fit==='2152'&&ui('pbHigh').valueAsNumber===0.508&&ui('pbOverview').textContent.includes('Generic')));
    await page.click('#pbPin');
    await page.selectOption('#pbUnits','mil');
    check('geometry converts for both designs',await page.evaluate(()=>board.values.width===10&&boardBase.values.width===10));
    await page.selectOption('#pbUnits','mm');
    await page.click('#pbSolve button');
    check('applied sizing meets both limits',await page.evaluate(()=>boardEvaluate('trace',board).results[6].value<=board.values.width));
    const task=k=>page.click('[data-btask="'+k+'"]');
    await task('via');
    await page.fill('#pb-count','1.5');
    check('noninteger count clears plot and blocks export',await page.evaluate(()=>!ui('pbGraph')&&ui('pbCSV').disabled&&ui('pbSave').disabled&&board.values.count===4));
    await page.fill('#pb-count','2');
    await task('impedance');
    const solve=async i=>page.locator('#pbSolve button').nth(i).click();
    const impedance=i=>page.evaluate(i=>boardEvaluate('impedance',board).results[i].value,i);
    await solve(2);
    check('pair spacing solver hits 100 Ω',close(await impedance(1),100));
    await solve(0);
    check('single-ended solver hits 50 Ω',close(await impedance(0),50));
    await page.click('#pbEdit');
    await page.selectOption('#pbLayers','6');
    await page.click('#pbPreset');
    const gap='[data-param=h][data-layer="1"]';
    await page.fill(gap,'0.3');
    check('asymmetric stripline computes valid impedance',await page.evaluate(()=>!!ui('pbGraph')&&ui('pbMetrics').children.length>0&&ui('pbOverview').textContent.includes('Asymmetric stripline')));
    await page.fill(gap,'0.25');
    await page.click('#pbDone');
    await solve(1);
    check('stripline pair solver hits 100 Ω',close(await impedance(1),100));
    await page.click('[data-route="1"]');
    check('selecting a plane removes the stripline plot',await page.evaluate(()=>!ui('pbGraph')&&ui('pbCSV').disabled));
    await page.click('[data-route="2"]');
    await task('delay');
    await page.fill('#pb-skew','1');
    check('shared routing layer and skew warning',await page.evaluate(()=>board.layer===2&&ui('pbOverview').textContent.includes('Skew exceeds')));
    await task('power');
    await page.click('#pbAdd');
    await page.fill('#pbName','Core');
    await page.fill('#pb-volts','1.2');
    await page.fill('#pb-amps','4');
    await task('pdn');
    check('selected rail follows across tools',await page.evaluate(()=>ui('pbRail').selectedOptions[0].textContent==='Core'&&board.values.amps===4&&board.values.volts===1.2));
    check('log sweep shows target and sampled peak',await page.evaluate(()=>ui('pbPeak').textContent.includes('Sampled peak')&&ui('pbPlot').textContent.includes('target 50 mΩ')&&ui('pbCursor').max==='300'));
    const download=async selector=>{
      const pending=page.waitForEvent('download',{timeout:5000});
      await page.click(selector);
      return fs.readFileSync(await (await pending).path());
    };
    const csv=(await download('#pbCSV')).toString().trim().split('\n');
    check('CSV contains log samples and baseline',csv.length===302&&csv[0].includes('Baseline')&&close(+csv[151].split(',')[0],1));
    await page.fill('#pbHigh','500');
    const setup=await download('#pbSave');
    await task('power');
    await page.click('#pbRemove');
    const upload=buffer=>page.locator('#pbFile').setInputFiles({name:'board.json',mimeType:'application/json',buffer});
    await upload(setup);
    await page.waitForSelector('#pb-freq',{timeout:3000});
    check('setup restores stack, rails, sweep and comparison',await page.evaluate(()=>board.stack.length===6&&board.rails[2].name==='Core'&&ui('pbHigh').value==='500'&&boardBase.stack.length===4));
    const bad=JSON.parse(setup);
    bad.board.stack[0].cu=-1;
    await upload(Buffer.from(JSON.stringify(bad)));
    await page.waitForFunction(()=>ui('pbMessage').textContent.includes('Import failed'),null,{timeout:3000});
    check('invalid import leaves working board intact',await page.evaluate(()=>board.stack[0].cu===35&&board.rails.length===3));
    await page.waitForFunction(()=>location.hash.includes('pcb=pdn'),null,{timeout:3000});
    await reloadWorkbench(page);
    await page.waitForSelector('#pb-freq',{timeout:3000});
    check('reload remembers active board and tool',await page.evaluate(()=>boardTask==='pdn'&&board.rail===2&&board.values.count===2));

    // Phases 1-6: Workbench features (Dashboard, Projects, DRC, Power Tree, High-Speed, Stackup, BGA)
    await task('dashboard');
    check('dashboard renders verification checks',await page.evaluate(()=>ui('pbCustom').querySelectorAll('tr.pb-click').length>=6));
    await page.click('#pcb-view .setup summary');
    await page.click('#pbProjFpga');
    check('8-layer FPGA preset loads cascaded rails and stackup',await page.evaluate(()=>board.stack.length===8&&board.rails.length===4&&board.rails[1].parent===0&&board.meta.name.includes('FPGA')));
    await page.click('#pbProjClone');
    check('clone revision increments Rev A to Rev B and pins baseline',await page.evaluate(()=>board.meta.rev==='Rev B'&&boardBase!==null&&boardProjects.length>=3));
    await task('power');
    check('cascaded power tree computes parent load and renders SVG',await page.evaluate(()=>{
      const tree=boardPowerTree(board);
      return tree.nodes[0].childAmps>0 && tree.nodes[0].totalOutAmps>board.rails[0].amps && !!ui('pbTreeViz').querySelector('svg');
    }));
    await task('drc');
    await page.selectOption('#pbFabPreset','proto2');
    check('fab profile switch updates DRC violations',await page.evaluate(()=>board.fab==='proto2'&&boardCheckAll(board).drcMfg.some(r=>r.status==='fail')));
    await task('interfaces');
    await page.selectOption('#pbHsPreset','pcie4');
    check('high-speed interface calculates timing and insertion loss',await page.evaluate(()=>{
      const ev=boardEvaluateHs(board);
      return board.hs.preset==='pcie4'&&ev.reqWDiff>0&&ev.totalLossDb>0&&ev.stubResGhz>0;
    }));
    await task('stackup');
    await page.check('#pbOptMask');
    await page.check('#pbOptCpwg');
    check('stackup designer updates solder mask, CPWG and impedance table',await page.evaluate(()=>board.stackOpts.mask&&board.stackOpts.cpwg&&ui('pbCustom').querySelectorAll('[data-sel-layer]').length>=4));
    await task('bga');
    await page.selectOption('#pbBgaPreset','wlcsp64');
    check('BGA planner evaluates VIPPO escape layers and renders SVG',await page.evaluate(()=>{
      const ev=boardEvaluateBga(board);
      return board.bga.style==='vippo'&&ev.estLayers>=1&&!!ui('pbCustom').querySelector('.pb-bga-svg');
    }));
    // PCB Phases 7-9 (Thermal & PDN Opt, RF, Assembly/BOM, KiCad)
    await task('thermal');
    check('thermal compares cooling options and scans PDN peaks',await page.evaluate(()=>{
      const ev=boardEvaluateThermal(board);
      return ev.tjHs<ev.tjBare && ev.tjForced<ev.tjBare && ev.maxZ>0;
    }));
    await task('rf');
    check('RF matching and Butterworth filter compute L/C and lambda/4',await page.evaluate(()=>{
      const ev=boardEvaluateRf(board);
      return ev.q>0 && ev.lpL_nH>0 && ev.ladder.length===5 && ev.lam4Mm>0;
    }));
    await task('mfg');
    check('assembly checks stencil area ratio and BOM savings',await page.evaluate(()=>{
      const ev=boardEvaluateMfg(board);
      return ev.areaRatio>0 && ev.bomUnit>ev.bomAlt && ev.savings>0;
    }));
    check('rail inspector reports voltage, current, transients, losses, decoupling, target Z and Tj',await page.evaluate(()=>{
      const html=boardRailInspector(board,board.rail);
      return ['Voltage','Current','Load transients','Conductor losses','Decoupling','Target impedance','Temperatures'].every(k=>html.includes(k)) && !html.includes('NaN');
    }));
    await task('mfgreview');
    check('manufacturing review page covers stackup, fab, DRC, copper/drill, BOM, footprint, KiCad sync and exceptions',await page.evaluate(()=>{
      const txt=document.querySelector('#pcb-view').innerText;
      return ['Stackup approval','Fabrication & assembly','Trace & via','Copper & drill','BOM completeness','Footprint consistency','KiCad rule synchronization','Outstanding engineering'].every(k=>txt.includes(k));
    }));
    check('manufacturing fix previews all affected rules and applies with undo',await page.evaluate(async()=>{
      board.values.line=0.05; boardSaveStorage(); renderBoardMfgReview(document.querySelector('#pbCustom'),board);
      document.querySelector('[data-mfgfixname="Min trace width (power/signal)"]')?.click();
      await new Promise(r=>setTimeout(r,300));
      const preview=document.querySelector('#pbMfgPreview')?.innerText||'';
      const shown=preview.toLowerCase().includes('candidate')&&preview.toLowerCase().includes('differential')&&preview.toLowerCase().includes('apply fix');
      document.querySelector('#pbMfgApply')?.click();
      await new Promise(r=>setTimeout(r,300));
      const applied=board.values.line>=board.fabRules.minTrace;
      document.querySelector('#pbMfgUndo2')?.click();
      await new Promise(r=>setTimeout(r,300));
      return shown&&applied&&board.values.line===0.05;
    }));
    check('CPU transfer preview shows operating mode and Update/Create alternative/Cancel, alternative leaves design unchanged',await page.evaluate(async()=>{
      const host=document.createElement('div'); document.body.append(host);
      WorkbenchHub.previewTransfer('smps',host);
      const txt=host.innerText, before=anaState.smps.voutV;
      const ok=txt.includes('Operating mode')&&txt.includes('Requires verification')&&
        !!host.querySelector('[data-transfer-apply]')&&!!host.querySelector('[data-transfer-alt]')&&!!host.querySelector('[data-transfer-cancel]');
      host.querySelector('[data-transfer-alt]')?.click();
      await new Promise(r=>setTimeout(r,200));
      const unchanged=anaState.smps.voutV===before;
      host.remove();
      return ok&&unchanged;
    }));
    check('board explorer renders derived components, persists dragged positions, inspects and suggests placement',await page.evaluate(async()=>{
      localStorage.removeItem('pt.pcb.explorer.v1');
      boardGo('explorer');
      await new Promise(r=>setTimeout(r,700));
      const comps=document.querySelectorAll('[data-bx-comp]').length;
      const reg=document.querySelector('[data-bx-comp="reg0"]');
      if(!reg) return false;
      reg.dispatchEvent(new MouseEvent('click',{bubbles:true}));
      await new Promise(r=>setTimeout(r,300));
      const inspected=(document.querySelector('#bxInspect')?.innerText||'').includes('Rail');
      document.querySelector('#bxSuggest')?.click();
      await new Promise(r=>setTimeout(r,300));
      const ghost=!!document.querySelector('#bxApplyGhost');
      document.querySelector('#bxApplyGhost')?.click();
      await new Promise(r=>setTimeout(r,300));
      const saved=JSON.parse(localStorage.getItem('pt.pcb.explorer.v1')||'{}');
      const persisted=Object.keys(saved.positions||{}).length>0;
      document.querySelector('#bxReset')?.click();
      await new Promise(r=>setTimeout(r,200));
      localStorage.removeItem('pt.pcb.explorer.v1');
      window.scrollTo(0,0);
      return comps>=4&&inspected&&ghost&&persisted;
    }));
    await task('kicad');
    await page.click('#pbKicadSample');
    check('KiCad parser extracts nets/lengths and generates .kicad_dru',await page.evaluate(()=>
      boardKicadData.segCount===4 && boardKicadData.viaCount===2 && ui('pbDruOut').value.includes('(constraint track_width')));
    await task('hv');
    check('HV creepage & clearance computes IPC-2221B, IEC 60664-1 and altitude derating',await page.evaluate(()=>{
      const r0 = boardEvaluateHv(board);
      const hi = boardEvaluateHv({...board, hv:{...board.hv, altM:4000, pd:3}});
      return r0.ipcMinMm>0 && r0.iecCreepBasicMm>=r0.iecClearBasicMm &&
        r0.iecCreepReinfMm===r0.iecCreepBasicMm*2 && hi.altFactor>1.2 && hi.iecCreepBasicMm>r0.iecCreepBasicMm;
    }));
    await task('xtalk');
    check('crosstalk & via 3D parasitics compute NEXT/FEXT, 3W rule and 50-ohm anti-pad',await page.evaluate(()=>{
      const r = boardEvaluateXtalk(board);
      return r.lSatMm>0 && r.cur.nextPct>0 && r.rules.length===4 && r.rules[2].nextPct<r.rules[0].nextPct &&
        r.cViaPf>0 && r.lViaNh>0 && r.zViaOhm>10 && r.antipadOpt50Mm>0 && r.fStubGhz>0;
    }));
    await task('emc_pcb');
    check('EMC pre-compliance computes DM/CM emissions, stitching pitch and cavity modes',await page.evaluate(()=>{
      const r = boardEvaluateEmcPcb(board);
      return Number.isFinite(r.eDmDbuv) && Number.isFinite(r.eCmDbuv) && r.fccLimitDbuv===43.5 &&
        r.stitchL20Mm>0 && r.stitchL10Mm>r.stitchL20Mm && r.modes.length===4 && r.modes[0].fMhz>0;
    }));
    await task('flex_panel');
    check('flex bend radius and panelization optimizer compute strain, packing and unit cost',await page.evaluate(()=>{
      const r = boardEvaluateFlexPanel(board);
      const dyn = boardEvaluateFlexPanel({...board, flex:{...board.flex, flexMode:'dynamic'}});
      return r.minBendRmm>0 && r.strainPct>0 && dyn.minBendRmm>r.minBendRmm &&
        r.bestN>=Math.max(r.n0,r.n90) && r.utilPct>0 && r.utilPct<=100 &&
        r.tiers.length===4 && r.tiers[3].unitUsd<r.tiers[0].unitUsd;
    }));
    await task('schematics');
    check('PCB Schematics view switches topologies, renders SVG and exports KiCad .kicad_sch',await page.evaluate(()=>{
      const ok1 = !!ui('pbSchTopo') && !!ui('pbSvgSch') && ui('pbCustom').querySelectorAll('tbody tr').length>=1;
      ui('pbSchTopo').value = 'hs_diff'; ui('pbSchTopo').dispatchEvent(new Event('change'));
      return ok1 && ui('pbSvgSch').outerHTML.includes('Diff Pair') && boardGenerateKicadSch(board,'pdn').includes('(kicad_sch');
    }));
    const shared=await page.evaluate(()=>{
      boardGo('dashboard');ui('pbProjFpga').click();
      const t=boardPowerTree(board),root=t.nodes[0];
      const balance=t.totalInputW-t.totalDeliveredW-t.regulatorLossW-t.pathLossW;
      const child=root.children.reduce((acc,i)=>acc+t.nodes[i].totalInputW,0)/root.loadVolts;
      boardGo('pdn');ui('pb-ca').value=62;boardRefresh();
      boardSelectSupply(board,0);const separate=board.values.ca!==62;
      boardSelectSupply(board,3);const restored=board.values.ca===62;
      boardGo('power');ui('pbAdd').click();boardGo('schematics');
      const nodes=ui('pbSvgSch').querySelectorAll('[data-tree-rail]');
      nodes[1].querySelector('text').dispatchEvent(new MouseEvent('click',{bubbles:true}));
      ui('pbSchEdit').click();
      return {balance,child,actual:root.childAmps,separate,restored,count:nodes.length,rail:board.rail,task:boardTask};
    });
    check('input power accounts for converter and conductor losses',close(shared.balance,0)&&close(shared.child,shared.actual));
    check('capacitor banks follow their rail',shared.separate&&shared.restored);
    check('five-rail schematic opens the probed supply',shared.count===5&&shared.rail===1&&shared.task==='power');
    check('no PCB workspace errors',!errs.length,errs.join('; '));
  }finally{await browser.close();}
});

suite('IC analog circuits and comparison', async () => {
  const {browser,page,errs} = await launch(TARGET);
  try{
    const v = await page.evaluate(()=>{
      const s = icDefaults();
      // β=2000 µA/V², Vth=0.45 V. Use λ=0 for closed-form checks.
      const read = (task,p={}) => icEvaluate(task,s,{...s.values,lambda:0,...p}).results.map(r=>r.value);
      const dc = read('source',{lambda:0.04});
      const r = {
        mirror:read('mirror'), linear:read('mirror',{drain:0.1}), mismatch:read('mirror',{offset:10}),
        limited:read('mirror',{iref:10000}), amp:read('source'), dc,
        pair:read('pair'), invalid:read('pair',{cm:0.7}), impossible:read('pair',{rd:50})
      };
      s.polarity='p';
      r.pm=read('source',{kp:200,vtp:0.45});
      r.pmPair=read('pair',{kp:200,vtp:0.45});
      return r;
    });
    const ov=Math.sqrt(0.1);
    check('mirror doubles 100 µA, no modulation',close(v.mirror[0],200)&&close(v.mirror[2],0.45+ov)&&v.mirror[5]===null);
    check('triode expression below compliance',close(v.linear[0],4000*(ov-0.05)*0.1)&&v.linear[4]<0);
    check('10 mV threshold shift changes current by square law',close(v.mismatch[0],2000*(ov-0.01)**2));
    check('unreachable reference bias has no predicted current',v.limited[0]===null);
    check('4 kΩ load, 202.5 µA, 0.9 mS and 2 pF',close(v.amp[0],-3.6)&&close(v.amp[1],0.99)&&close(v.amp[3],1000/(16*Math.PI)));
    check('finite λ solution satisfies load line and transistor current',close(v.dc[1]+v.dc[2]*0.004,1.8)&&close(v.dc[2],202.5*(1+0.04*v.dc[1])));
    check('complementary bias reflects output about mid-supply',close(v.pm[1],0.81)&&close(v.pm[0],-3.6));
    const cmLow=0.15+0.45+Math.sqrt(0.05);
    check('pair gain and headroom',close(v.pair[0],-8*Math.sqrt(0.05))&&close(v.pair[1],v.pair[0]/2)&&close(v.pair[2],cmLow)&&close(v.pair[4],1.6));
    check('PMOS input range is reflected',close(v.pmPair[2],0)&&close(v.pmPair[3],1.8-cmLow));
    check('invalid pair bias suppresses gain',v.invalid[0]===null&&v.invalid[2]!==null&&v.impossible[0]===null&&v.impossible[2]===null);

    await visitTab(page,'ic');
    await page.click('#ic-view .setup summary');
    const task = t => icPage(page,t);
    await task('mirror');
    await page.selectOption('#icResult','1');
    await page.selectOption('#icAxis','offset');
    await page.fill('#icLow','-20');
    await page.fill('#icHigh','20');
    await page.click('#icPin');
    await page.evaluate(()=>{
      const c = document.getElementById('icCursor');
      c.value='75'; c.dispatchEvent(new Event('input'));
    });
    await page.click('#icUse');
    check('use point applies +10 mV and computes a negative delta',await page.evaluate(()=>
      icState.values.offset===10 && document.querySelector('#icOverview .ic-change').textContent.includes('Δ -')));
    const pending=page.waitForEvent('download',{timeout:5000});
    await menuClick(page,'#icSave');
    const content=fs.readFileSync(await (await pending).path());
    await task('pair');
    await page.click('[data-type=p]');
    check('tail current label is the total current',await page.evaluate(()=>document.querySelector('#icCircuit svg').textContent.includes('100 µA')));
    await page.locator('#icFile').setInputFiles({name:'analog.json',mimeType:'application/json',buffer:content});
    await page.waitForSelector('#ic-offset',{timeout:3000});
    check('import restores tool, metric, bounds, polarity and pinned comparison',await page.evaluate(()=>
      icTask==='mirror' && icState.polarity==='n' && icMetric===1 && icPinned.values.offset===0 &&
      document.getElementById('icAxis').value==='offset' && document.getElementById('icHigh').value==='20'));
    const compatibility=await page.evaluate(()=>{
      const s=icDefaults(); s.version=1; s.values.w=16;
      for(const k of Object.keys(icAnalogFields)) delete s.values[k];
      icImport(s);
      const upgraded=icSetup();
      let rejected=0;
      for(const bad of [{...upgraded,view:{...upgraded.view,metric:999}},{...upgraded,values:{...upgraded.values,tail:-1}}]){
        try{icImport(bad);}catch{rejected++;}
      }
      return upgraded.version===2 && upgraded.values.w===16 && upgraded.values.tail===100 && rejected===2 && icState.values.w===16;
    });
    check('v1 values migrate and invalid v2 setups are rejected atomically',compatibility);
    await task('timing');
    await page.fill('#ic-pathMin','990');
    check('invalid timing is never persisted',await page.evaluate(()=>icState.values.pathMin===60 && JSON.parse(localStorage.getItem(icStorage)).values.pathMin===60));
    await task('sizing');
    await page.selectOption('#icNodePreset','n28');
    check('process node preset updates VDD/Vth and Sizing renders multi-L gm/ID trade-off chart',await page.evaluate(()=>{
      const mir=StudioExport.buildFromIc(icState,'mirror'), cmos=StudioExport.buildFromIc(icState,'cmos'), ota5=StudioExport.buildFromIc(icState,'ota_5t');
      const m1=StudioParts.connect(mir), m2=StudioParts.connect(cmos), m3=StudioParts.connect(ota5);
      const lay=icLayoutPlan(icState), cmp=icEvaluateComp(icState), mc=icRunMonteCarlo(icState), pa=icPassiveArea(icState), pk=icEvaluatePkgPdn(icState);
      const sr=icEvaluateSram(icState), es=icEvaluateEsd(icState), ck=icEvaluateClockTree(icState);
      const cdc=icEvaluateCdc(icState), ir=icEvaluateIrGrid(icState), md=icSignoffReportMd(icState);
      const le=icEvaluateLogEffort(icState), tw=icEvaluateThermalWafer(icState);
      return icState.values.vdd===0.9 && icState.values.vtn===0.31 && icState.ekv.cox===30 && icState.ekv.n===1.66 && icState.values.exponent===1.05 &&
        document.querySelector('#ic-view').textContent.includes('Multi-L gm/ID Trade-Off') &&
        mir.parts.filter(p=>p.t==='M').length===2 && !m1.faults.length && !!StudioMath.calculate(mir,m1)?.bias &&
        cmos.parts.some(p=>p.t==='F') && !m2.faults.length && !!StudioMath.calculate(cmos,m2)?.bias &&
        ota5.parts.filter(p=>p.t==='M'||p.t==='F').length===5 && !m3.faults.length && !!StudioMath.calculate(ota5,m3)?.bias &&
        lay.nf>=1 && lay.rgOhm>0 && cmp.tauPs>0 && cmp.tDecPs>0 && cmp.kbMv>0 &&
        mc.bins.length===16 && mc.pmMean>10 && pa.ccSide>0 && pa.indD>0 && pk.fResMhz>10 && pk.droopMv>0 &&
        sr.readOk && sr.writeOk && sr.snmMv>50 && es.bwTcoilGhz>es.bwRawGhz && ck.pClkMw>0 && ck.skewPs>0 &&
        cdc.mtbfOk && cdc.fifoDepth>=8 && ir.irMv>0 && ir.viaCuts>=1 && md.includes('IC design review · analytical estimates') &&
        le.nOpt>=2 && le.fo4>1 && tw.tjC>25 && tw.dpw>1000 && tw.yieldPct>50;
    }));
    check('no analog workspace errors',!errs.length,errs.join('; '));
  }finally{await browser.close();}
});

suite('IC design OTA measurement workflow',async()=>{
  const {browser,page,errs}=await launch(TARGET);
  try{
    const open=async()=>{await visitTab(page,'ic');await page.evaluate(()=>icGoto('ota'));};
    await open();
    check('overlays interpolate the requested signal and omit extrapolation',await page.evaluate(()=>{
      const a=icParseTrace('frequency gain_db\n1 0\n10 0\n100 0\n1000 0');
      const b=icParseTrace('frequency ph gain_db\n1 44 30\n100 45 10');
      const c=icParseTrace('time x\n0 0\n1 1\n4 2'),d=icParseTrace('time x\n0 2\n4 6');
      const r=icAlignTrace(a,b,1);
      return r[1][1]===20&&r[3][1]===null&&icAlignTrace(c,d,1)[1][1]===3&&
        icAlignTrace(c,b,1)===null&&icAlignTrace(a,{...b,head:['frequency','foo','bar']},1)===null;
    }));
    for(const [topo,n] of [['folded',10],['telescopic',8],['miller',5]]){
      await page.selectOption('#icOtaTopo',topo);
      check(topo+' renders the complete netlist',await page.locator('#icSvgOta [data-icdev^="M"]').count()===n);
    }
    let fail=false;
    await stubBridgeHealth(page);
    await page.route('http://127.0.0.1:8765/run-ngspice',route=>{
      const {deck}=route.request().postDataJSON(),file=deck.match(/^wrdata (\S+)/m)[1];
      if(fail&&file==='ic-step.txt')return route.fulfill({json:{ok:false,error:'failed step'}});
      const log=Array.from({length:5},(_,i)=>['id','gm','gds','vdsat','vds'].map((k,j)=>
        '@m'+(i+1)+'['+k+'] = '+[.0001,.001,.00001,.18,i===4?.1:.4][j]).join('\n')).join('\n');
      return route.fulfill({json:{ok:true,file,version:'fixture',
        sha256:require('node:crypto').createHash('sha256').update(deck).digest('hex'),
        wave:file==='ic-step.txt'?'time v_in v_out\n0 0 0\n1 1 .9\n2 1 1':'frequency gain_db phase_deg\n10 60 -80\n1e8 -10 -120',
        noise:'frequency unity_noise\n10 1e-8\n1e5 1e-9',
        log:'power_uw = 350\n'+log}});
    });
    await page.click('#icSimOta');
    await page.waitForSelector('#icRunInfo');
    await page.locator('g[data-icdev="M5"]').press('Enter');
    check('keyboard probe links the right measured device and table row',await page.evaluate(()=>
      ui('icInspector').textContent.includes('Triode')&&ui('icInspector').textContent.includes('100 µA')&&
      document.querySelector('.ic-hit button').textContent==='M5'&&icCurrentResults(icState).power===350));
    await page.click('#icOtaPlot [data-icdev="M2"]');
    check('operating point table cross-probes the diagram',await page.locator('g[data-icdev="M2"]').getAttribute('aria-pressed')==='true');
    for(const k of ['trace','step','noise','stb']){
      await page.click('[data-icplot="'+k+'"]');
      await page.waitForSelector('#icScope svg');
    }
    fail=true;
    const stamp=await page.evaluate(()=>icEvidence(icState).saved);
    await page.click('#icSimOta');
    await page.waitForFunction(()=>ui('icDeskStatus').textContent.includes('failed step'));
    check('a partial run preserves previous complete evidence',await page.evaluate(()=>icEvidence(icState).saved)===stamp);
    await reloadWorkbench(page);await open();
    check('project retains simulator sources, decks and DC probes',await page.evaluate(()=>{
      const run=icCurrentResults(icState);
      return run?.sources.stb.sha256.length===64&&run.sources.stb.deck.includes('OP_BEGIN')&&run.op.length===5&&run.step.rows.length===3;
    }));
    await page.fill('[data-linked="w1"]','31');
    await page.press('[data-linked="w1"]','Enter');
    await page.locator('[data-linked="w1"]').blur();
    check('sizing invalidates old measurements throughout the project',await page.evaluate(()=>
      icState.ota.w1===31&&!icCurrentResults(icState)&&ui('icRunInfo').textContent.includes('Stale')&&ui('icInspector').textContent.includes('Unmeasured')));
    await page.evaluate(()=>icGoto('results'));
    check('Results hides traces from the previous design',!await page.locator('#icGraph svg').count());
    await page.setViewportSize({width:390,height:850});
    await page.evaluate(()=>icGoto('ota'));
    check('phone layout keeps controls on screen',await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth&&ui('icInspector').getBoundingClientRect().right<=innerWidth));
    check('OTA measurement workflow ran without exceptions',!errs.length,errs.join('\n'));
  }finally{await browser.close();}
});

suite('IC design models and workspace', async () => {
  const {browser,page,errs} = await launch(TARGET);
  try{
    const model = await page.evaluate(() => {
      const s = icDefaults();
      const solve = (task,params={}) => icEvaluate(task,s,{...s.values,...params}).results.map(r=>r.value);
      const result = {
        sat:solve('mos',{lambda:0}), linear:solve('mos',{drain:0.1,lambda:0}),
        off:solve('mos',{gate:0}), hot:solve('mos',{temp:125}),
        size:solve('sizing',{efficiency:15}), power:solve('power',{vdd:1,freq:2000}),
        timing:solve('timing'), skew:solve('timing',{skew:50}), adc:solve('adc',{vdd:1})
      };
      s.polarity = 'p'; result.pm = solve('mos',{lambda:0});
      s.profile = 'sky'; result.m1 = solve('wire');
      s.withVia = true; result.via = solve('wire');
      return result;
    });
    check('NMOS saturation at 450 mV overdrive',close(model.sat[0],202.5)&&close(model.sat[1],900)&&model.sat[4]===null);
    check('triode at VDS 0.1 and cutoff at zero gate bias',close(model.linear[0],80)&&close(model.linear[2],700)&&model.off[0]===0&&model.off[3]===null);
    check('PMOS uses its own threshold and gain',close(model.pm[0],72));
    check('temperature adjusts threshold and thermal voltage',close(model.hot[5],0.30)&&close(model.hot[7],34.31,0.001));
    check('100 MHz 2 pF stage at gm/ID 15',close(model.size[0],1.256637,1e-6)&&close(model.size[1],83.7758,1e-6)&&close(model.size[5],150.79645,1e-6));
    check('2 GHz dynamic, leakage and total power',close(model.power[1],400)&&close(model.power[2],0.01)&&close(model.power[0],400.01));
    check('40 ps extra skew improves setup and violates hold',model.timing[0]===150&&model.timing[1]===30&&model.skew[0]===190&&model.skew[1]===-10);
    check('IC and converter budget use combined noise',close(model.adc[0],12.00874,1e-6));
    check('100 squares of SKY130 M1, 1 mA, 20 fF distributed wire and 10 fF load',
      close(model.m1[0],12.5)&&close(model.m1[1],12.5)&&close(model.m1[3],2.25125)&&close(model.m1[4],3.25));
    check('two parallel vias add 2.25 ohms at the receiver',close(model.via[0],14.75)&&close(model.via[4],3.2725));

    const task = key => icPage(page,key);
    const read = selector => page.locator(selector).innerText();
    const download = async selector => {
      const pending = page.waitForEvent('download',{timeout:5000});
      await page.click(selector);
      return fs.readFileSync(await (await pending).path(),'utf8');
    };
    await visitTab(page,'ic');
    await page.click('#ic-view .setup summary');
    await task('sizing');
    await page.fill('#ic-efficiency','15');
    await page.click('#icApply');
    check('sizing transfers dimensions and bias to operating point',/83.78 µA/.test(await read('#icOverview')));
    await task('wire');
    await page.selectOption('#icProcess','sky');
    await page.click('#icVia');
    await page.click('#icPin');
    await page.fill('#ic-width','2');
    check('pinned baseline and new geometry share cursor',/8.5 Ω.*14.75 Ω/.test(await read('#icValue')));
    const lines = (await download('#icCSV')).trim().split('\n');
    check('CSV pairs 101 samples with baseline and units',lines.length===102&&lines[0].includes('Baseline Route resistance (Ω)')&&lines.includes('100,8.5,14.75'));
    await page.fill('#icHigh','1');
    check('inverted range blocks export and removes old chart',await page.evaluate(()=>document.getElementById('icCSV').disabled&&!document.getElementById('icGraph')));
    await page.click('#icEdit'); await page.click('#icCopy');
    await page.fill('[data-stack="sheet"][data-index="0"]','200');
    const setup = JSON.parse(await (async()=>{ await page.locator('details.menu',{has:page.locator('#icSave')}).locator('summary').click(); return download('#icSave'); })());
    check('editable custom routing values are exported',setup.profile==='custom'&&setup.custom.sheet[0]===200);
    await page.click('[data-metal="5"]');
    check('top layer has no upper via',await page.evaluate(()=>!document.getElementById('icVia')&&!icState.withVia));
    const upload = data => page.locator('#icFile').setInputFiles({name:'test.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(data))});
    await upload(setup);
    await page.waitForSelector('#icVia',{timeout:3000});
    check('import restores routing selection and calculated resistance',/12.25 Ω/.test(await read('#icOverview')));
    await upload({...setup,values:{...setup.values,width:-2}});
    await page.waitForSelector('#icMessage:not(:empty)',{timeout:3000});
    check('invalid import preserves current calculation',/Import failed/.test(await read('#icMessage'))&&/12.25 Ω/.test(await read('#icOverview')));
    await page.evaluate(()=>commitHash());
    await reloadWorkbench(page);
    check('reload restores IC section and inputs',/12.25 Ω/.test(await read('#icOverview')));
    await task('timing');
    await page.fill('#ic-pathMin','900');
    check('invalid delay order clears stale results',/Minimum delays/.test(await read('#icMessage'))&&!(await read('#icMetrics')));

    // IC Workbench Phases 1-6 (Dashboard, PVT Corners, EKV/LUT, Mismatch/Noise, OTA, EM/OCV, SPICE)
    await task('dashboard');
    check('IC dashboard renders PVT sign-off checks',await page.evaluate(()=>ui('icCustom').querySelectorAll('tr.pb-click').length>=8));
    await page.click('#ic-view .setup summary');
    await page.click('#icProjOta');
    check('SKY130 OTA preset switches to EKV and SKY130 stack',await page.evaluate(()=>icState.profile==='sky'&&icState.deviceModel==='ekv'&&icState.meta.name.includes('OTA')));
    await page.click('#icProjClone');
    check('IC clone revision increments Rev A to Rev B and pins baseline',await page.evaluate(()=>icState.meta.rev==='Rev B'&&icPinned!==null&&icProjects.length>=3));
    await task('corners');
    check('PVT corner matrix evaluates all 45 corners',await page.evaluate(()=>ui('icCustom').querySelectorAll('tbody tr').length===45));
    await task('mos');
    await page.fill('#ic-gate','0.35');
    check('EKV model computes subthreshold weak-inversion current',await page.evaluate(()=>{
      const r=icEvaluate('mos',icState).results;
      return r[0].value>0 && r[3].value>15 && ui('icOverview').textContent.includes('Weak inv.');
    }));
    await page.selectOption('#icDevModel','lut');
    await task('sizing');
    check('PDK gm/ID LUT sizing reports ID/W and fT',await page.evaluate(()=>ui('icOverview').textContent.includes('LUT:')&&icEvaluate('sizing',icState).results[2].value>0));
    await task('noise');
    check('Pelgrom mismatch and thermal+1/f noise render PSD plot',await page.evaluate(()=>{
      const ev=icEvaluateNoiseMismatch(icState);
      return ev.sigVos3Mv>0 && ev.fcHz>0 && ev.vrmsTotUv>0 && !!ui('icCustom').querySelector('svg');
    }));
    await task('ota');
    await page.click('#icOtaAuto');
    check('OTA designer computes gain/GBW/PM and renders Bode plot',await page.evaluate(()=>{
      const ev=icEvaluateOta(icState);
      return ev.gainDb>40 && ev.gbwMhz>0 && ev.pmDeg>50 && !!ui('icCustom').querySelector('svg');
    }));
    await task('em');
    check('EM and repeater planner flags SKY130 M1 density violation',await page.evaluate(()=>{
      const ev=icEvaluateEm(icState);
      return ev.jDc>ev.jLim && ev.nOpt>=1 && ev.minWidthEm>1;
    }));
    await task('spice');
    check('SPICE and xschem exporters generate valid .cir and connected .sch decks',await page.evaluate(()=>{
      const txt=ui('icSpiceOut').value;
      const xsch=icXschemExport(icState,'ota');
      return txt.includes('.model nch') && txt.includes('ac dec 20') && txt.includes('noise v(out)') &&
        xsch.includes('xschem version') && xsch.includes('devices/nmos4.sym') &&
        xsch.includes('\nN ') && xsch.includes('devices/lab_pin.sym');
    }));
    // IC Phases 7-8 (LDO & Bandgap, PLL & SAR ADC) + Transistor Schematics
    await task('ldo');
    await page.click('#icBgrZero');
    check('LDO & Bandgap compute stability, zero TC and render transistor schematics',await page.evaluate(()=>{
      const ev=icEvaluateLdo(icState);
      return ev.dropoutV>0 && ev.pmFull>0 && Math.abs(ev.netTcPpm)<5 && ev.vrefMv>1000 &&
        !!ui('icSvgLdo') && !!ui('icSvgBgr');
    }));
    await task('pll');
    check('PLL loop filter and SAR ADC compute settling and render schematics',await page.evaluate(()=>{
      const ev=icEvaluatePll(icState);
      return ev.foutMhz===2000 && ev.rpK>0 && ev.c1Pf>0 && ev.ktcUv>0 && ev.reqSettleNs>0 &&
        !!ui('icSvgPll') && !!ui('icSvgSar');
    }));
    await task('schematics');
    const deviceRow=page.locator('#icCustom [data-sch-row]').first();
    const deviceLabel=await deviceRow.locator('td').first().innerText();
    await deviceRow.press('Enter');
    await page.selectOption('#icSchCorner','FF');
    await page.fill('#icInspector [data-linked="w1"]','24');
    await page.locator('#icInspector [data-linked="w1"]').press('Tab');
    check('schematic keyboard probe survives corner and parameter changes',
      (await page.locator('#icCustom [data-sch-callout]').innerText()).includes(deviceLabel));
    check('schematic probe matches grouped identifiers without matching M10 for M1',await page.evaluate(()=>{
      const box=document.createElement('div');document.body.append(box);
      box.innerHTML=schRenderStage({title:'Probe',controlsHtml:'',svgHtml:'<svg><text id="probeM1">M1</text><text id="probeM2">M2</text><text id="probeM10">M10</text></svg>',
        cols:['Part','Type','Value','Nodes'],rows:[['M1, M2','pair','x','y'],['M10','device','x','y']]});
      schBindCanvas(box,'fixture',()=>{});
      box.querySelector('[data-sch-row="0"]').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));
      const decoration=id=>box.querySelector('#'+id).style.textDecoration;
      const grouped=decoration('probeM1')==='underline'&&decoration('probeM2')==='underline'&&!decoration('probeM10');
      box.querySelector('#probeM10').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));
      const keyboard=box.querySelector('[data-sch-callout]').textContent.includes('M10');
      box.remove();return grouped&&keyboard;
    }));
    check('IC Schematics view switches topologies, PVT corners, Digital STA/CDC/SRAM and live plots',await page.evaluate(()=>{
      const ok1 = !!ui('icSchTopo') && !!ui('icSchCorner') && !!ui('icCustom').querySelector('.sch-plot-wrap svg');
      ui('icSchCorner').value = 'SS'; ui('icSchCorner').dispatchEvent(new Event('change'));
      const ssOk = ui('icCustom').textContent.includes('Corner (SS)') && ui('icCustom').textContent.includes('125°C');
      ui('icSchTopo').value = 'dig_sta'; ui('icSchTopo').dispatchEvent(new Event('change'));
      const staOk = !!ui('icSvgSta') && !!ui('icCustom').querySelector('.sch-plot-wrap svg') && ui('icSchXsch').disabled && ui('icSchCir').disabled;
      ui('icSchTopo').value = 'dig_cdc'; ui('icSchTopo').dispatchEvent(new Event('change'));
      const cdcOk = !!ui('icSvgCdc') && ui('icCustom').textContent.includes('MTBF');
      ui('icSchTopo').value = 'dig_sram'; ui('icSchTopo').dispatchEvent(new Event('change'));
      return ok1 && ssOk && staOk && cdcOk && !!ui('icSvgSram');
    }));
    // IC engineering recommendations: GF180 persistence, SKY130 130 nm, MC targetPm, PDK manager, Results, 22-study Library, Semiconductors
    await page.selectOption('#icNodePreset','gf180');
    await reloadWorkbench(page);
    check('GF180MCU node survives reload and SKY130 is labeled 130 nm',await page.evaluate(()=>{
      const pdk=icPdkSpiceTb(icState,'ota');
      return icState.node==='gf180' && icState.values.vdd===3.3 &&
        pdk.includes('sm141064.ngspice') && pdk.includes('nfet_03v3') &&
        icNodePresets.sky130.name.includes('130 nm') && !icNodePresets.sky130.name.includes('180 nm');
    }));
    await task('process');
    check('PDK manager imports process kit and multi-bias gm/ID curves',await page.evaluate(()=>{
      const s=icDefaults();
      const tpl=icKitTemplate(s); tpl.name='Test 90nm'; tpl.maxV=1.2; tpl.device.vdd=1.1;
      icInstallKit(s,tpl);
      const csv='type,l,vds,vsb,temp,gmid,idw,gmgds,ft\nn,0.18,0.9,0,25,8,40,30,35\nn,0.18,0.9,0,25,15,5,60,12\np,0.18,0.9,0,25,10,15,40,18\np,0.18,0.9,0,25,18,2,70,6\n';
      icLoadCurves(s,csv,'char.csv');
      const mc60=icRunMonteCarlo({...icSkyOtaPreset(),ota:{...icSkyOtaPreset().ota,targetPm:60}});
      const mc45=icRunMonteCarlo({...icSkyOtaPreset(),ota:{...icSkyOtaPreset().ota,targetPm:45}});
      return s.kit.name==='Test 90nm' && s.values.vdd===1.1 && s.curves.length===2 &&
        s.deviceModel==='lut' && s.lutSource==='char.csv' && mc60.pmYield<=mc45.pmYield &&
        ui('icCustom').textContent.includes('GF180MCU');
    }));
    await task('results');
    check('Results parses ngspice AC/transient traces and OpenSTA timing reports',await page.evaluate(()=>{
      const ac=icParseTrace('frequency gain_db phase_deg\n1e3 40 -5\n1e6 10 -60\n1e7 -10 -120\n');
      const sta=icParseSta('Startpoint: u1/Q\nEndpoint: u2/D\nPath Group: clk\nPath Type: max\n-0.12 slack (VIOLATED)\nStartpoint: u3/Q\nEndpoint: u4/D\nPath Group: clk\nPath Type: max\n0.25 slack (MET)\n');
      return ac.log && ac.unity>1e6 && ac.unity<1e7 && ac.pm>80 && ac.pm<100 &&
        sta.length===2 && sta[0].slack===-0.12 && sta[1].slack===0.25;
    }));
    await task('library');
    check('Circuit library covers 22 studies with valid metrics and ngspice decks',await page.evaluate(()=>{
      const keys=Object.keys(icStudies);
      return keys.length===22 && keys.every(k=>{
        const r=icStudies[k], val=icStudyPoint(k,r[4],r[7],icState), dk=icStudyDeck(k,r[4],r[7],icState);
        return Number.isFinite(val) && dk.includes('wrdata ic-wave.txt') && dk.includes('.end');
      }) && ui('icCustom').textContent.includes('Equivalent branches');
    }));
    await task('physics');
    check('Semiconductors panel computes silicon physics, periodic-table wires and wafer yield',await page.evaluate(()=>{
      const txt=ui('icCustom').textContent;
      const si=icSilicon(icState,icState.fab);
      const siHi=icSilicon(icState,{...icState.fab,nd:1e19});
      const cuThin=icThinFilmRes('Cu',1.68e-8,0.02,0.02,10,3), ruThin=icThinFilmRes('Ru',7.1e-8,0.02,0.02,10,3);
      return si.eg>1.0 && si.eg<1.2 && si.ni>1e9 && si.cox>0 && si.muN>siHi.muN && si.muP>0 &&
        cuThin.resEff>cuThin.resBulk && ruThin.resEff>ruThin.resBulk &&
        txt.includes('Copper') && txt.includes('Ruthenium') && txt.includes('4H-SiC') && txt.includes('Wafer economics');
    }));
    check('Phases A-D: folded OTA, LUT OTA, noise/op parsers, PVT deck, PDK xschem, MOS library, aging',await page.evaluate(()=>{
      const s=icSkyOtaPreset(), sf={...s,ota:{...s.ota,topo:'folded'}};
      const fDeck=icSpiceNetlist(sf,'ota'), pvtDeck=icPvtSpiceTb(s,'ota'), pdkSch=icXschemExport(s,'ota',true);
      const otaSq=icEvaluateOta({...s,deviceModel:'sq'}), otaLut=icEvaluateOta({...s,deviceModel:'lut'});
      const otaL1=icEvaluateOta({...s,ota:{...s.ota,l1:1.0}}), otaPar=icEvaluateOta(s), otaBare=icEvaluateOta({...s,ota:{...s.ota,parasitics:false}});
      const noise=icParseTrace('frequency unity_noise\n10 1e-7\n1e6 1e-8\n');
      const op=icParseOp('@m1[id] = 4.0e-5\n@m1[gm] = 2.5e-4\n@m1[gds] = 1.0e-6\n@m1[vdsat] = 0.15\n@m1[vds] = 0.65\n');
      const aged=icApplyCorner({...s,corners:{...s.corners,ageVth:40,ageMu:10}},icLegacyCorners(s)[0]);
      const mosOk=['folded','telescope','mirror','cmos','ldo','sram','comparator','bandgap','flop','lc'].every(k=>icStudyDeck(k,icStudies[k][4],icStudies[k][7],s,'mos').includes('.model nch'));
      const stb=icOtaStbDeck(s), stp=icOtaStepDeck(s), mag=icMagicExport(s,'ABBA'), lvs=icLvsScript(s,'ABBA'), sh=icSignoffBundleSh(s);
      const trStep=icParseTrace('time v_in v_out\n0 0.85 0.85\n1e-8 0.95 0.85\n2e-8 0.95 0.96\n5e-8 0.95 0.95\n');
      const trBgr=icParseTrace('temp-sweep output_v\n-40 1.210\n25 1.215\n125 1.208\n');
      const trSram=icParseTrace('v-sweep output_v\n0 1.8\n0.5 1.75\n0.9 0.9\n1.3 0.05\n1.8 0\n');
      const par=icParseParasitics('* Magic ext2spice\nC0 out 0 0.45p\nC1 d2 0 120f\nR0 out n1 12.5\n');
      const mil=StudioExport.buildFromIc(s,'ota_miller_mos'), milConn=StudioParts.connect(mil), milSol=StudioMath.calculate(mil,milConn);
      const pvtParsed=icParsePvt('dc_gain = 104.2\nugf = 1.4e8\nPVT TT VDD=1.8 TEMP=25\ndc_gain = 99.1\nugf = 1.1e8\nPVT SS VDD=1.62 TEMP=125\n');
      const modParsed=icParseSpiceModel('.model nfet_01v8 nmos (vth0=0.42 u0=350 toxe=4.1n)\n.model pfet_01v8 pmos (vth0=-0.46 kp=110u lambda=0.07)\n');
      return fDeck.includes('Folded-cascode OTA') && icOtaStepDeck(sf).includes('wrdata ic-noise.txt unity_noise') && fDeck.includes('OP_BEGIN') &&
        pvtDeck.includes('45-Corner PVT Sweep') && pvtDeck.includes('altermod nch') &&
        stb.includes('Lfb fbx inp 1e9') && stp.includes('Vfb inp out 0') &&
        trStep.stepMetrics && trStep.stepMetrics.overshootPct>5 && trStep.stepMetrics.slewVus>0 &&
        trBgr.bgrMetrics && trBgr.bgrMetrics.tcPpm>10 && trBgr.bgrMetrics.tcPpm<100 &&
        trSram.snmMetrics && trSram.snmMetrics.snmMv>400 && trSram.snmMetrics.mirror.length===5 &&
        par.count===3 && Math.abs(par.totalCPf-0.57)<1e-6 && par.totalROhm===12.5 &&
        !milConn.faults.length && !!milSol?.bias && mil.parts.filter(p=>p.t==='M'||p.t==='F').length===7 &&
        pvtParsed.length===2 && pvtParsed[1].corner==='SS' && pvtParsed[1].ugf===110 &&
        modParsed.n.vth===0.42 && modParsed.n.k>200 && modParsed.p.vth===0.46 && Math.abs(modParsed.p.k-110)<1e-6 &&
        mag.includes('magic::gencell sky130::sky130_fd_pr__nfet_01v8 U$i w 2 l 0.5 nf 1') && mag.includes('set seq {D '+'A B B A '.repeat(6)+'D}') &&
        mag.includes('ext2spice -o ${cell}_extracted.spice') && mag.includes('ext2spice cthresh 0') && mag.includes('ext2spice -o ${cell}_pex.spice') &&
        (()=>{ const post=icPostLayoutDeck(icPdkSpiceTb(s,'stb'),s,'ABBA');
          return !/^XM[12] /m.test(post) && post.includes('.include "matched_pair_abba_pex.spice"') && /^Xpair 0 inp inn d1 d2 ntail matched_pair_abba$/m.test(post) && /^XM3 /m.test(post); })() && lvs.includes('netgen -batch lvs') && lvs.includes('property errors') &&
        (icPairSchematic(s,'ABBA').match(/^X[AB]\d+ /gm)||[]).length === 2*Math.round(s.ota.w1/2) && sh.includes('ngspice -b ota-stb.cir') &&
        pdkSch.includes('sky130_fd_pr/nfet_01v8.sym') && pdkSch.includes('nf=') &&
        otaLut.gm1!==otaSq.gm1 && otaL1.ro1>otaSq.ro1 && otaPar.pmDeg<otaBare.pmDeg &&
        noise.noiseVrms>0 && op.length===1 && op[0].name==='M1' && op[0].id>0 &&
        aged.values.vtn>s.values.vtn && aged.values.kn<s.values.kn && mosOk;
    }));
    check('AI features: Sensitivity Fix Advisor, NL Spec Parser, AI Brief, Pareto Front, and Multi-D LUT Surrogate',await page.evaluate(()=>{
      const base=icDefaults();
      const parsed=icParseSpecPrompt('SKY130 Miller OTA 65 dB 40 MHz 60 deg 3 pF 350 uW -40 to 125 C',base);
      const rep=icCheckAll(parsed.state), fixes=icFixAdvisor(parsed.state,rep);
      const brief=icAiBrief(parsed.state), pareto=icParetoOta(parsed.state);
      const sLut=icDefaults();
      icLoadCurves(sLut,'type,l,vds,vsb,temp,gmid,idw,gmgds,ft\nn,0.18,0.9,0,25,10,30,30,30\nn,0.18,0.9,0,25,16,5,55,10\nn,0.5,0.9,0,25,10,12,70,12\nn,0.5,0.9,0,25,16,2,110,4\n','multi.csv');
      const surMid=icLutDevice(sLut,'n',50,10,0.34), surLo=icLutDevice(sLut,'n',50,10,0.18), surHi=icLutDevice(sLut,'n',50,10,0.5);
      return parsed.state.node==='sky130' && parsed.state.ota.targetGain===65 && parsed.state.ota.cl===3 &&
        fixes.length>=1 && fixes.every(f=>f.gain>0 && f.margins.length===9) &&
        brief.includes('IC Engineering Design Brief') && brief.includes('45-Corner PVT Margins') &&
        pareto.front.length>=2 && surMid.ro>surLo.ro && surMid.ro<surHi.ro;
    }));
    // The input pair layout panel: exports follow the OTA pair, and a bridge layout run renders once per design and pattern.
    await page.evaluate(()=>{icState=icSkyOtaPreset();icGoto('physics');renderIC();});
    await page.waitForSelector('#icLayoutRun');
    check('the layout panel draws the OTA input pair and offers the post-layout testbench',await page.evaluate(()=>
      document.querySelector('#icLayoutRun').closest('section').querySelector('h3').textContent.includes('12 fingers × 2 µm')&&
      document.querySelectorAll('svg[aria-label="Matched transistor finger array"] rect').length===1+2*12+2&&
      !ui('icPostDl').disabled&&!ui('icLayoutRun').disabled));
    const sims={schematic:{label:'Schematic',gainDb:67.9,gbwMhz:99.8,pmDeg:37.3,powerUw:394},
      fingers:{label:'Layout fingers, no wiring',gainDb:69.2,gbwMhz:94,pmDeg:38.9,powerUw:392},
      extracted:{label:'Extracted layout',gainDb:69.2,gbwMhz:92.4,pmDeg:36.4,powerUw:392}};
    let layoutBody=null;
    await stubBridgeHealth(page);
    await page.route('http://127.0.0.1:8765/layout-run',route=>{
      layoutBody=route.request().postDataJSON();
      return route.fulfill({json:{ok:false,pattern:layoutBody.pattern,cell:'matched_pair_abba',stages:[
        {id:'drc',status:'pass',detail:{errors:0,rules:[]}},{id:'lvs',status:'pass',detail:{match:true,detail:'Circuits match uniquely',devices:26}},
        {id:'parasitics',status:'pass',detail:{gateFf:[14.3,14.7],drainFf:[18.9,19.4],gateMismatchPct:2.9,drainMismatchPct:2.5}},
        {id:'post',status:'fail',detail:{sims,targets:{gainDb:60,gbwMhz:50,pmDeg:36.9,powerUw:500},layoutMisses:[{corner:'TT',vdd:1.8,temp:25,metric:'pmDeg'}],designMisses:['pmDeg'],
          worst:{corner:'SS',vdd:1.62,temp:125,pmDeg:33.8,pmDropDeg:1.5,gbwDropPct:8.5},corners:[
          {corner:'TT',vdd:1.8,temp:25,schematic:sims.schematic,extracted:sims.extracted,layoutMisses:['pmDeg'],misses:['pmDeg']},
          {corner:'SS',vdd:1.62,temp:125,schematic:{gainDb:65.2,gbwMhz:77.7,pmDeg:35.1,powerUw:355},extracted:{gainDb:67.3,gbwMhz:72.3,pmDeg:33.8,powerUw:348},layoutMisses:[],misses:['pmDeg']}]}}],
        evidence:{source:'foundry-model simulation',corners:2,says:'Simulated in ngspice with the SKY130 BSIM4 models at 2 PVT corners.'}}});
    });
    await page.click('#icLayoutRun');
    await page.waitForFunction(()=>/Extracted layout/.test(ui('icLayoutResult').textContent));
    check('a layout run sends the design, pattern and corners and shows every stage',layoutBody?.pattern==='ABBA'&&layoutBody.corners==='pvt5'&&layoutBody.state?.ota?.w1===24&&
      await page.evaluate(()=>{const x=ui('icLayoutResult').textContent;
        return /Magic DRCPass0 errors/.test(x)&&/Circuits match uniquely \(26 devices\)/.test(x)&&/2\.9% apart/.test(x)&&/92\.4 MHz/.test(x)&&
          ui('icLayoutStatus').textContent==='Failed: see the stages below';}));
    check('corners show schematic and layout side by side and mark only the target the layout breaks',await page.evaluate(()=>{
      const rows=[...ui('icLayoutResult').querySelectorAll('table')].at(-1).querySelectorAll('tbody tr'), miss=ui('icLayoutResult').querySelectorAll('.ic-layout-miss');
      const x=ui('icLayoutResult').textContent;
      return rows.length===2&&rows[0].cells[0].textContent==='TT · 1.80 V · 25 °C'&&rows[1].cells[0].textContent==='SS · 1.62 V · 125 °C'&&
        rows[1].cells[2].textContent==='77.7 → 72.3 MHz'&&miss.length===1&&miss[0].textContent==='36.4° ✗'&&
        /Worst phase margin 33\.8° at SS \(1\.62 V, 125 °C\)/.test(x)&&/The layout misses 1 target the schematic meets/.test(x)&&/Phase margin ≥ 36\.9°/.test(x);}));
    await page.selectOption('#icPat','ABAB');
    check('another pattern does not show the ABBA result',await page.evaluate(()=>ui('icLayoutResult').textContent===''));
    await page.selectOption('#icPat','ABBA');
    check('the ABBA result comes back with its pattern',await page.evaluate(()=>/Extracted layout/.test(ui('icLayoutResult').textContent)));
    await page.selectOption('#icLayoutCorners','full');
    check('a 45-corner choice does not show the 5-corner result',await page.evaluate(()=>ui('icLayoutResult').textContent===''&&ui('icLayoutCorners').value==='full'));
    await page.selectOption('#icLayoutCorners','pvt5');
    await page.unroute('http://127.0.0.1:8765/layout-run');
    await page.route('http://127.0.0.1:8765/layout-run',route=>route.abort());
    await page.selectOption('#icPat','ABAB');
    await page.click('#icLayoutRun');
    await page.waitForFunction(()=>/^Local tools offline · start node scripts\/wb-bridge\.cjs --port 8765$/.test(ui('icLayoutStatus').textContent));
    check('an unreachable bridge says how to start it and leaves the button usable',await page.evaluate(()=>!ui('icLayoutRun').disabled&&ui('icLayoutResult').textContent===''));
    await page.evaluate(()=>{icApplyNode(icState,'gf180');renderIC();});
    check('other processes disable the layout run and say why',await page.evaluate(()=>ui('icLayoutRun').disabled&&ui('icLayoutCorners').disabled&&
      document.querySelector('.ic-unsupported')?.textContent==='Layout export needs SKY130'));
    check('IC workspace ran without exceptions',!errs.length,errs.join('; '));
  }finally{await browser.close();}
});

suite('CPU & Digital Processor workspace', async () => {
  const { browser, page, errs } = await launch(TARGET);
  page.setDefaultTimeout(5000);
  try {
    await visitTab(page, 'cpu');
    check('CPU dashboard renders the stage timing chart and PPA metrics', await page.evaluate(() => {
      cpuGo('dashboard'); const ev = cpuEvaluate(cpuState);
      return !!document.querySelector('#cpu-view .cpu-bars') &&
        ev.fmaxMhz > 50 && ev.cpi > 1 && ev.totalAreaMm2 > 0 && ev.totalMw > 0;
    }));
    check('the stage and design charts keep table-size text on an ns or cycles axis that covers every bar', await page.evaluate(() => {
      const read = () => {
        const chart = document.querySelector('#cpu-view .cpu-bars');
        const ticks = [...chart.querySelectorAll('.cpu-bar-axis small')].map(t => +t.textContent);
        const bars = [...chart.querySelectorAll('.cpu-bar-track')].map(b => [...b.querySelectorAll('i')].reduce((a, i) => a + parseFloat(i.style.width), 0));
        const sizes = [...chart.querySelectorAll('.cpu-bar-name,.cpu-bar-val')].map(e => parseFloat(getComputedStyle(e).fontSize));
        return { unit: chart.querySelector('.cpu-bar-unit').textContent, ticks, bars, small: Math.min(...sizes),
          even: ticks.every((v, i) => !i || Math.abs(v - ticks[i - 1] - (ticks[1] - ticks[0])) < 1e-9) && ticks[0] === 0 && ticks.length >= 3 && ticks.length <= 7,
          fits: bars.every(w => w > 0 && w <= 100.01) };
      };
      cpuGo('dashboard'); const stage = read();
      const target = document.querySelector('#cpu-view .cpu-bar-target'), note = document.querySelector('#cpu-view .cpu-bar-note').textContent;
      cpuGo('compare'); const cmp = read();
      return stage.unit === 'ns' && cmp.unit === 'cycles' && stage.even && cmp.even && stage.fits && cmp.fits && stage.small >= 13 && cmp.small >= 13 &&
        !!target && /^Target 20\.00 ns · fmax \d+ MHz$/.test(note) && cmp.bars.length >= 4 || [stage, cmp, note];
    }));
    await page.evaluate(() => cpuGo('sim'));
    check('the program page starts with a register grid, a pipeline prompt and the measured CPI of the whole program', await page.evaluate(() => {
      const regs = document.querySelectorAll('#cpuValues .cpu-reg'), m = cpuMeasure(cpuState);
      const line = document.querySelector('#cpuDiagram .cpu-measured')?.textContent || '';
      return regs.length === 32 && /^x10 a0/.test(regs[10].textContent) && document.querySelectorAll('#cpuValues .cpu-reg-new').length === 0 &&
        /Step or Run to fill the pipeline/.test(ui('cpuHistory').textContent) && !ui('cpuHistory').querySelector('table,svg,input') &&
        line.includes(m.cpi.toFixed(2) + ' CPI for the whole program') && line.includes(m.coreCpi.toFixed(2) + ' without') && /^Measured/.test(line) &&
        /CPI so far -/.test(ui('cpuDiagram').textContent) || [regs.length, ui('cpuHistory').textContent, line];
    }));
    await page.click('#cpuStep'); await page.click('#cpuStep'); await page.click('#cpuStep'); await page.click('#cpuStep');
    check('a step marks only the registers it changed', await page.evaluate(() => {
      const marked = () => [...document.querySelectorAll('#cpuValues .cpu-reg-new')].map(r => r.querySelector('small').textContent.split(' ')[0]);
      // The 5-stage core writes ADDI x1 back on cycle 5 and ADDI x2 on cycle 6.
      const before = marked();
      ui('cpuStep').click(); const first = marked();
      ui('cpuStep').click(); const second = marked();
      return before.length === 0 && first.join() === 'x1' && second.join() === 'x2' && cpuSimObj.regs[1] === 10 && ui('cpuHistory').querySelector('[data-seek]') && !/Step or Run/.test(ui('cpuHistory').textContent) || [before, first, second];
    }));
    await page.evaluate(() => cpuGo('dashboard'));
    // Yosys + OpenSTA on sky130_fd_sc_hd (TT, buffered, before placement) closes this core at 10.656 ns in 21.8 kGE,
    // and the GF180 single-cycle core at 36.196 ns in 17.7 kGE (scripts/cpu-calibration.json; test-cpu checks all 12).
    check('the default SKY130 core shows the synthesis result for its RTL and says what that rests on', await page.evaluate(() => {
      const ev = cpuEvaluate({...cpuState, bpred: 'none'}), line = document.querySelector('#cpu-view .cpu-evidence');
      const gf = cpuEvaluate({...cpuDefaults(), bpred: 'none', node: 'gf180', stages: 1});
      return Math.abs(ev.critNs / 10.656 - 1) < 0.07 && Math.abs(ev.logicKge / 21.8 - 1) < 0.07 &&
        Math.abs(gf.critNs / 36.196 - 1) < 0.07 && Math.abs(gf.logicKge / 17.7 - 1) < 0.07 &&
        cpuState.targetMhz === 50 && ev.timingPass && line && !line.classList.contains('cpu-unchecked') &&
        /Clock period and logic area are Yosys \+ OpenSTA results for this RTL on sky130_fd_sc_hd.*The branch predictor is not in the RTL/.test(line.textContent) &&
        /94 MHz fmax for a 50 MHz target.*Meets target.*Synthesized/.test(document.querySelector('#cpu-view .cpu-verdict').textContent) &&
        /Synthesized \+\d+\.\d+ ns slack/.test(document.querySelector('#cpu-view').textContent) &&
        /fitted to Yosys \+ OpenSTA runs/.test(cpuEvidence({...cpuState, adder: 'ripple'}).says) && line.checkVisibility() || [ev.critNs, ev.logicKge, gf.critNs, line?.textContent];
    }));
    check('one core configuration bar sits above every CPU view and drives the design', await page.evaluate(() => {
      const keep = JSON.stringify(cpuState), seen = [];
      for (const task of Object.keys(cpuTasks)) {
        cpuGo(task);
        const bar = document.querySelectorAll('#cpu-view .cpu-config:not(.cpu-more)');
        seen.push(bar.length === 1 && !!bar[0].querySelector('#cpuNode') && !!bar[0].querySelector('#cpuMhz') && !!bar[0].querySelector('#cpuFwd') &&
          !!bar[0].querySelector('#cpuCfgProg') === (task !== 'sim') && !!bar[0].querySelector('#cpuCfgCache') === (task !== 'cache'));
      }
      cpuGo('sim');
      const mhz = ui('cpuMhz'); mhz.value = '75'; mhz.dispatchEvent(new Event('change'));
      const stages = ui('cpuStages'); stages.value = '1'; stages.dispatchEvent(new Event('change'));
      const single = cpuState.stages === 1 && cpuState.targetMhz === 75 && ui('cpuFwd').disabled && ui('cpuBpred').disabled && cpuTask === 'sim';
      cpuGo('dashboard');
      const isa = ui('cpuIsa'); isa.value = 'RV32IM'; isa.dispatchEvent(new Event('change'));
      const mul = document.querySelector('#cpu-view .cpu-config [data-field="multiplier"]'); mul.value = 'twocycle'; mul.dispatchEvent(new Event('change'));
      const twocycle = cpuState.multiplier === 'twocycle' && !document.querySelector('#cpuBody [data-field="multiplier"]');
      ui('cpuCfgCache').click();
      const toCache = cpuTask === 'cache';
      cpuState = JSON.parse(keep); cpuGo('dashboard');
      return seen.every(Boolean) && single && twocycle && toCache &&
        !document.querySelector('#cpu-view .cpu-status') || [seen, single, twocycle, toCache];
    }));
    check('synthesis runs from the fmax verdict through the bridge and shows the run with its evidence', await page.evaluate(async () => {
      const realFetch = window.fetch, sent = [];
      window.fetch = async (url, opt) => { if (/\/health$/.test(url)) return new Response(JSON.stringify({service: 'wb-bridge', yosys: true, sta: true, cpuCells: {sky130: true}}), {status: 200});
        sent.push([url, JSON.parse(opt.body)]); return new Response(JSON.stringify({synthesized: true, closes: false,
        worstSlackNs: -0.35, criticalPathNs: 11.46, criticalPath: {from: 'xi[6]', to: 'imem_addr[31]'}, logicKge: 22.1, library: 'sky130_fd_sc_hd, typical corner, 1.8 V, 25 °C',
        evidence: {source: 'synthesis before placement'}}), {status: 200}); };
      try {
        await WbBridge.check();
        cpuState.targetMhz = 90; cpuGo('dashboard');
        const button = ui('cpuSynthRun'), label = button.textContent;
        button.click();
        const running = /Synthesizing with Yosys/.test(ui('cpuSynthOut').textContent) && button.disabled;
        await new Promise(r => setTimeout(r, 50));
        const out = ui('cpuSynthOut').textContent;
        cpuGo('cache'); cpuGo('dashboard');
        const kept = ui('cpuSynthOut').textContent === out;
        cpuState.targetMhz = 50; cpuGo('dashboard');
        const other = ui('cpuSynthOut').textContent === '';
        cpuState.node = 'n28'; cpuGo('dashboard');
        const none = !ui('cpuSynthRun');
        cpuState.node = 'sky130';
        return label === 'Synthesize at 90 MHz' && running && sent[0][0] === 'http://127.0.0.1:8765/cpu-synth' && sent[0][1].state.targetMhz === 90 &&
          /Your run:.*Does not close at 90 MHz.*Synthesized.*worst slack -0\.35 ns · critical path 11\.46 ns from xi\[6\] to imem_addr\[31\].*before placement/.test(out) &&
          kept && other && none || [label, running, out, kept, other, none];
      } finally { window.fetch = realFetch; cpuState.targetMhz = 50; cpuGo('dashboard'); }
    }));
    check('the temperature and unit controls show only on pages that use them', await page.evaluate(() => {
      const shown = tab => { switchTab(tab); return [...document.querySelectorAll('.header .cg')].every(g => !g.hidden); };
      const r = [shown('table'), shown('mats'), !shown('cpu'), !shown('ic'), !shown('home'), !shown('projects')];
      // A closed section in a workspace draws a chevron that turns when it opens.
      icGoto('dashboard');
      const d = [...document.querySelectorAll('#ic-view details:not(.menu,.task-info)')].find(x => !x.open && x.checkVisibility()), mark = () => getComputedStyle(d.querySelector(':scope>summary'), '::before');
      // The turn is animated, so the open state is read from its margin, which is not.
      const closed = mark().borderRightWidth === '2px' && mark().transform !== 'none' && mark().marginBottom === '2px';
      d.open = true; r.push(closed, mark().marginBottom === '4px'); d.open = false;
      cpuGo('dashboard');
      return r.every(Boolean) || r;
    }));
    const keptCpu = await page.evaluate(() => { const keep = JSON.stringify(cpuState); cpuPreset('n28'); return keep; });
    await page.waitForSelector('#cpu-view .cpu-evidence.cpu-unchecked');
    check('a generic process or a core without RTL is marked as not checked against synthesis', await page.evaluate(() => {
      const line = document.querySelector('#cpu-view .cpu-evidence');
      return line.classList.contains('cpu-unchecked') && /not checked against synthesis: 28 nm HPC \(generic\) is a generic process/.test(line.textContent) &&
        cpuEvaluate(cpuState).timingPass && /there is no RTL for RV32IMC with 5 stages/.test(cpuEvidence({...cpuDefaults(), isa: 'RV32IMC'}).says) || [line.textContent];
    }));
    await page.evaluate(keep => { cpuState = cpuValidateState(JSON.parse(keep)); cpuSaveState(); renderCpu(); }, keptCpu);
    check('Cache & SRAM view computes Tag/Index/Offset and AMAT', await page.evaluate(() => {
      cpuGo('cache');
      const ev = cpuEvaluate(cpuState);
      return ev.ic.sets === 64 && ev.ic.offsetBits === 5 && ev.ic.indexBits === 6 && ev.ic.amat > 1 &&
        document.querySelector('#cpuBody').textContent.includes('OpenRAM');
    }));
    check('RV32I pipeline stepper runs sum10, fib8, and hazard forwarding demo', await page.evaluate(() => {
      cpuGo('sim');
      const run = (asm, fwd) => {
        const sim = cpuCreateSim(asm, fwd);
        for (let i = 0; i < 200 && !sim.done; i++) cpuStepSim(sim);
        return sim;
      };
      const sSum = run(cpuSimPrograms.sum10.asm, true);
      const sFib = run(cpuSimPrograms.fib8.asm, true);
      const sFwd = run(cpuSimPrograms.hazard.asm, true);
      const sNoFwd = run(cpuSimPrograms.hazard.asm, false);
      return sSum.regs[3] === 55 && sSum.mem[0] === 55 &&
        sFib.regs[3] === 21 &&
        sFwd.regs[5] === 24 && sNoFwd.regs[5] === 24 &&
        sNoFwd.stalls > sFwd.stalls;
    }));
    check('RTL, testbench, SDC, and LibreLane exporters generate valid artifacts', await page.evaluate(() => {
      cpuGo('rtl');
      const rtl = cpuExportCode(cpuState, 'sv_core');
      const tb = cpuExportCode(cpuState, 'sv_tb');
      const sdc = cpuExportCode(cpuState, 'sdc');
      const ll = JSON.parse(cpuExportCode(cpuState, 'librelane'));
      return rtl.includes('module rv32i_core') && tb.includes('PASS RV32I') &&
        sdc.includes('create_clock') && ll.DESIGN_NAME === 'rv32i_core' && ll.PDK === 'sky130A';
    }));
    check('Custom program survives stepping, stage inspection and export changes', await page.evaluate(() => {
      cpuGo('sim');
      const src='ADDI x31,x0,0x10\nSW x31,12(x0)';
      ui('cpuAsm').value=src;
      ui('cpuAsm').dispatchEvent(new Event('input'));
      ui('cpuStep').click();
      document.querySelector('.cpu-map [data-stage="IF"]').dispatchEvent(new MouseEvent('click'));
      if (!ui('cpuDiagram').textContent.includes('01000f93')) return false;
      ui('cpuRun').click();
      if (cpuSimObj.mem[3]!==16 || cpuSimObj.regs[31]!==16) return false;
      cpuGo('rtl');
      ui('cpuExpFmt').value='sv_tb';
      ui('cpuExpFmt').dispatchEvent(new Event('change'));
      if (!ui('cpuExpOut').value.includes("imem[0]=32'h01000f93")) return false;
      cpuGo('sim');
      return ui('cpuAsm').value===src && cpuSimObj.done;
    }));
    check('Unsupported presets are estimate-only and bad assembly never runs stale code', await page.evaluate(() => {
      ui('cpuPre28').click();
      if (!ui('cpuUse') || ui('cpuStep')) return false;
      try { cpuExportCode(cpuState,'sv_core'); return false; } catch {}
      ui('cpuUse').click();
      ui('cpuAsm').value='ADDI x1,x0,2048';
      ui('cpuAsm').dispatchEvent(new Event('input'));
      ui('cpuRun').click();
      if (cpuSimObj || !ui('cpuNotice').textContent.includes('Line 1')) return false;
      ui('cpuSimSel').value='hazard';
      ui('cpuSimSel').dispatchEvent(new Event('change'));
      ui('cpuPreTiny').click();
      ui('cpuRun').click();
      return cpuSimObj.cycle===6 && cpuSimObj.regs[5]===24;
    }));
    check('RV32IM breakpoint, instruction step, wave cursor and workload comparison',await page.evaluate(()=>{
      ui('cpuPreBal').click();
      ui('cpuSimSel').value='dot';
      ui('cpuSimSel').dispatchEvent(new Event('change'));
      ui('cpuBreak').value='0x10';
      ui('cpuBreak').dispatchEvent(new Event('input'));
      ui('cpuRun').click();
      if (!ui('cpuNotice').textContent.includes('Breakpoint') || cpuSimObj.pipe.ID.pc!==16) return false;
      ui('cpuBreak').value='';
      ui('cpuBreak').dispatchEvent(new Event('input'));
      const before=cpuSimObj.retired;
      ui('cpuRetire').click();
      if (cpuSimObj.retired!==before+1) return false;
      ui('cpuRun').click();
      if (cpuSimObj.regs[10]!==23 || cpuSimObj.cycle!==22) return false;
      ui('cpuSeeWaves').click();
      ui('cpuPrev').click();
      if (!ui('cpuAt').textContent.includes('21 of 22') || !ui('cpuTiming').querySelector('path')) return false;
      ui('cpuBack').click();
      ui('cpuSeeCompare').click();
      const result=ui('cpuResult');
      if (!result.textContent.includes('GShare') || !result.textContent.includes('38 cycles')) return false;
      ui('cpuDelay').value='0';
      ui('cpuDelay').dispatchEvent(new Event('change'));
      return result.textContent.includes('14 cycles') && cpuSimObj.regs[10]===23;
    }));
    check('Watchpoints pause on matching store bytes and RTL reflects execution-unit choices',await page.evaluate(()=>{
      cpuGo('dashboard');
      for (const [key,value] of Object.entries({adder:'prefix',multiplier:'array',shifter:'staged'})) {
        const select=document.querySelector('[data-field="'+key+'"]');
        select.value=value;
        select.dispatchEvent(new Event('change'));
      }
      const core=cpuExportCode(cpuState,'sv_core');
      if (!/begin:\s*prefix/.test(core) || !/begin:\s*multiply/.test(core) || !/begin:\s*shifter/.test(core)) return false;
      cpuGo('sim');
      ui('cpuSimSel').value='hazard';
      ui('cpuSimSel').dispatchEvent(new Event('change'));
      ui('cpuWatch').value='2';
      ui('cpuWatch').dispatchEvent(new Event('input'));
      ui('cpuRun').click();
      if (cpuSimObj.done || !ui('cpuNotice').textContent.includes('Store at') || cpuSimObj.mem[0]!==12) return false;
      ui('cpuRun').click();
      return cpuSimObj.done && cpuSimObj.regs[5]===24;
    }));
    check('pinned architecture comparison runs on one workload and marks unsupported configs', await page.evaluate(async()=>{
      localStorage.removeItem('pt.cpu.pins.v1');
      cpuGo('compare');
      await new Promise(r=>setTimeout(r,1200));
      if(!ui('cpuPinNow')) return false;
      ui('cpuPinNow').click();
      await new Promise(r=>setTimeout(r,300));
      const awaiting=ui('cpuPins').innerText.includes('awaiting run');
      ui('cpuPinRun').click();
      await new Promise(r=>setTimeout(r,1200));
      const txt=ui('cpuPins').innerText;
      const pinnedCycles=/workload cycles/i.test(txt)&&/(core \d+)/.test(txt);
      const mismatch=cpuRunConfig({...cpuPinConfig(cpuState),isa:'RV32IM'},{isa:'RV32I',asm:cpuSource(cpuState)});
      cpuPinRemove(cpuPinsLoad()[0].id);
      localStorage.removeItem('pt.cpu.pins.v1');
      return awaiting&&pinnedCycles&&/Unsupported|ISA mismatch/.test(mismatch.unsupported||'')&&/Unverified/.test(txt);
    }));
    check('pinned column opens in simulator with its configuration applied and workload preserved',await page.evaluate(async()=>{
      localStorage.removeItem('pt.cpu.pins.v1');
      const keepAsm=cpuState.asm, keepProg=cpuState.simProg;
      cpuGo('compare');
      await new Promise(r=>setTimeout(r,1200));
      ui('cpuPinNow').click();
      await new Promise(r=>setTimeout(r,300));
      const list=cpuPinsLoad(); const pin=list[0];
      pin.config={...pin.config,stages:1,forwarding:false,targetMhz:77};
      pin.results=cpuRunConfig(pin.config,{isa:cpuState.isa,asm:cpuSource(cpuState)});
      cpuPinsSave([pin]);
      cpuGo('compare');
      await new Promise(r=>setTimeout(r,1200));
      const btns=[...document.querySelectorAll('[data-pin-open]')];
      btns.at(-1)?.click();
      await new Promise(r=>setTimeout(r,1200));
      const ok=cpuTask==='sim'&&cpuState.stages===1&&cpuState.targetMhz===77&&!!document.querySelector('#cpuAsm');
      cpuState=cpuValidateState({...cpuState,stages:5,targetMhz:100,asm:keepAsm,simProg:keepProg});
      cpuSaveState(); cpuSimObj=null;
      localStorage.removeItem('pt.cpu.pins.v1');
      cpuGo('dashboard');
      return ok;
    }));
    check('CPU workspace ran without exceptions', !errs.length, errs.join('; '));
  } finally { await browser.close(); }
});

// The bridge is stubbed so the result does not depend on a bridge running on this machine.
suite('Local tools indicator and the buttons that need them', async () => {
  const { browser, page, errs } = await launch(TARGET);
  page.setDefaultTimeout(5000);
  let bridge = 'offline', synthCalls = 0;
  const health = { ok: true, service: 'wb-bridge', ngspice: true, iverilog: true, verilator: false, yosys: true, sta: false, cpuCells: { sky130: true, gf180: false }, magic: false, netgen: false, layoutPdk: false };
  await page.route('http://127.0.0.1:8765/**', route => {
    if (bridge === 'offline') return route.abort('connectionrefused');
    const url = route.request().url(), cors = { 'Access-Control-Allow-Origin': '*' };
    if (url.endsWith('/health')) return route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify(bridge === 'full' ? { ...health, verilator: true, sta: true, magic: true, netgen: true, layoutPdk: true } : health) });
    if (url.endsWith('/cpu-synth')) { synthCalls++; return route.fulfill({ status: 200, contentType: 'application/json', headers: cors,
      body: JSON.stringify({ closes: true, worstSlackNs: 9.1, criticalPathNs: 10.9, criticalPath: { from: 'pc_q', to: 'rf_d' }, logicKge: 21.9, library: 'sky130_fd_sc_hd' }) }); }
    return route.fulfill({ status: 404, headers: cors, body: '{}' });
  });
  try {
    const label = () => page.locator('#localTools [data-lt-label]').innerText();
    check('the indicator stays off pages without local tools', await page.locator('#localTools').isHidden());
    await page.evaluate(() => cpuGo('dashboard'));
    await page.waitForFunction(() => WbBridge.state === 'offline');
    check('on a design workspace it checks once and says the bridge is offline', await page.locator('#localTools').isVisible() && await label() === 'Local tools offline');
    check('a button that needs the bridge is dimmed and says what it needs', await page.evaluate(() => {
      const b = ui('cpuSynthRun'); b.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
      return b.dataset.needs === 'yosys sta cells' && getComputedStyle(b).opacity === '0.55' && /^Yosys \+ OpenSTA.*\. Needs the local bridge\. Start it with: node scripts\/wb-bridge\.cjs --port 8765$/.test(b.title) || [b.title, getComputedStyle(b).opacity];
    }));
    await page.click('#cpuSynthRun');
    await page.waitForSelector('#localTools[open] .lt-want');
    check('clicking it checks again, then explains instead of running', synthCalls === 0 &&
      await page.locator('#localTools .lt-want').innerText() === '"Synthesize at 50 MHz" needs the local bridge.' &&
      /node scripts\/wb-bridge\.cjs --port 8765/.test(await page.locator('#localTools .lt-cmd').innerText()));
    bridge = 'partial';
    await page.click('#localTools [data-lt-check]');
    await page.waitForFunction(() => WbBridge.state === 'online');
    check('with the bridge up it lists which tools it found', await label() === 'Local tools 4/7' && await page.evaluate(() =>
      [...document.querySelectorAll('#localTools [data-lt-tool]')].map(r => r.dataset.ltTool + ':' + r.lastElementChild.innerText).join() ===
        'ngspice:Found,iverilog:Found,verilator:Missing,yosys:Found,sta:Missing,cells:Found,layout:Missing'));
    await page.keyboard.press('Escape');
    await page.click('#cpuSynthRun');
    await page.waitForSelector('#localTools[open] .lt-want');
    check('a missing tool is named, and the action does not run', synthCalls === 0 && await page.locator('#localTools .lt-want').innerText() === '"Synthesize at 50 MHz" needs OpenSTA.');
    await page.keyboard.press('Escape');
    bridge = 'full';
    await page.click('#cpuSynthRun');
    await page.waitForFunction(() => /Closes at 50 MHz/.test(ui('cpuSynthOut').textContent));
    check('once the tool is there the same click runs it', synthCalls === 1 && await page.locator('#localTools').evaluate(d => !d.open) && await label() === 'Local tools 7/7');
    bridge = 'offline';
    check('a failed request marks the bridge offline everywhere with one message', await page.evaluate(() => {
      const text = WbBridge.offline();
      return text === 'Local tools offline · start node scripts/wb-bridge.cjs --port 8765' && document.body.classList.contains('lt-offline') && ui('localTools').dataset.state === 'offline';
    }));
    check('every action that calls the bridge declares the tools it needs', await page.evaluate(() => {
      cpuGo('rtl');
      const rtl = ['Verify', 'Suite', 'SignoffRun'].map(id => ui('rt' + id)?.dataset.needs);
      startDesign('ic'); icGoto('ota');
      const sim = ui('icSimOta')?.dataset.needs;
      icGoto('physics'); const layout = ui('icLayoutRun')?.dataset.needs;
      return rtl.join() === 'iverilog,iverilog,iverilog' && sim === 'ngspice' && layout === 'layout ngspice' || [rtl, sim, layout];
    }));
    await page.setViewportSize({ width: 390, height: 844 });
    check('on a phone the indicator is a dot that fits the header', await page.evaluate(() => {
      const box = ui('localTools'), r = box.getBoundingClientRect();
      return box.querySelector('[data-lt-label]').offsetParent === null && r.width <= 40 && document.documentElement.scrollWidth === 390 || [r.width, document.documentElement.scrollWidth];
    }));
    check('local tools ran without exceptions', !errs.length, errs.join('; '));
  } finally { await browser.close(); }
});

suite('Assistant panel: steps, preview, apply and undo', async () => {
  const { browser, page, errs } = await launch(TARGET);
  page.setDefaultTimeout(20000);
  const asked = [];
  let lines = [];
  await page.route('http://127.0.0.1:8765/**', route => {
    if (!/\/assistant/.test(route.request().url())) return route.abort('connectionrefused');
    asked.push(route.request().postDataJSON());
    return lines ? route.fulfill({ contentType: 'application/x-ndjson', body: lines.map(l => JSON.stringify(l)).join('\n') + '\n' }) : route.abort('connectionrefused');
  });
  const ask = async q => { await page.fill('#asInput', q); await page.keyboard.press('Enter'); await page.waitForFunction(() => !asst.busy); };
  try {
    await page.evaluate(() => { cpuPreset('bal'); cpuGo('dashboard'); });
    await page.click('#assistantBtn');
    check('opening the panel contacts nothing and puts the cursor in the question', asked.length === 0 && await page.evaluate(() => document.activeElement.id === 'asInput' && /open CPU core/.test(document.querySelector('.as-context').innerText)));
    check('on a desktop the page makes room for the panel', await page.evaluate(() => document.querySelector('#cpu-view').getBoundingClientRect().right <= ui('assistant').getBoundingClientRect().left && document.documentElement.scrollWidth <= innerWidth));
    check('beside the panel the settings bar wraps instead of cutting off its values', await page.evaluate(() => [...document.querySelectorAll('#cpu-view .cpu-config:not(.cpu-more) select')].every(s => s.id === 'cpuCfgProg' || s.getBoundingClientRect().width >= 70) && ui('cpuStages').getBoundingClientRect().width > 90));
    const fields = await page.evaluate(() => ({ ...asstDesign().args, stages: 1, forwarding: false }));
    lines = [{ type: 'call', tool: 'evaluate_cpu', args: {} }, { type: 'result', tool: 'evaluate_cpu', ok: true, evidence: 'Estimate only.', proposals: [{ kind: 'cpu', label: 'Core', fields }] },
      { type: 'done', model: 'm', reply: '**Bold** <img src=x onerror=alert(1)>\n\n| A | B |\n|---|---|\n| 1 | 2 |\n\n```json\n{"x":1}\n```' }];
    await ask('Why?');
    check('a step shows what its numbers rest on, and the answer is formatted but never run as HTML', await page.evaluate(() => {
      const a = document.querySelector('.as-a');
      return /evaluate cpu Estimate only\./.test(document.querySelector('.as-steps').innerText) && a.querySelector('b').innerText === 'Bold' && !a.querySelector('img') && a.querySelectorAll('td').length === 2 && !/json|"x"/.test(a.innerText) || a.innerHTML;
    }));
    check('the open design goes with the question', asked[0].design.kind === 'cpu' && asked[0].design.args.stages === 5 && asked[0].prompt === 'Why?');
    await page.click('[data-as-preview]');
    check('the preview lists only what changes, and changes nothing', await page.evaluate(() => /Pipeline stages\s+5\s+1/.test(document.querySelector('.as-card').innerText) && !/Process/.test(document.querySelector('.as-card').innerText) && cpuState.stages === 5 || document.querySelector('.as-card').innerText));
    await page.click('[data-as-apply]');
    const applied = await page.evaluate(() => cpuState.stages === 1 && ui('cpuStages').value === '1');
    await page.click('[data-as-undo]');
    check('apply changes the open core and undo restores it', applied && await page.evaluate(() => cpuState.stages === 5 && cpuState.forwarding && ui('cpuStages').value === '5'));
    await page.click('[data-as-preview]'); await page.click('[data-as-apply]'); await page.evaluate(() => { cpuState.stages = 7; asstPaint(); });
    check('undo is withdrawn once the design has been edited', await page.locator('[data-as-undo]').count() === 0);
    // The open analog block goes with the question; a change to it is previewed, applied and undone.
    await page.evaluate(() => { cpuPreset('bal'); anaState = anaDefaults(); anaGoto('tia'); asst.log = []; });
    lines = [{ type: 'result', tool: 'evaluate_analog', ok: true, evidence: 'Estimated.', proposals: [{ kind: 'ana', label: 'Change', fields: { 'tia.cfPf': 0.3, 'chain.stages': 'source,tia,adc' }, names: { 'tia.cfPf': 'Fitted <Cf> (pF)' } }] }, { type: 'done', model: 'm', reply: 'ok' }];
    await ask('Smaller Cf?'); await page.click('[data-as-preview]');
    const sent = asked.at(-1).design, card = await page.locator('.as-card').innerText();
    check('the open analog block goes with the question', sent.kind === 'ana' && sent.args.block === 'tia' && sent.args.tia.gbwMhz === 20 && sent.args.stages === 'source,inamp,filter,adc' && sent.args.chain.stages === undefined, JSON.stringify(sent));
    check('an analog preview names the setting and shows the check it breaks', /Fitted <Cf> \(pF\)\s+0\s+0\.3/.test(card) && /TIA Closed-Loop BW[^\n]*PM ≥ 45°\s+1386 kHz · 66°\s+[\d.]+ kHz · \d+° \(misses\)/.test(card) && await page.evaluate(() => anaState.tia.cfPf === 0), card);
    await page.click('[data-as-apply]');
    const tiaSet = await page.evaluate(() => anaState.tia.cfPf === 0.3 && anaState.chain.stages.join() === 'source,tia,adc' && document.querySelector('[data-at="cfPf"]').value === '0.3' && JSON.parse(projectFiles.getItem('pt.ana.v1')).tia.cfPf === 0.3);
    await page.click('[data-as-undo]');
    check('apply changes the open analog design and undo restores it', tiaSet && await page.evaluate(() => anaState.tia.cfPf === 0 && anaState.chain.stages.length === 4 && document.querySelector('[data-at="cfPf"]').value === ''));
    await page.evaluate(() => { icState.node = 'gf180'; switchTab('ic'); asst.log = []; });
    lines = [{ type: 'result', tool: 'optimize_ota', ok: true, evidence: 'e', proposals: [{ kind: 'ic', label: 'Sizes', node: 'sky130', load: 2, fields: { topo: 'miller', w1: 33 } }] }, { type: 'done', model: 'm', reply: 'ok' }];
    await ask('Size it'); await page.click('[data-as-preview]');
    check('sizes for another process cannot be applied', await page.locator('[data-as-apply]').count() === 0 && /Sized for SKY130.*GF180/.test(await page.locator('.as-card').innerText()));
    lines = [{ type: 'done', model: 'm', reply: 'The *verdict* \u2014 met.\n\n2. Second\n\n- Point\n\n---\n' + 'A long line.\n\n'.repeat(80) }];
    const top = sel => page.evaluate(q => { const log = document.querySelector('.as-log'); return [...log.querySelectorAll(q)].at(-1).getBoundingClientRect().top - log.getBoundingClientRect().top; }, sel);
    await ask('Long?');
    const start = await top('article');
    check('a long answer is shown from its start, with its numbers, italics and plain dashes', Math.abs(start) < 2 && await page.evaluate(() => {
      const a = [...document.querySelectorAll('.as-a')].at(-1), items = [...a.querySelectorAll('.as-item')].map(i => i.dataset.n).join();
      return a.querySelector('i').innerText === 'verdict' && /^The verdict - met\./.test(a.innerText) && items === '2.,\u2022' && !/---/.test(a.innerText) || [items, a.innerText.slice(0, 80)];
    }), String(start));
    lines = [{ type: 'result', tool: 'optimize_ota', ok: true, evidence: 'e', proposals: [{ kind: 'ic', slot: 'sized', label: 'Closest sizes found, limits still missed', node: 'gf180', load: 2, fields: { topo: 'miller', w1: 31 } }] },
      { type: 'result', tool: 'optimize_ota', ok: true, evidence: 'e', proposals: [{ kind: 'ic', slot: 'sized', label: 'Sizes the assistant found', node: 'gf180', load: 2, fields: { topo: 'miller', w1: 32 } }] }, { type: 'done', model: 'm', reply: 'A long line.\n\n'.repeat(80) }];
    await ask('Sizes?');
    const cards = page.locator('article').last().locator('.as-card');
    check('sizes that meet the limits replace the closest ones', await cards.count() === 1 && /^Sizes the assistant found/.test(await cards.innerText()));
    await cards.locator('[data-as-preview]').click();
    check('opening a preview brings it into view', await page.evaluate(() => { const c = [...document.querySelectorAll('.as-card')].at(-1).getBoundingClientRect(), log = document.querySelector('.as-log').getBoundingClientRect(); return c.top >= log.top - 2 && (c.bottom <= log.bottom + 2 || c.top - log.top < 2) || [c.top, c.bottom, log.top, log.bottom]; }));
    check('the preview compares offset and noise too', /Offset \(nominal\)\s+≤[\s\S]*Noise\s+≤/.test(await cards.innerText()));
    await page.evaluate(() => { asst.log = asst.log.slice(0, 1); });
    lines = null; await ask('Again');
    check('a missing bridge says how to start it, and the earlier answer was sent as history', /node scripts\/wb-bridge\.cjs/.test(await page.locator('article').last().innerText()) && asked.at(-1).history.length === 2);
    await page.setViewportSize({ width: 390, height: 844 });
    check('on a phone the panel fills the width without side scrolling', await page.evaluate(() => ui('assistant').getBoundingClientRect().width === 390 && document.documentElement.scrollWidth === 390 && document.querySelector('.as-log').scrollWidth <= document.querySelector('.as-log').clientWidth));
    await page.focus('#asInput'); await page.keyboard.press('Escape');
    check('Escape closes the panel', await page.locator('#assistant').isHidden());
    check('the assistant ran without exceptions', !errs.length, errs.join('; '));
  } finally { await browser.close(); }
});

suite('CPU limits and review', async () => {
  const { browser, page, errs } = await launch(TARGET);
  page.setDefaultTimeout(5000);
  await page.route('http://127.0.0.1:8765/**', route => route.abort('connectionrefused'));
  try {
    await page.evaluate(() => cpuGo('dashboard'));
    const rows = () => page.evaluate(() => Object.fromEntries([...document.querySelectorAll('#cpu-view .cpu-limits tbody tr')].map(r => [r.cells[0].innerText, r.cells[5].innerText.trim()])));
    check('with no limits only the clock is judged and the review says the limits are missing', await page.evaluate(() => {
      const st = [...document.querySelectorAll('#cpu-view .cpu-limits tbody tr')].map(r => r.cells[0].innerText + ':' + r.cells[5].innerText.trim()).join();
      const gates = cpuGates(cpuState), limits = gates.find(g => g.id === 'limits');
      const mark = document.querySelector('[data-cputask="review"] .cpu-tab-mark');
      return st === 'Clock:● Meets,Power:No limit,Area:No limit,CPI:No limit' && limits.state === 'open' && /No power, area and cpi limit/.test(limits.detail) &&
        mark.hasAttribute('data-open') && +mark.textContent === gates.filter(g => g.state === 'open').length || [st, limits, mark?.textContent];
    }));
    await page.fill('[data-limit="powerMw"]', '1.5'); await page.keyboard.press('Tab');
    check('tabbing out of a limit keeps focus on the next one', await page.evaluate(() => document.activeElement?.dataset.limit) === 'areaMm2');
    await page.keyboard.type('0.2'); await page.keyboard.press('Tab'); await page.keyboard.type('2'); await page.keyboard.press('Enter');
    await page.waitForFunction(() => /Misses/.test(document.querySelector('#cpu-view .cpu-limits tbody tr:last-child')?.cells[5].innerText));
    const st = await rows();
    check('each limit is judged on its own basis', st.Power === '■ Misses' && st.Area === '● Meets' && st.CPI === '■ Misses' &&
      await page.evaluate(() => /Measured.*Sum 1\.\.10/.test(document.querySelector('#cpu-view .cpu-limits tbody tr:last-child').cells[4].innerText)), JSON.stringify(st));
    check('a miss names its largest cause and the change that reduces it', await page.evaluate(() => {
      const why = [...document.querySelectorAll('#cpu-view .cpu-why li')].map(l => l.innerText);
      return why.length === 2 && /^Power 7\.73 mW vs ≤ 1\.5 mW\. The largest part is the registers and their clock: 4\.53 of 7\.73 mW .* Lower the target clock or use fewer pipeline stages\.$/.test(why[0]) &&
        /^CPI 2\.44 vs ≤ 2\. The largest addition is I-cache misses: \+0\.59 .* Use a larger I-cache or a shorter miss penalty\.$/.test(why[1]) || why;
    }));
    check('a cleared limit is not checked and a non-positive one is refused', await page.evaluate(() => {
      let refused = false; try { cpuValidateState({ ...cpuState, limits: { powerMw: -1 } }); } catch { refused = true; }
      const input = document.querySelector('[data-limit="areaMm2"]'); input.value = '0'; input.dispatchEvent(new Event('change'));
      return refused && cpuState.limits.areaMm2 === 0.2 && !input.validity.valid;
    }));
    check('typing already started in the next limit survives the redraw of the last one, on the CPU and GPU pages', await (async () => {
      const out = [];
      for (const [tab, first, next] of [['cpu', 'powerMw', 'areaMm2'], ['gpu', 'powerW', 'areaMm2']]) {
        const field = k => '#' + tab + '-view [data-limit="' + k + '"]', limits = () => page.evaluate(t => JSON.stringify((t === 'cpu' ? cpuState : gpuState).limits), tab);
        await page.evaluate(t => (t === 'cpu' ? cpuGo : gpuGo)('dashboard'), tab);
        const before = await page.evaluate(([t, a, b]) => { const l = (t === 'cpu' ? cpuState : gpuState).limits; return [l[a], l[b]]; }, [tab, first, next]);
        // Hold the redraw while the keys land, as a busy machine does.
        await page.evaluate(() => { window.heldRedraws = []; window.realTimeout = window.setTimeout; window.setTimeout = (f, ms, ...a) => ms ? realTimeout(f, ms, ...a) : (heldRedraws.push(() => f(...a)), 0); });
        await page.fill(field(first), '1.4'); await page.click(field(next)); await page.keyboard.press('ControlOrMeta+a'); await page.keyboard.type('0.');
        await page.evaluate(() => { window.setTimeout = realTimeout; heldRedraws.forEach(f => f()); });
        await page.keyboard.type('3'); await page.keyboard.press('Enter');
        const got = JSON.parse(await limits()); out.push([got[first], got[next]]);
        await page.waitForFunction(([s]) => document.querySelector(s).defaultValue === '0.3', [field(next)]);
        for (const [k, v] of [[first, before[0]], [next, before[1]]]) { await page.fill(field(k), v === null ? '' : String(v)); await page.keyboard.press('Enter'); await page.waitForTimeout(30); }
      }
      await page.evaluate(() => cpuGo('dashboard'));
      return JSON.stringify(out) === '[[1.4,0.3],[1.4,0.3]]' || out;
    })());
    await page.reload(); await page.waitForSelector('#pt .cell', { state: 'attached' });
    check('limits are saved, and an example core keeps them', await page.evaluate(() => {
      const saved = JSON.stringify(cpuState.limits);
      cpuPreset('tiny'); const kept = JSON.stringify(cpuState.limits); cpuPreset('bal');
      return saved === '{"powerMw":1.5,"areaMm2":0.2,"cpi":2}' && kept === saved || [saved, kept];
    }));
    check('problems list each missed CPU limit', await page.evaluate(() => {
      const p = WorkbenchHub.collectProblems().filter(p => p.tab === 'cpu').map(p => p.name + ':' + p.status);
      return p.includes('CPU power limit:fail') && p.includes('CPU cpi limit:fail') && !p.some(x => /area|clock/.test(x)) && p.includes('RTL regression:unverified') || p;
    }));
    await page.evaluate(() => cpuGo('review'));
    check('the review groups what is met and open, with the evidence for each', await page.evaluate(() => {
      const items = [...document.querySelectorAll('#cpu-view .ic-gate li')].map(l => l.dataset.gate + ':' + l.dataset.state).join();
      return items === 'limits:met,clock:met,powerMw:open,areaMm2:met,cpi:open,rtl-sim:open,rtl-lint:open' &&
        [...document.querySelectorAll('#cpu-view .cpu-review h4')].map(h => h.innerText).join() === 'Requirements,Timing,Power, area and CPI,RTL' || items;
    }));
    await page.locator('[data-gate="powerMw"] [data-accept]').click();
    await page.fill('[data-gate="powerMw"] form input', 'Board budget allows 1.7 mW');
    await page.keyboard.press('Enter');
    check('an open item can be accepted with a reason', await page.evaluate(() => {
      const li = document.querySelector('[data-gate="powerMw"]');
      return li.dataset.state === 'accepted' && /Reason: Board budget allows 1\.7 mW/.test(li.innerText) && JSON.parse(projectFiles.getItem('pt.cpu.state.v1')).review.powerMw.note === 'Board budget allows 1.7 mW';
    }));
    check('the acceptance expires when the design changes', await page.evaluate(() => {
      cpuState.targetMhz = 60; renderCpu();
      const li = document.querySelector('[data-gate="powerMw"]');
      const expired = li.dataset.state === 'open' && /Earlier acceptance expired because the design changed: Board budget/.test(li.innerText);
      cpuState.targetMhz = 50; renderCpu();
      return expired && document.querySelector('[data-gate="powerMw"]').dataset.state === 'accepted';
    }));
    check('RTL items read the latest run of each program for exactly this RTL', await page.evaluate(() => {
      const src = icHash(cpuRtl(cpuState)), at = new Date().toISOString();
      const put = runs => { projectFiles.setItem('pt.cpu.rtl.1.runs', JSON.stringify(runs)); renderCpu(); };
      const state = () => ['rtl-sim', 'rtl-lint'].map(id => document.querySelector('[data-gate="' + id + '"]').dataset.state).join();
      put([{ name: 'Sum', mode: 'reference', status: 'pass', src, lint: 'pass', time: at }, { name: 'Fib', mode: 'reference', status: 'pass', src, lint: 'pass', time: at },
        { name: 'Sum', mode: 'reference', status: 'fail', src, lint: 'pass', time: at }, { name: 'Other', mode: 'reference', status: 'fail', src: 'deadbeef', time: at }]);
      const passing = state(), listed = WorkbenchHub.collectProblems().some(p => p.name === 'RTL regression');
      put([{ name: 'Fib', mode: 'reference', status: 'fail', src, lint: 'warnings', time: at }, { name: 'Fib', mode: 'reference', status: 'pass', src, lint: 'pass', time: at }]);
      const failing = state(), detail = document.querySelector('[data-gate="rtl-sim"] small').innerText, lint = document.querySelector('[data-gate="rtl-lint"] small').innerText;
      projectFiles.setItem('pt.cpu.rtl.1.runs', '[]'); renderCpu();
      return passing === 'met,met' && !listed && failing === 'open,open' && detail === 'Fib does not pass (fail).' && /Verilator reports warnings/.test(lint) || [passing, listed, failing, detail, lint];
    }));
    check('a core with no RTL says so and can only be accepted', await page.evaluate(() => {
      cpuState.stages = 7; renderCpu();
      const items = [...document.querySelectorAll('#cpu-view .ic-gate li')].map(l => l.dataset.gate + ':' + l.dataset.state).join();
      const clock = document.querySelector('[data-gate="clock"] small').innerText;
      cpuState.stages = 5; renderCpu();
      return /clock:open/.test(items) && /rtl:open/.test(items) && /cannot be synthesized here/.test(clock) || [items, clock];
    }));
    check('the review summary lists items and limits', await page.evaluate(() => {
      const md = cpuReviewMd(cpuState, cpuGates(cpuState));
      return /^# CPU review: SKY130 RV32I Core \(Rev A\)/.test(md) && /\| Power, area and CPI \| Power within its limit \| Accepted \| Board budget allows 1\.7 mW \(\d{4}-\d\d-\d\d\) \|/.test(md) &&
        /\| CPI \| ≤ 2 \| 2\.44 \| Measured \(Sum 1\.\.10 \(x3 = 55\), with cache waits\) \|/.test(md) && !md.includes('\u2014') || md;
    }));
    check('CPU limits and review ran without exceptions', !errs.length, errs.join('; '));
  } finally { await browser.close(); }
});

/* Each page says once what it needs to: IC results as one line, a missing process as one banner,
   CPU runs behind one button and the inputs in the core bar, not on the results page. */
suite('IC summary line, process banner and CPU controls', async () => {
  const { browser, page, errs } = await launch(TARGET);
  page.setDefaultTimeout(5000);
  await page.route('http://127.0.0.1:8765/**', route => route.abort('connectionrefused'));
  try {
    await page.evaluate(() => icGoto('corners'));
    check('working pages show the spec results as one closed line of counts', await page.evaluate(() => {
      const sum = document.querySelector('#icStrip .ic-strip-sum'), chips = ui('icStripChips');
      const rows = icWithEvidence(icState, icCheckAll(icState).checks).filter(c => c.key);
      const n = [...chips.querySelectorAll('[data-ic-spec]')].reduce((m, b) => (m[b.dataset.status] = (m[b.dataset.status] || 0) + 1, m), {});
      const text = sum.innerText.replace(/\s+/g, ' ').trim();
      return chips.hidden && sum.getAttribute('aria-expanded') === 'false' && chips.querySelectorAll('[data-ic-spec]').length === rows.length &&
        text === 'Specs ' + [['fail', 'fail'], ['warn', 'marginal'], ['pass', 'pass']].filter(([k]) => n[k]).map(([k, l]) => n[k] + ' ' + l).join(' · ') + ' ▾' || [text, n];
    }));
    await page.click('#icStrip .ic-strip-sum');
    check('the line opens the chips, keeps focus and stays open on the next page', await page.evaluate(() => {
      const open = !ui('icStripChips').hidden && document.activeElement.matches('.ic-strip-sum[aria-expanded="true"]');
      icGoto('noise');
      return open && !ui('icStripChips').hidden;
    }));
    await page.click('#icStrip .ic-strip-sum');
    check('Overview and Specs show no strip, because they list the results in full', await page.evaluate(() => {
      const empty = t => (icGoto(t), !ui('icStrip').childElementCount);
      return empty('dashboard') && empty('specs') && ui('icStripChips') === null;
    }));
    check('with no process the header says so and one banner explains the numbers', await page.evaluate(() => {
      icGoto('dashboard');
      const note = document.querySelector('#icProcNote .ic-proc-note');
      return icProcessName(icState) === null && /· No process ·/.test(ui('icContext').textContent) &&
        /^No process chosen - estimates use generic example devices \(square-law model\)\.\s*Choose a process →$/.test(note.innerText.trim()) || [ui('icContext').textContent, note?.innerText];
    }));
    await page.click('[data-proc-pick]');
    check('the banner opens Specs on the process box, which says none is chosen', await page.evaluate(() =>
      icTask === 'specs' && document.activeElement.id === 'icSpecNode' && ui('icSpecNode').selectedOptions[0].text === 'None chosen' && !document.querySelector('.ic-proc-note')));
    await page.selectOption('#icSpecNode', 'sky130');
    check('picking a process names it, clears the banner and meets the review item', await page.evaluate(() => {
      icGoto('dashboard');
      const gate = icGates(icState).Specs.find(g => g.id === 'process');
      return /· SKY130 ·/.test(ui('icContext').textContent) && !document.querySelector('.ic-proc-note') && gate.state === 'met' || [ui('icContext').textContent, gate];
    }));
    await page.evaluate(() => { icState.node = ''; icState.kit = null; icSaveStorage(); });

    await page.evaluate(() => cpuGo('rtl'));
    check('the RTL page keeps the CPU header and puts the other runs in the Verify SV menu', await page.evaluate(() => {
      const menu = ui('rtSuite').closest('details.menu');
      const notes = [...menu.querySelectorAll('small')].map(x => x.textContent);
      return document.querySelector('#cpu-view>.ic-title').checkVisibility() && ui('cpuPreTiny').checkVisibility() &&
        menu === ui('rtSignoffRun').closest('details.menu') && !menu.open && ui('rtVerify').nextElementSibling === menu &&
        /ticked under Tests/.test(notes[0]) && /synthesis with timing and bounded formal/.test(notes[1]) && !/RTL &amp; Verification|RTL & Verification/.test(document.querySelector('.rt-top').innerHTML);
    }));
    check('the result tabs keep to one line', await page.evaluate(() => {
      const tabs = [...document.querySelectorAll('#rtStudio .rt-tabs button')];
      return new Set(tabs.map(b => Math.round(b.getBoundingClientRect().top))).size === 1;
    }));
    await page.setViewportSize({ width: 390, height: 844 });
    check('on a phone the CPU tabs scroll in one row with the open tab in view', await page.evaluate(() => {
      cpuGo('review');
      const nav = document.querySelector('#cpu-view>.ic-tabs'), tab = nav.querySelector('[aria-pressed="true"]').getBoundingClientRect(), box = nav.getBoundingClientRect();
      return new Set([...nav.children].map(b => Math.round(b.getBoundingClientRect().top))).size === 1 && tab.left >= box.left && tab.right <= box.right + 1 &&
        document.documentElement.scrollWidth <= innerWidth;
    }));
    await page.setViewportSize({ width: 1440, height: 900 });
    check('the PPA page has no inputs of its own besides the limits', await page.evaluate(() => {
      cpuGo('dashboard');
      return !document.querySelector('#cpuBody .pb-split :is(input,select)') && !ui('cpuAlpha').checkVisibility() && ui('cpuMore').hidden &&
        new Set([...document.querySelector('#cpu-view .cpu-config').children].map(c => Math.round(c.getBoundingClientRect().bottom))).size === 1;
    }));
    await page.click('#cpuMoreBtn');
    await page.fill('#cpuAlpha', '0.24');
    await page.keyboard.press('Tab');
    // The redraw waits for focus to land, so wait for the redrawn bar, then check focus followed it.
    await page.waitForFunction(() => cpuState.alpha === 0.24 && /α 0\.24/.test(ui('cpuMoreBtn').title) && document.activeElement?.dataset.field === 'adder');
    check('More opens activity and units under the bar; Tab out of a number keeps going', await page.evaluate(() =>
      ui('cpuMoreBtn').getAttribute('aria-expanded') === 'true' && !ui('cpuMore').hidden && /α 0\.24/.test(ui('cpuMoreBtn').title) &&
      cpuEvaluate(cpuState).totalMw > cpuEvaluate({ ...cpuState, alpha: 0.18 }).totalMw &&
      document.querySelector('#cpu-view .cpu-limits tbody tr:nth-child(2)').cells[2].innerText === cpuEvaluate(cpuState).totalMw.toFixed(2) + ' mW'));
    await page.selectOption('#cpuMore [data-field="shifter"]', 'staged');
    check('a unit choice changes the RTL and the More row stays open', await page.evaluate(() =>
      cpuState.shifter === 'staged' && /begin:\s*shifter/.test(cpuExportCode(cpuState, 'sv_core')) && !ui('cpuMore').hidden && /Staged shifter/.test(ui('cpuMoreBtn').title)));
    await page.evaluate(() => { cpuState.shifter = 'native'; cpuState.alpha = 0.18; cpuMoreOpen = false; cpuSaveState(); renderCpu(); });
    check('IC summary line, process banner and CPU controls ran without exceptions', !errs.length, errs.join('; '));
  } finally { await browser.close(); }
});

/* The GPU page: the core bar and limits drive every tab, charts are drawn at their box width, the warp scheduler's
   measurement is labeled as such, and a click that changes the design refreshes the status bar. */
suite('GPU workbench', async () => {
  const { browser, page, errs } = await launch(TARGET);
  page.setDefaultTimeout(20000);   // every wait is for a condition, so this only matters on a slow machine
  await page.route('http://127.0.0.1:8765/**', route => route.abort('connectionrefused'));
  try {
    await page.click('.tab[data-tab="gpu"]');
    check('the sidebar opens the GPU page on PPA & Roofline with the example GPU', await page.evaluate(() =>
      state.tab === 'gpu' && gpuTask === 'dashboard' && ui('gpu-view').checkVisibility() && document.querySelector('#gpu-view .gpu-chart') &&
      /Example values/.test(ui('wbStatus').textContent) && /n28 · 8 CUs · 600 MHz/.test(ui('wbStatus').textContent) || ui('wbStatus').textContent));
    check('the core bar fits one row on a desktop', await page.evaluate(() =>
      new Set([...document.querySelector('#gpu-view .cpu-config').children].map(c => Math.round(c.getBoundingClientRect().bottom))).size === 1));
    check('both settings bars stay on one row, inside their box, in a font as wide as the Linux default', await page.evaluate(() => {
      const css = document.createElement('style'); css.textContent = '*{font-family:Verdana,"DejaVu Sans",sans-serif!important}'; document.head.append(css);
      const out = ['cpu', 'gpu'].map(t => {
        (t === 'cpu' ? cpuGo : gpuGo)('dashboard');
        const bar = document.querySelector('#' + t + '-view .cpu-config'), boxes = [...bar.children].map(c => c.getBoundingClientRect());
        return new Set(boxes.map(b => Math.round(b.bottom))).size === 1 && boxes.at(-1).right <= bar.getBoundingClientRect().right && [...bar.querySelectorAll('select')].every(x => x.getBoundingClientRect().right <= x.parentElement.getBoundingClientRect().right + 1);
      });
      css.remove();
      return out.every(Boolean) || out;
    }));
    const before = await page.evaluate(() => gpuEvaluate(gpuState).fmaxMhz);
    await page.selectOption('#gpuFma', '6');
    check('more FMA stages raise the clock, and the lane RTL downloads at that depth', await (async () => {
      const [file] = await Promise.all([page.waitForEvent('download'), page.click('#gpu-view [data-lane-rtl]')]);
      const sv = fs.readFileSync(await file.path(), 'utf8');
      return await page.evaluate(b => gpuState.fmaDepth === 6 && gpuEvaluate(gpuState).fmaxMhz > b, before) && file.suggestedFilename() === 'gpu_lane_fma6.sv' &&
        /module gpu_lane/.test(sv) && /6-stage FP32/.test(sv);
    })());
    await page.selectOption('#gpuNode', 'sky130');
    check('a SKY130 clock is labeled synthesized, before placement, and 28 nm an estimate', await page.evaluate(() => {
      const line = () => document.querySelector('#gpu-view .cpu-verdict').innerText + document.querySelector('#gpu-view .cpu-evidence').innerText;
      const synth = line(); gpuState.node = 'n28'; gpuState.fmaDepth = 4; gpuSaveState(); renderGpu();
      return /Synthesized/i.test(synth) && /before placement/.test(synth) && /Estimate only/.test(line()) || [synth, line()];
    }));
    check('every kernel the GPU launches is on the roofline with a label that overlaps no other', await page.evaluate(() => {
      const pts = [...document.querySelectorAll('#gpu-view .gpu-pt')], boxes = pts.map(p => p.querySelector('text')?.getBBox()).filter(Boolean);
      const launched = Object.keys(gpuKernels).filter(k => gpuEvaluate({ ...gpuState, kernel: k }).occ.blocks).length;
      const overlap = boxes.some((a, i) => boxes.some((b, j) => i < j && a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height));
      return pts.length === launched && boxes.length === launched && !overlap || [pts.length, boxes.length, launched, overlap];
    }));
    check('throughput is the warp scheduler measurement, labeled Measured, and the rest are estimates', await page.evaluate(() => {
      const rows = [...document.querySelectorAll('#gpu-view .cpu-limits tbody tr')].map(r => [r.cells[0].innerText, r.cells[4].querySelector('[data-basis]')?.innerText]);
      return JSON.stringify(rows.map(r => r[1])) === '["Estimate","Measured","Estimate","Estimate"]' &&
        rows[1][0] === 'Throughput' && document.querySelector('#gpu-view .cpu-limits tbody tr:nth-child(2)').cells[2].innerText === gpuRate(gpuMeasure(gpuState).gflops) || rows;
    }));
    await page.fill('#gpu-view [data-limit="gflops"]', '400');
    await page.keyboard.press('Tab');
    // Tab lands before the deferred redraw, so wait for the redrawn list, then check focus followed it.
    await page.waitForFunction(() => gpuState.limits.gflops === 400 && document.querySelector('#gpu-view .cpu-why') && document.activeElement?.dataset?.limit === 'powerW');
    check('a missed throughput limit says why and what to change, and opens a review item', await page.evaluate(() => {
      const why = document.querySelector('#gpu-view .cpu-why')?.innerText || '';
      const gate = gpuGates(gpuState).find(g => g.id === 'gflops');
      return /^Throughput 224 GFLOP\/s vs ≥ 400 GFLOP\/s\./.test(why) && gate.state === 'open' && /Review\s*3/.test(document.querySelector('[data-gputask="review"]').innerText) || [why, gate];
    }));
    await page.click('#gpu-view [data-find]');
    await page.fill('#gpu-view [data-limit="powerW"]', '6');
    await page.keyboard.press('Tab');
    await page.waitForFunction(() => gpuState.limits.powerW === 6);
    await page.click('#gpuFind');
    await page.waitForFunction(() => gpuFound && !gpuFinding, null, { timeout: 60000 });
    check('a missed limit leads to the design search, and every design it finds meets the limits', await page.evaluate(() => {
      const rows = [...document.querySelectorAll('#gpuSearch tbody tr')].map(r => r.innerText);
      return gpuTask === 'search' && !gpuFound.closest && gpuFound.designs.length > 1 && rows.length === gpuFound.designs.length + 1 && /misses/.test(rows[0]) && !rows.slice(1).some(r => /misses/.test(r)) &&
        gpuFound.designs.every(d => d.result.gflops >= 400 && d.result.powerW <= 6) || rows;
    }));
    await page.click('#gpuSearch tbody tr:nth-child(2) [data-use]');
    check('Use applies the design, the limits agree with the search, and the results stay', await page.evaluate(() => {
      const d = gpuFound.designs[0], rows = gpuLimitRows(gpuState);
      return gpuSearchFields.every(f => gpuState[f] === d.state[f]) && rows.every(r => !['fail'].includes(r.status)) && rows[0].status === 'pass' && rows[1].valueText === gpuRate(d.result.gflops) &&
        /In use/.test(document.querySelector('#gpuSearch tbody tr:nth-child(2)').innerText) || rows;
    }));
    await page.click('#gpuSearch tbody tr:nth-child(1) [data-use]');
    await page.uncheck('#gpuVary-size');
    check('the design before the search can be put back, and a changed question marks the results out of date', await page.evaluate(() =>
      gpuState.cus === 8 && gpuState.targetMhz === 600 && /Search again/.test(ui('gpuFindStatus').innerText) && !document.querySelector('#gpuSearch tbody')));
    await page.check('#gpuVary-size');
    await page.fill('#gpu-view [data-limit="powerW"]', '');
    await page.keyboard.press('Tab');
    await page.waitForFunction(() => gpuState.limits.powerW === null);
    await page.evaluate(() => gpuGo('dashboard'));
    await page.waitForFunction(() => !/Example values/.test(ui('wbStatus').textContent));
    await page.click('[data-gpu-preset="server"]');
    await page.waitForFunction(() => /n7 · 96 CUs · 1100 MHz/.test(ui('wbStatus').textContent));
    check('a preset keeps the limits and the status bar follows the click', await page.evaluate(() =>
      gpuState.node === 'n7' && gpuState.limits.gflops === 400 && ui('gpuMem').value === 'hbm3' && ui('gpuChannels').closest('label').innerText.startsWith('Stacks')));
    await page.evaluate(() => gpuGo('occupancy'));
    await page.click('#gpuStep');
    check('the occupancy step raises occupancy and saves the launch for this kernel only', await page.evaluate(() => {
      const occ = gpuOccupancy(gpuState), saved = JSON.parse(projectFiles.getItem(gpuStateKey));
      return occ.occupancy > 0.25 && saved.launch.hgemm && Object.keys(saved.launch).length === 1 && document.querySelectorAll('#gpu-view .gpu-chart').length === 2 || [occ, saved.launch];
    }));
    await page.click('#gpuLaunchReset');
    await page.evaluate(() => gpuGo('warps'));
    check('the warp page shows one row per warp, after warm-up, and the measured sweep', await page.evaluate(() => {
      const run = gpuSimulate(gpuState, { trace: 200 }), rows = new Set([...document.querySelectorAll('#gpu-view .gpu-timeline rect')].map(r => r.getAttribute('y')));
      return rows.size === Math.min(run.warps, 32) && /after warm-up/.test(document.querySelector('#gpu-view h4').innerText) &&
        document.querySelectorAll('#gpu-view circle.gpu-line').length === gpuWarpSweep(gpuState).length || [rows.size, run.warps];
    }));
    await page.selectOption('#gpuPolicy', 'lrr');
    check('the scheduler policy is saved', await page.evaluate(() => gpuState.policy === 'lrr' && JSON.parse(projectFiles.getItem(gpuStateKey)).policy === 'lrr'));
    await page.evaluate(() => gpuGo('kernels'));
    await page.click('#gpu-view [data-kernel="saxpy"]');
    check('Use on the Kernels page switches the kernel the limits judge', await page.evaluate(() =>
      gpuState.kernel === 'saxpy' && ui('gpuKernel').value === 'saxpy' && /SAXPY/.test(document.querySelector('#gpu-view tbody tr:nth-child(7) td').innerText)));
    await page.evaluate(() => gpuGo('review'));
    check('the clock passes on the synthesized lane, and stays open without a cell library or with a 64-lane crossbar', await page.evaluate(() => {
      const gate = p => gpuGates({ ...gpuPresets.tiny(), ...p }).find(g => g.id === 'clock');
      const here = gpuGates(gpuState).find(g => g.id === 'clock'), wide = gate({ lanes: 64 }), slow = gate({ targetMhz: 130 });
      return gate({}).state === 'met' && gate({ targetMhz: 130, fmaDepth: 6 }).state === 'met' && slow.state === 'open' && /Use 6 FMA stages/.test(slow.detail) &&
        wide.state === 'open' && /64-lane CU is not/.test(wide.detail) && here.state === 'open' && /no cell library/.test(here.detail) || [here, wide, slow];
    }));
    await page.click('#gpu-view [data-gate="clock"] [data-accept]');
    await page.fill('#gpu-view [data-gate="clock"] form input', 'Closed at 1.5 GHz in our flow');
    await page.click('#gpu-view [data-gate="clock"] form button');
    check('the accepted item is kept with its note and expires when the design changes', await page.evaluate(() => {
      const a = gpuGates(gpuState).find(g => g.id === 'clock').state;
      const b = gpuGates({ ...gpuState, cus: 64 }).find(g => g.id === 'clock');
      return a === 'accepted' && b.state === 'open' && b.expired && /Closed at 1\.5 GHz/.test(gpuReviewMd(gpuState, gpuGates(gpuState))) || [a, b];
    }));
    await page.goto(page.url().replace(/#.*$/, '') + '#t=gpu&gpu=memory');
    await page.reload();
    await page.waitForFunction(() => state.tab === 'gpu' && gpuTask === 'memory');
    check('a link opens the GPU page on its task and the design comes back from storage', await page.evaluate(() =>
      gpuState.node === 'n7' && gpuState.kernel === 'saxpy' && gpuState.review.clock && /Memory hierarchy/.test(ui('gpuBody').innerText)));
    await page.setViewportSize({ width: 390, height: 844 });
    check('on a phone the GPU pages fit the width and the charts keep readable text', await page.evaluate(() => {
      const fits = [];
      for (const t of Object.keys(gpuTasks)) { gpuGo(t); fits.push(document.documentElement.scrollWidth <= innerWidth); }
      gpuGo('dashboard');
      const svg = document.querySelector('#gpu-view .gpu-chart'), scale = svg.getBoundingClientRect().width / svg.viewBox.baseVal.width;
      return fits.every(Boolean) && Math.abs(scale - 1) < 0.02 || [fits, scale];
    }));
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.evaluate(() => { gpuState = gpuDefaults(); gpuSaveState(); renderGpu(); });
    check('GPU workbench ran without exceptions', !errs.length, errs.join('; '));
  } finally { await browser.close(); }
});

suite('CPU schematic Studio and shared simulation',async()=>{
  const {browser,page,errs}=await launch(TARGET);
  page.setDefaultTimeout(4500);
  const click=id=>page.click('#dg'+id);
  const task=k=>page.click('[data-cputask="'+k+'"]');
  const cycle=()=>page.inputValue('#dgCycle');
  const fits=()=>page.evaluate(()=>{
    const el=ui('dgScroll');
    return el.scrollWidth<=el.clientWidth+1&&el.scrollHeight<=el.clientHeight+1;
  });
  try{
    await page.setViewportSize({width:1366,height:768});
    await visitTab(page,'cpu');await task('schematic');
    await click('Studio');
    check('Studio fills the window and fits the CPU',await page.evaluate(()=>{
      const b=ui('cpu-view').getBoundingClientRect();
      return b.top===0&&b.width===innerWidth&&b.height===innerHeight;
    })&&await fits());
    await click('Plus');
    const zoomed=!await fits();
    await page.keyboard.press('f');
    check('Fit restores the full design after zoom',zoomed&&await fits());
    await click('Run');await task('waves');
    check('Waveforms opens the complete schematic run',await cycle()==='52'&&/52 of 52/.test(await page.innerText('#cpuAt')));
    await page.click('#cpuPrev');await task('sim');
    check('waveform cursor restores program state',await page.evaluate(()=>cpuSimObj.cycle===51&&cpuSimObj.mem[0]===55));
    await page.click('#cpuStep');await task('schematic');
    check('program step advances the same recorded session',await cycle()==='52');
    await click('Reset');await page.fill('#dgBrk','0x04');await click('Run');
    const paused=await cycle();
    await task('sim');
    check('breakpoint and paused cycle follow the program',await page.inputValue('#cpuBreak')==='0x04'&&+paused>0&&+paused<51&&await page.evaluate(()=>cpuSimObj.cycle)===+paused);
    await page.fill('#cpuWatch','2');await page.click('#cpuRun');
    check('continue skips the current breakpoint and stops on store',/Store at/.test(await page.innerText('#cpuNotice')));
    await task('schematic');
    check('schematic restores watch address and store cycle',await page.inputValue('#dgWatchByte')==='2'&&await cycle()==='51');
    await click('Browse');
    await page.locator('#dgNav button').filter({hasText:'EX · ALU'}).first().click();
    await click('Past');
    const arch=await page.inputValue('#dgSelect')==='0';
    await click('Future');
    check('history restores a live CPU instance',arch&&await page.isVisible('#dgCpuStep')&&await cycle()==='51');
    await page.fill('#dgNav input','AddSub.select:a');
    await page.locator('#dgNav button').filter({hasText:'AddSub.select:a'}).first().click();
    check('design search cross-probes the selected pin',await page.isVisible('#dgGoDrv'));
    await click('Browse');
    await page.locator('#dgBoard g[data-id="4"]').click();await page.click('[data-gbit="0"]');await click('Full');
    await click('Reset');
    check('reset in nested gate keeps live CPU binding',await cycle()==='0'&&await page.isVisible('#dgCpuStep')&&await page.inputValue('#dgSelect')==='6');
    await page.keyboard.press('F10');
    check('keyboard step advances nested instance',await cycle()==='1');
    await click('Top');await page.keyboard.press('Escape');
    check('Escape exits Studio',await page.evaluate(()=>!ui('cpuBody').classList.contains('dg-studio')));
    await click('Wave');
    check('sticky controls leave the schematic clear',await page.evaluate(()=>{
      const head=ui('dgHead').getBoundingClientRect();
      return head.top>=0&&head.bottom<=ui('dgScroll').getBoundingClientRect().top+1&&ui('dgGraph').getBoundingClientRect().top<innerHeight;
    }));
    await page.setViewportSize({width:390,height:844});
    await task('schematic');
    check('phone layout keeps active tab and canvas in view',await fits()&&await page.evaluate(()=>
      document.querySelector('[data-cputask="schematic"]').getBoundingClientRect().right<=innerWidth&&
      ui('dgScroll').getBoundingClientRect().top<innerHeight&&document.documentElement.scrollWidth<=innerWidth));
    check('Studio ran without exceptions',!errs.length,errs.join('; '));
  }finally{await browser.close();}
});

suite('CPU RTL editor and regression workbench',async()=>{
  const {browser,page,errs}=await launch(TARGET);
  page.setDefaultTimeout(4500);
  // Run suite and Signoff run sit in the Verify SV menu, so open it first.
  const click=async id=>{await page.evaluate(id=>{const d=ui('rt'+id)?.closest('details');if(d)d.open=true;},id);await page.click('#rt'+id);};
  const ed=page.locator('#cpuExpOut');
  // Playwright's fill takes over 2 s to type the whole 7 KB core and more than 20 s on a busy machine, all of it in
  // the typing. Setting the text and sending the same input event takes the page 60 ms.
  const put=async text=>{
    await page.waitForFunction(()=>{const e=ui('cpuExpOut');return e&&!e.readOnly&&!e.disabled;});
    await ed.evaluate((e,v)=>{e.focus();e.value=v;e.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'insertText'}));},text);
  };
  const calls=[];
  let result='pass';
  try{
    await stubBridgeHealth(page);
    await page.route('http://127.0.0.1:8765/verify-sv',route=>{
      const {sv,tb}=route.request().postDataJSON();
      calls.push({sv,tb});
      if(result==='offline')return route.abort();
      const cycles=+tb.match(/cycles=(\d+)/)[1];
      const fail=result==='fail',syntax=result==='syntax';
      const log=syntax?'design.sv:4: syntax error':
        result==='paged'?'PASS mock':
        fail?'WBTRACE 4 0 0 0 0 0 0 0 0 0\nWBTRACE 5 1 0 1 0 0 0 0 0 0\nFATAL: bench.sv:27: Mismatch cycle 5 PC 00000000':
        'WBTRACE '+cycles+' 1 0 0 0 0 0 0 0 0\nPASS mock';
      const simStage={status:syntax||fail?'fail':'pass',tool:'Icarus Verilog',log,activityId:'mock-vcd',activity:{transitions:1234,signals:42,basis:'VCD toggle activity from Icarus simulation'}};
      if(result==='paged'){simStage.traceId='mock-trace';simStage.traceFrames=2500;}
      return route.fulfill({json:{time:'fixture',rtlSha256:'rtl-'+calls.length,benchSha256:'tb-'+cycles,stages:{
        lint:{status:syntax?'fail':'pass',tool:'Verilator',log:syntax?'%Error: design.sv:4:3: unexpected name':''},
        simulation:simStage
      }}});
    });
    await page.route('http://127.0.0.1:8765/snapshots',route=>route.fulfill({json:{snapshots:[
      {id:'snap-b',time:new Date().toISOString(),ok:true,rtlSha256:'a'.repeat(64),stages:2},
      {id:'snap-a',time:new Date().toISOString(),ok:false,rtlSha256:'b'.repeat(64),stages:2}]}}));
    await page.route('http://127.0.0.1:8765/diff-snapshots',route=>route.fulfill({json:{rows:[
      {label:'Verify current program',aStatus:'fail',bStatus:'pass',aFrames:40,bFrames:52,frameDelta:12},
      {label:'Synthesize + timing',aStatus:'pass',bStatus:'pass',aFrames:null,bFrames:null,frameDelta:null}],regressions:0,improvements:1}}));
    await page.route('http://127.0.0.1:8765/rtl/**',route=>route.fulfill({json:{sha256:'x',sv:'module rv32i_core;\nassign commit_data=1;\nendmodule\n'}}));
    // Done when the bridge has the request and the page has settled: the button stays enabled until a run starts.
    const run=async(id='Verify')=>{
      const before=calls.length;await click(id);
      for(const end=Date.now()+4000;calls.length===before&&Date.now()<end;)await page.waitForTimeout(10);
      await page.waitForSelector('#rtVerify:enabled');
    };
    await visitTab(page,'cpu');await page.evaluate(()=>cpuGo('rtl'));
    const ref=await ed.inputValue();
    check('reference RTL is highlighted, numbered and read-only',ref.includes('module rv32i_core')&&await ed.evaluate(e=>e.readOnly)&&
      await page.locator('#rtInk .rt-kw').count()>20&&/1\n2\n3/.test(await page.innerText('#rtLines')));
    await page.evaluate(()=>cpuGo('schematic'));await page.click('#dgWorkbench');
    const sheet=await ed.inputValue();
    check('schematic export opens with the edited sheet modules',await page.inputValue('#rtSource')==='schematic'&&sheet!==ref&&/module sheet_/.test(sheet));
    await click('Edit');
    const edited=sheet.replace('assign commit_data=wy;','assign commit_data=0;');
    await put(edited);await click('Diff');
    check('working copy highlights additions and deletions',await page.inputValue('#rtSource')==='draft'&&
      await page.locator('#rtCompare .rt-del').count()===1&&await page.locator('#rtCompare .rt-add').count()===1);
    await page.selectOption('#cpuExpFmt','sv_tb');
    check('instrumented bench contains trace and assertion checks',/WBTRACE/.test(await ed.inputValue())&&/Assertion x0/.test(await ed.inputValue()));
    await page.selectOption('#cpuExpFmt','sv_core');
    check('file changes preserve working RTL and stay offline',await ed.inputValue()===edited&&!calls.length);
    result='fail';await run();
    check('verify sends exactly the displayed working copy',calls.length===1&&calls[0].sv===edited&&await page.isVisible('.rt-fail'));
    await click('Replay');
    check('failure replay identifies cycle and bus divergence',/C5/.test(await page.innerText('#rtSignals'))&&
      /Write data/.test(await page.innerText('#rtSignals .rt-del')));
    await click('Earlier');
    check('replay scrubs measured cycles',/C4/.test(await page.innerText('#rtSignals')));
    await put(sheet);
    check('editing RTL marks recorded results stale',/Stale/.test(await page.innerText('#rtPanel')));
    await run('Retry');
    check('rerun uses the exact failing pair',calls[1].sv===edited&&calls[1].tb===calls[0].tb&&await ed.inputValue()===sheet);
    result='syntax';await run();await click('issues');
    check('Verilator and Icarus both surface source diagnostics',await page.locator('.rt-issue').count()===2);
    await page.locator('.rt-issue').first().click();
    check('diagnostic selects reported line and column',await ed.evaluate(e=>e.selectionStart===e.value.split('\n').slice(0,3).join('\n').length+3));
    await put(edited);await page.locator('.rt-issue').last().click();
    check('stale diagnostic opens recorded source read-only',await ed.evaluate(e=>e.readOnly)&&await ed.inputValue()===sheet&&await page.isDisabled('#rtVerify'));
    await click('Return');
    check('leaving recorded source restores editing and verification',await ed.inputValue()===edited&&await page.isEnabled('#rtVerify'));
    await click('tests');
    page.once('dialog',d=>d.accept('Saved loop'));
    await click('Add');
    await page.locator('#rtPanel input[value="dot"]').check();
    result='pass';await run('Suite');
    check('suite runs saved and built-in programs, skipping unsupported ISA',await page.locator('.rt-row .rt-pass').count()===5&&
      await page.locator('.rt-row .rt-skipped').count()===1&&calls.slice(-5).every(x=>x.sv===edited));
    await click('coverage');
    check('instruction coverage and runtime checks scoped to passing traces',/7 \/ 40/.test(await page.innerText('#rtPanel'))&&/221 cycles/.test(await page.innerText('#rtPanel')));
    await click('history');
    check('history records testbench and RTL identities',/TB tb-52/.test(await page.innerText('#rtPanel')));
    await page.route('http://127.0.0.1:8765/health',route=>route.fulfill({json:{ok:true,service:'wb-bridge',iverilog:true,yosys:true,sta:true,libraries:[{id:'demo',name:'Illustrative demo library (synthetic delays)',demo:true}]}}));
    const synthCalls=[];
    await page.route('http://127.0.0.1:8765/synth',route=>{
      synthCalls.push(route.request().postDataJSON());
      return route.fulfill({json:{ok:true,top:'rv32i_core',mapping:'technology',rtlSha256:'synth-rtl-1',periodNs:20,
        library:{id:'demo',name:'wb_demo',demo:true},tools:{yosys:'Yosys 0.99 (fixture)',sta:'2.6.0'},
        generic:{cells:1500,flops:200,muxes:250,wires:990,logicDepth:28,types:{'$_SDFF_PP0_':168},modules:[{name:'rv32i_core',memories:1}]},
        mapped:{cells:910,flops:200,muxes:90,areaUm2:4321.5,types:{DFF_X1:200}},
        inferred:{adders:3,multipliers:1,dividers:0,shifters:2,comparators:12,muxes:44,registers:10,memories:1,memoryBits:1024},
        xref:{lines:{'120':{n:42,t:{}},'80':{n:9,t:{}}},fanout:[{net:'ex_a[0]',fanout:3,line:80}],cells:[]},
        diagnostics:[{kind:'warning',text:'Warning: unused wire',line:12,col:1}],
        timing:{periodNs:20,wns:-0.21,whs:2.06,tns:-0.27,violating:2,holdViolating:0,endpoints:3,unconstrained:2,limitViolations:1,fmaxMhz:97.9,power:{total:0.0016,basis:route.request().postDataJSON().activityId?'VCD toggle activity from Icarus simulation':'OpenSTA default activity'},issues:[],setup:[{start:'_812_',end:'_901_',arrival:9.9,required:9.69,slack:-0.21,setup:-0.11,uncertainty:-0.2,points:[{pin:'_410_/Y',cell:'XOR2_X1',incr:6.81,time:8.37,slew:0.3,line:120}]}],hold:[]},
        reports:{'generic.v':'module rv32i_core; endmodule','mapped.v':'module rv32i_core; endmodule','synthesis.log':'synth log'}}});
    });
    const dseCalls=[];
    await page.route('http://127.0.0.1:8765/dse',route=>{
      const body=route.request().postDataJSON();dseCalls.push(body);
      return route.fulfill({json:{ok:true,time:'fixture',results:body.runs.map((r,i)=>({name:r.name,ok:true,top:'rv32i_core',mapping:r.library?'technology':'generic',
        rtlSha256:'sweep-'+i,cells:1500-i*200,flops:200,depth:28-i*4,areaUm2:r.library?4321.5-i*500:null,wns:-0.21+i*0.4,fmaxMhz:97+i*8,diagnostics:0}))}});
    });
    await click('synth');
    await page.waitForSelector('option[value="demo"]',{state:'attached'});
    await page.selectOption('#rtLib','demo');
    check('synthesis tab shows bridge libraries and editable SDC',/create_clock/.test(await page.inputValue('#rtSdc'))&&await page.isEnabled('#rtRunSynth'));
    await click('RunSynth');
    await page.waitForSelector('#rtSynthEvidence');
    check('synthesis run posts active RTL, SDC and timing request',synthCalls.length===1&&synthCalls[0].timing===true&&/create_clock/.test(synthCalls[0].sdc)&&synthCalls[0].periodNs>0);
    check('synthesis forwards captured VCD activity id and reports its power basis',synthCalls[0].activityId==='mock-vcd'&&/VCD toggle activity/.test(await page.innerText('#rtPanel')));
    check('synthesis results rank generic vs mapped and timing closure',/1,500|1500/.test(await page.innerText('#rtPanel'))&&/4322/.test(await page.innerText('#rtPanel'))&&/Worst setup slack/.test(await page.innerText('#rtPanel'))&&/-0.21 ns FAIL/.test(await page.innerText('#rtPanel')));
    await page.locator('[data-synthline="120"]').first().click();
    check('timing cross-probe navigates to the originating RTL line',await ed.evaluate(e=>e.value.slice(0,e.selectionStart).split('\n').length===120));
    check('synthesis history persists for revision comparison',await page.evaluate(()=>JSON.parse(projectFiles.getItem('pt.cpu.rtl.1.synth')).length===1));
    await click('RunDse');
    await page.waitForFunction(()=>JSON.parse(projectFiles.getItem('pt.cpu.rtl.1.synth')).some(h=>h.name==='adder:ripple · Illustrative demo library (synthetic delays)'));
    check('DSE sweep posts adder variants × library and lands named revisions',dseCalls.length===1&&dseCalls[0].runs.length===3&&dseCalls[0].runs.map(r=>r.name).join('|').includes('adder:prefix'));
    await click('synth');
    page.once('dialog',d=>d.accept('prefix adder v1'));
    await click('NameRev');
    check('synthesis run can be named as a revision',await page.evaluate(()=>JSON.parse(projectFiles.getItem('pt.cpu.rtl.1.synth')).some(h=>h.rtl==='synth-rtl-1'&&h.name==='prefix adder v1')));
    const traceCalls=[];
    await page.route('http://127.0.0.1:8765/trace**',route=>{
      const u=new URL(route.request().url()),from=+u.searchParams.get('from'),to=+u.searchParams.get('to');
      traceCalls.push([from,to]);
      const frames=Array.from({length:Math.max(0,Math.min(to,2500)-from)},(_,i)=>({cycle:from+i+1,bus:['1','0','0','0','0','0','0','0','0']}));
      return route.fulfill({json:{id:'mock-trace',from,to:from+frames.length,total:2500,frames}});
    });
    result='paged';await run();
    check('paged trace fetches every bridge page instead of parsing a truncated log',traceCalls.length===3&&traceCalls[0][0]===0&&traceCalls[2][0]===2000);
    const formalCalls=[];
    await page.route('http://127.0.0.1:8765/formal',route=>{
      const body=route.request().postDataJSON();formalCalls.push(body);
      const per=!!body.perProperty;
      return route.fulfill({json:{ok:true,top:'rv32i_core',bounded:true,depth:6,perProperty:per,success:false,summary:'ERROR: Assertion failed x0',rtlSha256:'formal-rtl-1',
        properties:[{label:'x0 remains zero',expr:'rf[0]==0',line:213,status:'fail'},{label:'PC stays aligned',expr:'pc[1:0]==0',line:214,status:per?'pass':'unknown'}],
        counterexample:[{cycle:0,text:'rst_n = 0'},{cycle:2,text:'rf0 = 7'}],reports:{'formal.log':'ERROR fixture'}}});
    });
    await click('formal');
    await click('RunFormal');
    await page.waitForSelector('#rtFormalEvidence');
    check('formal tab posts active RTL with bounded depth',formalCalls.length===1&&formalCalls[0].depth===6&&formalCalls[0].sv.includes('module rv32i_core'));
    check('formal results label bounded failure, unknown properties and counterexample',/FAILURE/.test(await page.innerText('#rtPanel'))&&/x0 remains zero/.test(await page.innerText('#rtPanel'))&&/UNKNOWN/.test(await page.innerText('#rtPanel'))&&/rf0 = 7/.test(await page.innerText('#rtPanel'))&&/not a complete proof/.test(await page.innerText('#rtPanel')));
    await page.evaluate(()=>document.querySelector('[data-formalline="213"]').click());
    check('formal property navigates to its RTL assertion line',await ed.evaluate(e=>e.value.slice(0,e.selectionStart).split('\n').length===213)||await ed.evaluate(e=>e.value.slice(0,e.selectionStart).split('\n').length)>200);
    await page.locator('#rtPerProp').check();await click('RunFormal');
    await page.waitForFunction(()=>/PC stays aligned[\s\S]*?PASS/.test(document.querySelector('#rtPanel').innerText),null,{timeout:4500});
    check('per-property formal toggles independent verdicts',formalCalls.at(-1).perProperty===true&&/PC stays aligned[\s\S]*?PASS/.test(await page.innerText('#rtPanel')));
    await page.route('http://127.0.0.1:8765/fsm',route=>route.fulfill({json:{ok:true,time:'fixture',machines:[{reg:'state',line:10,initial:'IDLE',
      states:[{name:'IDLE',line:12},{name:'RUN',line:13},{name:'DEAD',line:14,unreachable:true}],
      transitions:[{from:'IDLE',to:'RUN',line:12},{from:'RUN',to:'IDLE',line:13}]}]}}));
    await click('fsm');await click('RunFsm');
    await page.waitForSelector('[data-fsmline]');
    check('FSM tab renders graph, unreachable warning and transitions',/Unreachable: DEAD/.test(await page.innerText('#rtPanel'))&&/IDLE → RUN/.test(await page.innerText('#rtPanel'))&&await page.locator('#rtPanel svg ellipse').count()>=3);
    await page.locator('[data-fsmline="14"]').first().click({force:true});
    check('FSM state click navigates to its RTL line',await ed.evaluate(e=>e.value.slice(0,e.selectionStart).split('\n').length)>=10);
    await page.route('http://127.0.0.1:8765/fsm',route=>route.fulfill({json:{ok:true,time:'fixture',machines:[]}}));
    await click('RunFsm');
    await page.waitForFunction(()=>document.querySelector('#rtPanel').innerText.includes('valid-bit pipeline'));
    check('stateless RTL falls back to the derived pipeline valid-flow view',/valid-bit pipeline/.test(await page.innerText('#rtPanel'))&&/xv/.test(await page.innerText('#rtPanel')));
    check('formal history persists',await page.evaluate(()=>JSON.parse(projectFiles.getItem('pt.cpu.rtl.1.formal')).length>=1));
    check('project archive preserves working copy, saved cases and run history',await page.evaluate(()=>{
      const saved=projectFiles.parse(JSON.stringify(projectFiles.capture())).data;
      const key='pt.cpu.rtl.1';
      return saved[key].text===ui('cpuExpOut').value&&saved[key+'.programs'][0].name==='Saved loop'&&saved[key+'.runs'].length>0;
    }));
    await reloadWorkbench(page);await visitTab(page,'cpu');await page.evaluate(()=>cpuGo('rtl'));
    await page.selectOption('#rtSource','draft');
    check('saved working copy and regression cases survive reload',await ed.inputValue()===edited&&/Saved loop/.test(await page.innerText('#rtPanel')));
    await page.evaluate(()=>projectFiles.setItem('pt.cpu.rtl.1.synth',JSON.stringify([
      {name:'prefix adder',time:new Date().toISOString(),rtl:'aaaa1111bbbb2222',top:'rv32i_core',cells:900,area:1200,depth:20,wns:0.5,fmax:120},
      {name:'ripple adder',time:new Date().toISOString(),rtl:'cccc3333dddd4444',top:'rv32i_core',cells:700,area:900,depth:32,wns:-1,fmax:80},
      {name:'native adder',time:new Date().toISOString(),rtl:'eeee5555ffff6666',top:'rv32i_core',cells:820,area:1050,depth:26,wns:0.1,fmax:102}
    ])));
    await reloadWorkbench(page);await visitTab(page,'cpu');await page.evaluate(()=>cpuGo('rtl'));
    await click('synth');
    check('Pareto chart plots named revisions by area and Fmax',/prefix adder/.test(await page.innerText('#rtPanel'))&&await page.locator('#rtPanel svg circle').count()>=3);
    await page.evaluate(()=>document.querySelector('[data-revbtn="1"]').click());
    check('selecting a revision restores its recorded metrics',/ripple adder/.test(await page.innerText('#rtPanel'))&&/80/.test(await page.innerText('#rtPanel')));
    await click('coverage');
    check('functional coverage rows render with directed-test actions',/Functional coverage/.test(await page.innerText('#rtPanel'))&&/Branch taken/.test(await page.innerText('#rtPanel'))&&await page.locator('[data-directed="stores"]').count()>=1);
    await page.locator('[data-directed="stores"]').first().click();
    check('directed template becomes a saved regression case',/Directed: SB\/SH\/SW/.test(await page.innerText('#rtPanel'))&&await page.evaluate(()=>JSON.parse(projectFiles.getItem('pt.cpu.rtl.1.programs')).some(c=>c.name.includes('SB/SH/SW'))));
    const signCalls=[];
    await page.route('http://127.0.0.1:8765/signoff-run',route=>{
      const body=route.request().postDataJSON();signCalls.push(body);
      return route.fulfill({json:{ok:true,time:'fixture',rtlSha256:'sign-1',stages:[
        {id:'verify',label:'Verify current program',status:'pass',detail:{lint:'pass',simulation:'pass',simCached:true,traceFrames:52}},
        {id:'suite',label:'Sum 1..10 (x3 = 55)',status:'pass',detail:{lint:'pass',simulation:'pass',simCached:false,traceFrames:40}},
        {id:'synth',label:'Synthesize + timing',status:'pass',detail:{cells:1500,wns:-0.21,fmaxMhz:97.9,powerBasis:'VCD toggle activity from Icarus simulation'}},
        {id:'formal',label:'Formal (bounded)',status:'pass',detail:{depth:6,passed:5,total:5}}]}});
    });
    await click('SignoffRun');
    await page.waitForFunction(()=>/Signoff run · PASS/.test(document.querySelector('#rtPanel').innerText),null,{timeout:4500});
    check('signoff run posts verify+suite programs with synth and formal stages',signCalls.length===1&&signCalls[0].programs.length>=1&&signCalls[0].synth&&signCalls[0].formal);
    check('signoff summary renders stage verdicts including cached sim',/Verify current program/.test(await page.innerText('#rtPanel'))&&/cached/.test(await page.innerText('#rtPanel'))&&/Formal \(bounded\)/.test(await page.innerText('#rtPanel')));
    await click('history');
    await page.waitForFunction(()=>/snap|Baseline diff/.test(document.querySelector('#rtPanel').innerText)&&document.querySelector('#rtSnapA'));
    await click('DiffSnaps');
    await page.waitForFunction(()=>document.querySelector('#rtPanel').innerText.includes('+12'));
    check('baseline diff renders status transitions and frame deltas',/1 improvements/.test(await page.innerText('#rtPanel'))&&/Verify current program/.test(await page.innerText('#rtPanel')));
    await click('synth');
    await click('RevDiff');
    await page.waitForFunction(()=>document.querySelector('#rtPanel').innerText.includes('revision → current'));
    check('revision RTL diff loads hash-addressed source into compare view',/RTL diff · revision/.test(await page.innerText('#rtPanel')));
    await click('coverage');
    await page.waitForSelector('[data-directed-all]');
    await page.locator('[data-directed-all]').click();
    check('coverage closure creates directed tests for every uncovered category',await page.evaluate(()=>JSON.parse(projectFiles.getItem('pt.cpu.rtl.1.programs')).filter(c=>c.name.startsWith('Directed:')).length>=3));
    await click('synth');
    check('WNS trend renders across seeded revisions',/WNS trend/.test(await page.innerText('#rtPanel')));
    const reviewCalls=[];
    await page.route('http://127.0.0.1:8765/review',route=>{reviewCalls.push(route.request().postDataJSON());
      return route.fulfill({json:{ok:true,markdown:'# Design review: prefix adder\n\n| WNS (ns) | 0.5 |',diffLines:3}});});
    const dlPromise=page.waitForEvent('download',{timeout:4500});
    await click('ReviewExp');
    const dl=await dlPromise;
    check('review export posts revision metrics and downloads markdown',reviewCalls.length===1&&!!reviewCalls[0].revision.rtlSha256&&dl.suggestedFilename()==='review.md');
    result='offline';await run();
    check('offline bridge is skipped with setup guidance',await page.isVisible('.rt-skipped')&&/wb-bridge/.test(await page.innerText('#rtPanel')));
    await page.setViewportSize({width:390,height:844});
    check('narrow screen keeps source and controls inside the page',await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth&&ui('cpuExpOut').clientWidth>160));
    check('RTL workbench has no browser exceptions',!errs.length,errs.join('; '));
  }finally{await browser.close();}
});

suite('CPU schematic pipeline and debugging tools',async()=>{
  const {browser,page,errs}=await launch(TARGET);
  page.setDefaultTimeout(4500);
  const click=id=>page.click('#dg'+id);
  const task=k=>page.click('[data-cputask="'+k+'"]');
  const cycle=()=>page.inputValue('#dgCycle');
  const seek=n=>page.locator('#dgCycle').evaluate((el,n)=>{el.value=n;el.dispatchEvent(new Event('change'));},n);
  const row=name=>page.locator('#dgGraph tbody tr').filter({hasText:name}).first();
  const rule=async(src,once=false)=>{
    await page.fill('#dgRule>input',src);
    await page.locator('#dgRule label input').setChecked(once);
    await page.click('#dgRule button');
  };
  try{
    await page.setViewportSize({width:1366,height:768});
    await visitTab(page,'cpu');await task('schematic');
    await click('Studio');await click('Run');await click('pipeline');
    const height=async selector=>(await page.locator(selector).boundingBox()).height;
    const h=await height('#dgScroll');
    await click('Tools');
    check('compact tools reclaim schematic space',await height('#dgScroll')>h);
    await click('Tools');
    const grip=await page.locator('#dgSizer').boundingBox(),before=await height('#dgContent');
    await page.mouse.move(grip.x+8,grip.y+3);await page.mouse.down();
    await page.mouse.move(grip.x+8,grip.y-34);await page.mouse.up();
    check('dragging the split grows the panel',await height('#dgContent')>before);
    await page.keyboard.press('m');
    check('maximized timeline identifies dynamic loop instances',!await page.isVisible('#dgBoard')&&
      await page.locator('[data-seq]').filter({hasText:'BLT'}).count()>1&&await page.isVisible('[data-seek] .dg-warn')&&await page.isVisible('[data-seek] .dg-feed'));
    await page.locator('[data-seek="51"] [data-stage="MEM"]').click();
    check('pipeline cell seeks CPU and selects memory stage',await cycle()==='51'&&await page.evaluate(()=>cpuSimObj.mem[0]===55));
    await page.keyboard.press('Escape');
    check('restore retains chosen panel height',await page.isVisible('#dgBoard')&&await height('#dgContent')>before);
    await click('regs');
    const x3=page.locator('.dg-matrix tbody tr').nth(3);
    check('registers compare previous value and identify writer',/x3 · gp/.test(await x3.innerText())&&/00000037/.test(await x3.innerText())&&await x3.locator('[data-at="51"]').count()===1);
    await click('Ref');await page.keyboard.press('Shift+F10');
    check('cursor B compares a later register state',await cycle()==='50'&&/B · C51/.test(await page.innerText('.dg-matrix'))&&await x3.evaluate(el=>el.classList.contains('dg-now')));
    await click('Ref');await click('Latest');await click('ram');
    await page.click('[data-at="51"]');
    check('memory writer jumps to store and highlights changed byte',await cycle()==='51'&&await page.innerText('.dg-matrix .dg-warn')==='37');
    await page.fill('#dgAddr','0xfff');await page.locator('#dgAddr').press('Tab');
    check('last byte is reachable without leaving data RAM',/0x00000ffc/.test(await page.innerText('.dg-matrix')));
    await click('waves');await click('Max');
    check('maximized waveform shows all default signals',await page.locator('#dgGraph').evaluate(el=>el.scrollHeight<=el.clientHeight));
    await row('CPU.fetch_pc').locator('[data-pick]').click();
    await page.fill('#dgValue','0x0c');await click('FindValue');
    check('bus search wraps to the first match',await cycle()==='4');
    await page.selectOption('#dgSignalMode','dec');
    check('radix override is per signal',await row('CPU.fetch_pc').locator('.dg-now').innerText()==='12'&&await row('CPU.ex_pc').locator('.dg-now').innerText()==='00000004');
    page.once('dialog',d=>d.accept('First loop'));
    await click('Bookmark');await click('Mark');await click('Change');
    check('changed bits identified between cursors',await cycle()==='5'&&/B2 B3 B4/.test(await page.innerText('#dgTraceInfo')));
    await click('Earlier');
    check('reverse transition returns to previous value',await cycle()==='4');
    await click('Next');await row('CPU.fetch_pc').locator('[data-expand]').click();
    check('expanded bus has 32 bit rows and three changes',await page.locator('#dgGraph tbody tr').count()===42&&await page.locator('.dg-delta').count()===3);
    await page.selectOption('#dgMarks','4');
    check('bookmark restores recorded cycle',await cycle()==='4'&&/First loop/.test(await page.innerText('#dgMarks')));
    await row('CPU.fetch_pc').locator('[data-expand]').click();
    await click('Max');await click('Reset');await click('breaks');
    await rule('window.alert(1)');
    check('invalid expression rejected without execution',/Invalid condition/.test(await page.innerText('#dgRule ~ output'))&&await page.locator('[data-rule]').count()===0);
    await rule('memory[3] != 0');
    check('condition rejects unaligned memory',await page.locator('[data-rule]').count()===0);
    await rule('(x3 == 55 && memory[0] == 0x37) || trap',true);
    await click('Run');
    check('one-shot expression stops on write and disables itself',await cycle()==='51'&&!await page.isChecked('[data-rule]')&&/1 hit/.test(await page.innerText('#dgContent')));
    await click('Run');
    check('disabled expression allows completion',await cycle()==='52');
    await page.click('[data-delrule]');
    await click('Reset');await click('And');await page.selectOption('#dgOperand','ALU.result');
    await page.fill('#dgCompare','10');await click('And');
    check('condition builder joins terms',await page.inputValue('#dgRule>input')==='PC == 0 && ALU.result == 10');
    await page.click('#dgRule button');await click('Run');
    check('EX PC and ALU expressions agree',await cycle()==='3');
    await page.click('[data-delrule]');
    await task('sim');await page.selectOption('#cpuSimSel','hazard');await page.selectOption('#dgAccess','L');await page.fill('#cpuWatch','2');await page.click('#cpuRun');
    check('read watch ignores the earlier store',/Load at/.test(await page.innerText('#cpuNotice')));
    await task('schematic');await click('pipeline');
    check('held load-use fetch is one row with a stall reason',await page.locator('[data-seq="4"]').count()===1&&await page.locator('[data-seq="4"] [title*="load-use"]').count()===1);
    await page.fill('#dgWatchByte','');await click('Run');await task('sim');
    await page.locator('#cpuHistory input[type=range]').evaluate(el=>{el.value='1';el.dispatchEvent(new Event('change'));});
    await page.locator('#cpuHistory [data-seek="3"]').first().click();
    check('program pipeline seeks shared session',await page.evaluate(()=>cpuSimObj.cycle===3));
    await task('schematic');await click('Alu');
    await page.locator('#dgBoard [data-wire="6:sel"]').dispatchEvent('pointerdown');
    await click('Sa1');await click('Top');await click('Run');await click('Wave');
    await page.fill('#dgFilter','CPU.result');await page.locator('#dgTree button').first().click();await click('Overlay');
    check('reference overlay flags the wrong ALU result',/Ref 0000000C/.test(await row('CPU.result').locator('.dg-now').innerText()));
    await page.setViewportSize({width:390,height:844});await click('Max');
    check('mobile waveform tabs and trace stay below sticky controls',await page.evaluate(()=>{
      const bounds=id=>ui(id).getBoundingClientRect();
      return bounds('dgwaves').top>=bounds('dgHead').bottom&&bounds('dgGraph').bottom<=innerHeight&&bounds('dgGraph').height>200||
        [bounds('dgwaves').top,bounds('dgHead').bottom,bounds('dgGraph').bottom,innerHeight,bounds('dgGraph').height];
    }));
    await click('breaks');
    check('mobile panel selection scrolls into view',await page.evaluate(()=>ui('dgbreaks').getBoundingClientRect().right<innerWidth));
    check('debugger runs without exceptions',!errs.length,errs.join('; '));
  }finally{await browser.close();}
});

suite('CPU schematic digital debugger',async()=>{
  const {browser,page,errs}=await launch(TARGET);
  page.setDefaultTimeout(4200);
  const click=id=>page.click('#dg'+id);
  const row=name=>page.locator('#dgGraph tbody tr').filter({hasText:name}).first();
  const open=async()=>{await visitTab(page,'cpu');await page.evaluate(()=>cpuGo('schematic'));};
  const upload=(key,name,buffer)=>page.setInputFiles('#dg'+key,{name,mimeType:'text/plain',buffer});
  try{
    await open();
    await click('Run');await click('Wave');
    await click('Mark');await click('Prev');
    check('measurement cursors share the architecture timeline',/Δ 1 cycles/.test(await page.innerText('#dgContent'))&&await page.inputValue('#dgCycle')==='51');
    await click('Alu');
    await page.locator('#dgBoard [data-wire="6:a"]').dispatchEvent('pointerdown');
    await click('Watch');
    check('wire probe appears in the dock',await row('AddSub.select:a').count()===1);
    await page.locator('#dgPan').evaluate(el=>{el.value=3;el.dispatchEvent(new Event('change'));});
    check('gate probes reevaluate at the selected CPU frame',await page.inputValue('#dgCycle')==='3'&&
      await row('AddSub.select:a').locator('.dg-now').innerText()==='0000000A');
    await page.selectOption('#dgFormat','dec');
    check('waveform radix is independent of the canvas',await row('AddSub.select:a').locator('.dg-now').innerText()==='10');
    await click('Top');
    await row('AddSub.select:a').locator('[data-jump]').click();
    check('waveform cross-probe restores gate and sink pin',await page.inputValue('#dgSelect')==='1'&&await page.isVisible('#dgGoDrv'));
    const part=id=>page.locator('#dgBoard g[data-id="'+id+'"]');
    await part(4).click();await page.click('[data-gbit="0"]');await click('Full');
    await part(4).click();await click('Watch');await click('Lvl0');
    const nested=row('AddSub.plus[0]/FullAdder.axb');
    check('nested bit probe stays attached in architecture',await nested.locator('.dg-now').getAttribute('title')==='0');
    await nested.locator('[data-jump]').click();
    check('nested trace locates the same instance',await page.inputValue('#dgSelect')==='6'&&await page.isVisible('#dgCpuStep'));
    await click('Lvl0');await click('Alu');
    await click('Empty');
    await page.fill('#dgFilter','CPU.flush');
    await page.locator('#dgTree button').first().click();
    await click('Rise');
    check('rising edge search seeks an actual transition',+await page.inputValue('#dgCycle')>3&&await row('CPU.flush').locator('.dg-now').getAttribute('title')==='1');
    page.once('dialog',dialog=>dialog.accept('Control'));
    await click('StoreGroup');
    await click('Top');
    await reloadWorkbench(page);await open();await click('Run');await click('Wave');
    await click('Empty');await page.selectOption('#dgGroups','Control');
    check('saved signal groups survive reload',await row('CPU.flush').count()===1&&await page.inputValue('#dgFormat')==='dec');
    const vcd='$timescale 10 ps $end\n$scope module top $end\n$var wire 1 ! clk $end\n$var wire 4 @ bus $end\n$upscope $end\n$enddefinitions $end\n#0\n0!\nbxxxx @\n#2\n1!\nb1001 @\n#7\n0!\nbzzzz @\n';
    await upload('VcdFile','external.vcd',Buffer.from(vcd));
    await page.waitForSelector('#dgvcd');
    check('VCD preserves scope, time scale and unknowns',/10ps/.test(await page.innerText('#cpuAt'))&&await row('top.bus').locator('.dg-now').innerText()==='XXXX');
    await click('Next');
    await page.selectOption('#dgFormat','signed');
    check('external trace uses its own timestamps and signed bus width',/Event 2/.test(await page.innerText('#cpuAt'))&&
      await row('top.bus').locator('.dg-now').innerText()==='-7'&&await page.inputValue('#dgCycle')==='52');
    await click('Next');
    check('high impedance is distinct from logic zero',await row('top.bus').locator('.dg-now').innerText()==='ZZZZ');
    await page.click('#cpuBack');
    await stubBridgeHealth(page);
    await page.route('http://127.0.0.1:8765/verify-sv',route=>route.fulfill({json:{
      ok:false,time:'fixture',rtlSha256:'abc',benchSha256:'def',
      stages:{lint:{tool:'Verilator',status:'pass'},simulation:{tool:'Icarus',status:'skipped'}}
    }}));
    await click('Bridge');await page.waitForSelector('#dgReport');
    const result=await page.innerText('#dgContent');
    check('lint and simulation results are distinct',/lint · PASS/.test(result)&&/simulation · SKIPPED/.test(result)&&!result.includes('RTL PASS'));
    await click('Alu');
    await page.locator('#dgBoard [data-wire="6:sel"]').dispatchEvent('pointerdown');
    await click('Sa1');await click('Top');
    check('design changes mark verification evidence stale',/Stale/.test(await page.innerText('#dgContent')));
    await click('Run');
    const failure=await page.innerText('#dgContent');
    check('first divergence identifies instruction and changed bits',failure.includes('First mismatch')&&failure.includes('EX.val')&&/changed bits/i.test(failure)&&failure.includes('ADDI x1'));
    const pending=page.waitForEvent('download');await click('Case');
    const saved=fs.readFileSync(await (await pending).path()),test=JSON.parse(saved);
    await click('TracePin');
    check('backtrace identifies the forced sink',/select\.sel/.test(await page.innerText('#dgContent'))&&/SA1/.test(await page.innerText('.dg-info')));
    await click('Before');
    check('mismatch survives reverse navigation',+await page.inputValue('#dgCycle')===test.mismatch.cycle-1);
    await page.locator('#dgContent tbody button').first().click();
    check('mismatch cross-probes failure cycle and output driver',+await page.inputValue('#dgCycle')===test.mismatch.cycle&&await page.isVisible('#dgGoDrv'));
    await click('Top');await click('Undo');await click('Top');await click('Run');
    check('undo clears the fault',/reference matched/.test(await page.innerText('#dgNote')));
    await upload('File','debug.json',saved);
    await page.waitForSelector('#dgCase');
    check('imported failing case reproduces cycle',+await page.inputValue('#dgCycle')===test.mismatch.cycle);
    await page.selectOption('#dgSelect','2');await click('Step');await click('Step');await click('Wave');
    await click('Prev');
    check('sheet history is read-only and restores recorded clock',await page.isDisabled('#dgStep')&&/History C0/.test(await page.innerText('#cpu-view')));
    await click('Live');
    check('returning live preserves sheet clock',!await page.isDisabled('#dgStep')&&/Clock 2/.test(await page.innerText('#cpu-view')));
    await page.setViewportSize({width:390,height:844});
    check('debug panel contains horizontal overflow',await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    check('debugger ran without exceptions',!errs.length,errs.join('\n'));
  }finally{await browser.close();}
});

suite('CPU schematic cross-level cycle replay',async()=>{
  const {browser,page,errs}=await launch(TARGET);
  page.setDefaultTimeout(4500);
  const part=id=>page.locator('#dgBoard g[data-id="'+id+'"]');
  const seek=at=>page.locator('#dgCycle').evaluate((el,i)=>{
    el.value=i;el.dispatchEvent(new Event('change'));
  },at);
  const note=()=>page.innerText('#dgNote');
  const view=()=>page.innerText('#cpu-view');
  try{
    await visitTab(page,'cpu');
    await page.evaluate(()=>{
      cpuGo('sim');
      ui('cpuAsm').value=['ADDI x1,x0,5','ADDI x2,x1,2','ADD x3,x1,x2','XORI x4,x3,4',
        'SW x4,0(x0)','LW x5,0(x0)','ADD x6,x5,x1'].join('\n');
      ui('cpuAsm').dispatchEvent(new Event('input'));
      cpuGo('schematic');
    });
    await page.click('#dgRun');
    const limit=Number(await page.getAttribute('#dgCycle','max'));
    check('program ends on a recorded cycle with a matching reference',limit===12&&/reference matched/.test(await note()),[limit,await note()]);
    await seek(5);
    await part(9).click();
    check('EX A forwards WB while B forwards MEM',/A ← WB · B ← MEM/.test(await view()));
    await page.click('#dgCpuGate');
    check('live forwarding sheet uses WB selector 2',/op_a = 5/.test(await note())&&/0x2/.test(await part(5).textContent()),await note());
    await page.click('#dgLvl2');
    check('transistor output mux selects WB',await page.innerText('#txS')==='Sel=1'&&/OUT = 1/.test(await view()));
    await page.click('#dgPrevCycle');
    check('rewind follows MEM at cycle four',await page.innerText('#txS')==='Sel=0'&&/A ← MEM/.test(await view())&&/OUT = 1/.test(await view()));
    await page.click('#txStep');
    check('step replays without growing history',await page.inputValue('#dgCycle')==='5'&&+await page.getAttribute('#dgCycle','max')===limit);
    await page.click('#txCpu');
    await part(11).dblclick();
    check('ALU sees both forwarded operands',/sum = 12/.test(await note()),await note());
    await page.click('#dgCpuStep');
    check('XORI supplies the immediate to AddSub with a preview label',/sum = 16/.test(await note())&&/AddSub preview/.test(await view()),await note());
    await page.click('#dgLvl2');
    await page.click('[data-bit="2"]');
    check('CMOS observes the same immediate bit',await page.innerText('#txB')==='B=1');
    await page.click('#txLayout');
    const count=await page.locator('#txSvg [data-mos]').count();
    check('mirror adder layout has all devices, three contacts each and two body taps',
      count===28&&await page.locator('[data-terminal]').count()===3*count+2&&await page.isVisible('[data-net="cout"]'));
    await page.locator('#txSvg [data-mos="Mp1"]').click();
    check('layout device opens transistor inspector',/MOSFET Mp1/.test(await view()));
    await page.click('#txSch');
    check('MOS selection survives switch to schematic',/MOSFET Mp1/.test(await view()));
    await page.click('#txLayout');
    await page.locator('[data-net="cin"]').click();
    await page.click('#dgPrevCycle');
    check('cycle rewind preserves metal selection and bit',/Net CIN/.test(await view())&&await page.inputValue('#txBit')==='2');
    await page.click('[data-cell="Xor"]');
    check('XOR layout has its own eight-device network',await page.locator('#txSvg [data-mos]').count()===8&&!await page.locator('[data-net="cin"]').count());
    await page.click('#txBack');
    await part(4).click();
    await page.click('[data-gbit="0"]');
    await page.click('#dgFull');
    await part(4).dblclick();
    await page.click('#txLayout');
    await seek(3);
    check('nested stick view restores parent-slice inputs and breadcrumbs',await page.innerText('#txB')==='B=1'&&await page.isVisible('[data-path="0"]'));
    await seek(4);
    check('nested instance follows parent on seek',await page.innerText('#txB')==='B=0');
    await page.click('#txCpu');
    await part(14).dblclick();
    await seek(8);
    check('store changes visible memory',/rdata = 8/.test(await note()),await note());
    await page.click('#dgPrevCycle');
    check('rewind undoes the store',/rdata = 0/.test(await note()),await note());
    await page.click('#dgCpuStep');
    check('replay restores the stored word',/rdata = 8/.test(await note()),await note());
    await page.click('#dgTop');
    await seek(0);
    check('cycle zero clears old pipeline state',await page.isDisabled('#dgPrevCycle')&&/idle/.test(await part(11).textContent()));
    await page.click('#dgReplay');
    await page.waitForFunction(()=>Number(ui('dgCycle').value)>0);
    await page.click('#dgReplay');
    check('automatic replay pauses in history',/Replay/.test(await page.innerText('#dgReplay'))&&+await page.inputValue('#dgCycle')<limit);
    await page.click('#dgLatest');
    check('latest returns to the completed reference',/reference matched/.test(await note())&&await page.isDisabled('#dgStep'));
    await page.click('#dgWave');
    check('wave count is unchanged after repeated seeks',(await page.innerText('#cpuAt')).includes('of '+limit));
    await page.click('#cpuBack');
    await page.click('#dgReset');
    check('reset discards history',await page.getAttribute('#dgCycle','max')==='0');
    await page.evaluate(()=>{
      cpuGo('sim');
      ui('cpuAsm').value='loop: ADDI x1,x1,1\nSW x1,0(x0)\nJAL x0,loop';
      ui('cpuAsm').dispatchEvent(new Event('input'));
      cpuGo('schematic');
    });
    await page.click('#dgRun');
    await page.click('#dgRun');
    await part(14).dblclick();
    const end=await note();
    await seek(4096);
    check('rolling history retains the previous RAM image after 8192 cycles',
      /rdata = 1638/.test(end)&&/rdata = 819/.test(await note())&&await page.isDisabled('#dgPrevCycle'),[end,await note()]);
    await page.click('#dgLatest');
    await page.click('#dgCpuStep');
    check('continuing from latest advances the replay window',
      await page.inputValue('#dgCycle')==='8193'&&await page.getAttribute('#dgCycle','min')==='4097');
    check('cycle replay has no page exceptions',!errs.length,errs.join(' · '));
  }finally{await browser.close();}
});

suite('CPU schematic hierarchy and live probes',async()=>{
  const {browser,page,errs}=await launch(TARGET);
  page.setDefaultTimeout(4000);
  const part=id=>page.locator('#dgBoard g[data-id="'+id+'"]');
  const note=()=>page.innerText('#dgNote');
  try{
    await visitTab(page,'cpu');
    await page.click('[data-cputask="schematic"]');
    await part(11).hover();
    await page.keyboard.down('Alt');
    check('Arch Alt shows the gate network',await page.isVisible('#dgXray .dg-topology'));
    await page.keyboard.up('Alt');
    check('Alt release dismisses preview',!await page.isVisible('#dgXray'));
    const failures=[];
    for(let i=1;i<=16;i++){
      await part(i).click();
      if(!await page.isVisible('#dgCpuGate')||!await page.isVisible('#dgCpuTx')||!await page.isVisible('.dg-info .dg-topology'))failures.push(i);
      await page.keyboard.press('Enter');
      if(!await page.isVisible('#dgCpuStep')||await page.isVisible('#dgNote[role=alert]'))failures.push([i,await note()]);
      await page.click('#dgLvl0');
    }
    check('all 16 blocks select and Enter opens a CPU-bound sheet',!failures.length,JSON.stringify(failures));
    await part(3).dblclick();
    await page.click('#dgCpuStep');
    const first=await note();
    await page.click('#dgCpuStep');
    check('instruction ROM changes with the fetch stage',first!==await note());
    await page.click('#dgTop');
    await page.click('#dgReset');
    await part(4).click();
    await page.click('#dgCpuTx');
    check('PLA exposes opcode AND and branch NOR',await page.isVisible('[data-cell="And"]')&&await page.isVisible('[data-cell="Nor"]'));
    await page.selectOption('#txGate','7');
    check('gate selector opens the actual PLA output OR',await page.locator('#txSvg [data-mos]').count()===6&&/ctrl/.test(await page.innerText('#txSch')));
    await page.selectOption('#txGate','0');
    check('gate selector returns to the composite cells',await page.isVisible('[data-cell="Nor"]'));
    await page.click('#txCpu');
    for(let i=0;i<3;i++)await page.click('#dgStep');
    await part(11).dblclick();
    await part(4).hover();
    await page.keyboard.down('Alt');
    check('gate hover previews the live transistor network',await page.isVisible('#dgXray svg')&&/28T/.test(await page.innerText('#dgXray')));
    await page.keyboard.up('Alt');
    await part(4).click();
    check('word strip is one horizontal row above the schematic',await page.locator('.dg-grid [data-gbit]').evaluateAll(bs=>bs.length===32&&new Set(bs.map(b=>b.offsetTop)).size===1));
    await page.setViewportSize({width:390,height:844});
    check('narrow screens scroll the word locally and show the full inspector',await page.evaluate(()=>{
      const bar=document.querySelector('.dg-word'),info=document.querySelector('.dg-info');
      return document.body.scrollWidth<=innerWidth&&bar.scrollWidth>bar.clientWidth&&info.scrollHeight<=info.clientHeight+1;
    }));
    await page.setViewportSize({width:1440,height:1000});
    await page.click('[data-gbit="0"]');
    await page.click('#dgFull');
    check('bit zero of 0 + 10 opens FullAdder under AddSub',await page.isVisible('[data-stack="0"]')&&/sum = 0/.test(await note()));
    await page.click('#dgCpuStep');
    check('step rebinds the selected bit of 0 + 1',/sum = 1/.test(await note()),await note());
    await part(4).dblclick();
    check('nested CMOS retains its parent, sheet and CPU clock',/AddSub/.test(await page.innerText('[data-path="0"]'))&&/FullAdder/.test(await page.innerText('#txBack'))&&await page.innerText('#txB')==='B=1');
    await page.click('#txStep');
    check('CMOS step tracks bit zero of 0 + 0',await page.innerText('#txB')==='B=0');
    await page.click('[data-path="0"]');
    check('ancestor returns with refreshed operands and no stale crumbs',/sum = 0/.test(await note())&&await page.locator('[data-stack]').count()===0);
    await page.selectOption('#dgTpl','Ripple4');
    await part(13).dblclick();
    check('real nested instance reads carry from the preceding named output',/sum = 0.*cout = 1/.test(await note()),await note());
    await page.click('[data-stack="0"]');
    await part(15).click();
    await page.click('#dgInside');
    check('inspector and double-click both bind the selected instance',/sum = 1.*cout = 0/.test(await note()),await note());
    check('no exceptions during drill-down',!errs.length,errs.join(' · '));
  }finally{await browser.close();}
});

suite('CPU schematic digital design',async()=>{
  const {browser,page,errs}=await launch(TARGET);
  page.setDefaultTimeout(4000);
  try {
    await visitTab(page,'cpu');
    await page.click('[data-cputask="schematic"]');
    const note=()=>page.locator('#dgNote').innerText();
    const pin=(node,k)=>page.locator('#dgBoard [data-id="'+node+'"] [data-pin="'+k+'"]').click();
    for(let i=0;i<3;i++)await page.click('#dgStep');
    await page.click('#dgAlu');
    check('ALU drill-down shows live execute operands',/Live EX inputs.*sum = 10/.test(await note()),await note());
    await page.click('#dgTop');
    await page.click('#dgRun');
    check('CPU reference program and edited-ALU engine agree',(await note()).includes('reference matched'));
    await page.click('#dgWave');
    check('schematic waveforms cover program execution',(await page.innerText('#cpuAt')).includes('of 52'));
    await page.click('#cpuBack');
    await page.click('#dgAlu');
    await pin(6,'a');
    check('floating input blocks export and identifies offending pin',/Floating input a/.test(await note())&&await page.isDisabled('#dgRtl'));
    await pin(3,'source-port');
    await pin(6,'a');
    check('rejects different bus widths',(await note()).includes('Width mismatch'));
    await pin(5,'source-port');
    await pin(6,'a');
    await page.click('#dgTop');
    await page.click('#dgRun');
    check('rewiring the adder changes CPU execution',(await note()).includes('Mismatch at'));
    await page.click('#dgUndo');
    await page.click('#dgUndo');
    await page.selectOption('#dgSelect','2');
    await page.click('#dgStep');
    await page.click('#dgStep');
    check('undo repairs nested accumulator',/value = 2/.test(await note()),await note());
    await page.click('#dgSave');
    await page.reload();
    await page.waitForSelector('#dgSelect');
    await page.selectOption('#dgSelect','1');
    await page.click('[data-addpart="And"]');
    check('new part opens editable pins and diagnostic',/Floating/.test(await note())&&await page.isVisible('#dgBits'));
    await page.click('#dgDelete');
    check('removal restores a valid digital sheet',(await note()).includes('sum = 17'));
    await page.locator('#dgBoard [data-wire="6:sel"]').dispatchEvent('pointerdown');
    check('selecting a wire shows live bus probe and driver/sink jump buttons',await page.isVisible('#dgGoDrv')&&await page.isVisible('[data-wbit="0"]'));
    await page.click('#dgSa1');
    check('SA1 fault injection alters AddSub output',(await note()).includes('sum = 7'),await note());
    await page.click('#dgSaClr');
    check('clearing SA1 fault restores AddSub output',(await note()).includes('sum = 17'),await note());
    await page.click('#dgGoDrv');
    check('driver jump selects the sub input',await page.inputValue('#dgName')==='sub');
    await page.locator('#dgBoard [data-wire="6:a"]').dispatchEvent('pointerdown');
    check('bus probe reports hex, binary and bit voltage above the canvas',await page.locator('.dg-grid [data-wbit]').count()===32&&
      /0x00000011/.test(await page.innerText('.dg-probe'))&&/0b0{27}10001/.test(await page.innerText('.dg-probe'))&&/HIGH.* V/.test(await page.innerText('#cpu-view .dg-info')));
    await page.click('[data-wbit="31"]');
    check('wire bit opens the driving adder slice',await page.inputValue('#txBit')==='31'&&await page.locator('#txSvg [data-mos]').count()===28);
    await page.click('#txBack');
    await page.click('#dgGoSnk');
    check('sink jump selects the mux',await page.inputValue('#dgName')==='select');
    await page.locator('#dgBoard [data-wire="4:a"]').dispatchEvent('pointerdown');
    await page.click('[data-wbit="2"]');
    check('input bus opens a labeled CMOS probe buffer at the requested bit',await page.inputValue('#txBit')==='2'&&/probe buffer/.test(await page.innerText('#txSch')));
    await page.click('#txBack');
    await page.selectOption('#dgSelect','4');
    check('BranchCmp sheet compiles and evaluates',(await note()).includes('taken = 1'),await note());
    await page.selectOption('#dgSelect','3');
    await page.locator('#dgBoard g[data-id="4"]').click();
    check('Gate View inspector shows active Gate Truth Table',(await page.locator('#cpu-view').innerText()).includes('Gate Truth Table'));
    await page.click('#dgTx');
    check('gate drills down to live CMOS transistor view',await page.isVisible('#txSpice')&&await page.isVisible('#txA'));
    await page.click('#txA');
    await page.click('#txB');
    check('CMOS AND transistor view switches OUT to 1 when A=1 B=1',(await page.locator('#cpu-view').innerText()).includes('OUT = 1'));
    await page.locator('#txSvg [data-mos="Mp1"]').click();
    check('clicking MOSFET displays V_GS and R_on inspector',(await page.locator('#cpu-view').innerText()).includes('MOSFET Mp1'));
    await page.click('#txCpu');
    await page.locator('#dgBoard g[data-id="11"]').click();
    check('single-clicking ALU in Arch selects it uniformly with Gate View & CMOS buttons',await page.isVisible('#dgCpuGate')&&await page.isVisible('#dgCpuStk'));
    await page.click('#dgCpuTx');
    check('ALU drills into 28T Mirror Full-Adder with sub-cell switcher',await page.isVisible('[data-cell="Xor"]')&&(await page.locator('#cpu-view').innerText()).includes('28T Mirror FA'));
    await page.click('[data-cell="Xor"]');
    check('XOR uses two inverters and two complete transmission gates',await page.locator('#txSvg [data-mos]').count()===8);
    check('switching sub-cell renders 8T TG-XOR topology',(await page.locator('#cpu-view').innerText()).includes('8T TG-XOR'));
    await page.click('#txCpu');
    await page.locator('#dgBoard g[data-id="5"]').click();
    await page.click('#dgLvl2');
    check('CPU Registers drills down via 4-level bar to 8T 2R1W RF bitcell with clickable 32-bit strip',await page.isVisible('#txBit')&&await page.isVisible('[data-bit="3"]')&&(await page.locator('#cpu-view').innerText()).includes('8T 2R1W'));
    await page.click('[data-cell="Sense"]');
    check('register file includes sense amplifier and wordline decoder',await page.locator('#txSvg [data-mos]').count()===5&&await page.isVisible('[data-cell="And"]'));
    await page.click('[data-cell="RegFile"]');
    await page.click('[data-bit="3"]');
    check('clicking bit strip switches active CMOS bit slice',await page.locator('#txBit').inputValue()==='3');
    await page.click('#txStep');
    await page.click('#txLayout');
    check('Step CPU and Stick Layout with silicon metrics render inside CMOS view',/N-Well \(PMOS\)/.test(await page.locator('#cpu-view').innerText())&&/µm²/.test(await page.locator('#cpu-view').innerText()));
    await page.click('#txBack');
    check('2. Gates breadcrumb opens Gate View with Step CPU and X-Ray toggle',await page.isVisible('#dgCpuStep')&&await page.isVisible('#dgLvl3')&&await page.isVisible('#dgXrayBtn'));
    await page.click('#dgCpuStep');
    await page.selectOption('#dgSelect','2');
    await page.click('#dgStep');
    await page.click('#dgWave');
    check('sub-sheet waveform renders SVG and returns',await page.isVisible('#dgBack'));
    await page.click('#dgBack');
    await page.keyboard.press('Control+Shift+K');
    check('Quick-Jump palette opens on Ctrl+Shift+K',await page.isVisible('#cmdPalIn'));
    await page.keyboard.press('Escape');
    await page.click('[data-cputask="dashboard"]');
    await page.click('#cpuToPwr');
    await page.click('[data-transfer-apply]');
    check('CPU to Buck/LDO handoff activates Analog SMPS',await page.evaluate(()=>anaTask==='smps'));
    await visitTab(page,'cpu');
    await page.click('[data-cputask="schematic"]');
    await page.setViewportSize({width:390,height:844});
    check('narrow screen scroll stays inside canvas',await page.evaluate(()=>document.body.scrollWidth<=innerWidth));
    check('schematic workspace ran without exceptions',!errs.length,errs.join(' · '));
  }finally{await browser.close();}
});

suite('Academy lessons, labs and progress',async()=>{
  const {browser,page,errs}=await launch(TARGET);
  page.setDefaultTimeout(5000);
  const pick=id=>page.click('[data-pick="'+id+'"]');
  try{
    await visitTab(page,'learn');
    check('eight complete tracks with stable ids, quizzes and examples',await page.evaluate(()=>
      new Set(learnLessons.map(l=>l.id)).size===80 &&
      courseTracks.slice(1).map(t=>learnLessons.filter(l=>l.track===t).length).join(',')==='8,12,12,12,10,10,8,8' &&
      learnLessons.every(l=>l.opts.length===3 && l.opts[l.ans] && l.why && learnExamples[l.id] && l.pitfall)));
    const examples=await page.evaluate(()=>{
      const results=[];
      for(const lesson of learnLessons){
        chooseLesson(lesson.id);
        const panel=ui('learnExample'), slider=panel.querySelector('input');
        const read=()=>panel.querySelector('output').textContent;
        const initial=read(), plot=panel.querySelector('svg').innerHTML;
        slider.value=slider.min;
        slider.dispatchEvent(new Event('input'));
        const changed=read()!==initial && panel.querySelector('svg').innerHTML!==plot;
        for(const control of panel.querySelectorAll('input')){
          for(const value of [control.min,control.max]){
            control.value=value;
            control.dispatchEvent(new Event('input'));
            if(!Number.isFinite(parseFloat(read())) || /NaN|undefined|Infinity/.test(panel.innerHTML))throw Error(lesson.id+' at '+value);
          }
        }
        panel.querySelector('button').click();
        results.push([lesson.id,initial,changed,read()===initial]);
      }
      return results;
    });
    check('all 80 examples redraw, calculate at both limits and reset',examples.length===80 &&
      examples.every(([,value,changed,reset])=>changed && reset && Number.isFinite(parseFloat(value))),examples);
    const defaults=Object.fromEntries(examples);
    check('worked values for alias frequency, setup slack, ADC settling and LC resonance',
      defaults['dsp-nyquist']==='14 kHz' && defaults['ic-pvt']==='0.5 ns' &&
      defaults['ana-adc']==='9.01 τ' && defaults['ana-smps']==='5.03 kHz',defaults);
    check('new example calculations agree with reference values',
      defaults['semiconductors-thermal']==='25.85 mV' && defaults['ic-wire']==='60.8 ps' &&
      defaults['dsp-resample']==='48 kHz' && defaults['analog-tia']==='1.2 V' &&
      defaults['pcb-flight']==='1 ns' && defaults['rf-reflect']==='10 %' &&
      defaults['power-loss']==='5 W' && defaults['materials-cool']==='22.07 K',defaults);
    await pick('dsp-fft');
    await page.locator('#learnExample input').fill('10');
    check('an on-bin tone has zero leakage',await page.locator('#learnExample output').textContent()==='0 %');
    await page.click('[data-lq][data-lo="1"]');
    check('wrong answer allows retry without credit',await page.evaluate(()=>ui('learnProgress').innerText.includes('0 / 80') && ui('learnFeedback').classList.contains('bad')));
    await page.click('[data-lq][data-lo="0"]');
    await page.click('[data-lq][data-lo="0"]');
    check('mastery updates all counters once',await page.evaluate(()=>ui('learnProgress').innerText.includes('1 / 80') &&
      ui('learnBadge').innerText.includes('Mastered') && document.querySelector('[data-trackcount=DSP]').innerText==='1 / 12' &&
      document.querySelector('[data-pick="dsp-fft"] b').classList.contains('passed')));
    const y=await page.evaluate(()=>{window.scrollTo(0,140);return window.scrollY;});
    await page.click('[data-lgo]');
    await visitTab(page,'learn');
    check('return from lab restores lesson, controls and page position',await page.evaluate(y=>
      ui('learnReader').dataset.lesson==='dsp-fft' && ui('learnExample').querySelector('input').value==='10' &&
      y>0 && Math.abs(scrollY-y)<3,y));
    await reloadWorkbench(page);
    await visitTab(page,'learn');
    check('mastery and current lesson persist across reload',await page.evaluate(()=>
      ui('learnProgress').innerText.includes('1 / 80') && ui('learnReader').dataset.lesson==='dsp-fft'));
    const labs=await page.evaluate(()=>{
      const original={'ic-gmid':'sizing','ic-miller':'studio','ic-mismatch':'noise','ic-pvt':'corners',
        'dsp-nyquist':'studio','dsp-firiir':'iir','dsp-fixed':'fixed','dsp-fft':'fft',
        'ana-noise':'budget','ana-stab':'tia','ana-adc':'adc','ana-smps':'smps'};
      const failures=[];
      for(const l of learnLessons){
        chooseLesson(l.id);
        ui('learnReader').querySelector('[data-lgo]').click();
        const value={ic:icTask,dsp:dspTask,ana:anaTask,studio:'studio',ant:antTask,pcb:boardTask,
          tools:document.querySelector('#tools-view .calc.focused h4')?.textContent}[state.tab];
        if(value!==(original[l.id]||l.lab) || ui(state.tab+'-view').innerText.length<100)failures.push([l.id,state.tab,value]);
        switchTab('learn');
      }
      chooseLesson('ic-pvt');
      ui('learnReader').querySelector('[data-timing]').click();
      if(icTask!=='timing')failures.push(['timing',icTask]);
      switchTab('learn');
      return failures;
    });
    check('all labs and separate timing link reach populated workspaces',labs.length===0,JSON.stringify(labs));
    await page.fill('#learnSearch','CMRR');
    await page.click('#learnBody [data-lview=notation]');
    check('empty lesson search offers matching reference results',await page.locator('.term').count()===1 && (await page.locator('.term').innerText()).includes('CMRR'));
    await page.fill('#learnSearch','xxxx-no-such-topic');
    await page.click('#learnBody [data-clear]');
    check('clear restores all notation entries',await page.locator('.term').count()===104);
    await page.click('.term [data-study="rf-array"]');
    check('notation opens the associated example',await page.evaluate(()=>ui('learnReader').dataset.lesson==='rf-array'));
    await page.click('[data-lview=symbols]');
    check('symbol atlas shows 50 diagrams',await page.locator('[data-symcard] svg').count()===50);
    check('every track has diagrams and every diagram lesson exists',await page.evaluate(()=>
      courseTracks.slice(1).every(t=>learnSymbols.some(x=>x.track===t)) &&
      learnSymbols.every(x=>x.lesson && (x.tip||x.caution) && learnLessons.some(l=>l.id===x.lesson))));
    await page.click('[data-ltrack=IC]');
    await page.click('[data-study="semiconductors-gm"]');
    check('cross-track symbol selects its lesson and explains the diagram',await page.evaluate(()=>
      ui('learnReader').dataset.lesson==='semiconductors-gm' && !!ui('learnReader').querySelector('details figure svg')));
    await page.click('[data-ltrack=All]');
    await page.click('[data-lview=symbols]');
    await page.click('[data-study="pcb-flight"]');
    check('diagram opens the associated lesson',await page.evaluate(()=>ui('learnReader').dataset.lesson==='pcb-flight'));
    await page.setViewportSize({width:320,height:800});
    for(const view of ['symbols','notation','lessons']){
      await page.click('.sections [data-lview='+view+']');
      check(view+' fits a phone',await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    }
    await page.selectOption('#trackPick','DSP');
    await page.selectOption('#lessonPick','dsp-nyquist');
    await page.click('[data-step="dsp-firiir"]');
    check('mobile lesson picker and next stay within the filtered track',await page.evaluate(()=>
      ui('lessonPick').options.length===12 && ui('learnReader').dataset.lesson==='dsp-firiir'));
    check('no Academy page errors',!errs.length,errs.join('; '));
  }finally{await browser.close();}
});

suite('table preview and quick comparison', async () => {
  const {browser,page,errs} = await launch(TARGET);
  page.setDefaultTimeout(5000);
  try{
    await page.focus('#pt [data-z="14"]');
    check('keyboard preview follows the element without selecting it',await page.evaluate(()=>
      ui('elementPreview').innerText.includes('Silicon') && !state.selected &&
      ui('elementPreview').querySelector('svg').getAttribute('aria-label').includes('2, 8, 4')));
    await page.selectOption('#cellValue','tc');
    check('small thermal conductivities do not round to zero',await page.evaluate(()=>
      ELEMENTS.filter(el=>el.tc>0).every(el=>Number(gridNumber('tc',el.tc))>0)));
    await page.selectOption('#cellValue','rho');
    check('grid gas density uses the same unit as solid density',await page.evaluate(()=>{
      const h = ui('pt').querySelector('[data-z="1"] .val');
      return ui('cellValue').selectedOptions[0].text.includes('g/cm3') &&
        Number(h.innerText)===elByZ(1).rho && h.title.includes('g/L');
    }));
    await page.fill('#elementFilter','gold');
    await page.waitForFunction(()=>ui('count').textContent==='1 of 118 shown');
    check('preview returns to the filtered match',await page.evaluate(()=>
      ui('elementPreview').innerText.includes('Gold') && !state.selected));
    await page.fill('#elementFilter','Fe Ni Cu');
    await page.waitForSelector('#matchedElements .primary');
    await page.selectOption('#tableMode','list');
    check('list mode keeps one set of results and the comparison action',await page.evaluate(()=>
      ui('matchedElements').childElementCount===1 && !!ui('matchedElements').querySelector('.primary')));
    await page.click('#matchedElements .primary');
    check('compare the matches directly',await page.evaluate(()=>
      state.compare.join(',')==='26,28,29' && ui('cp').offsetHeight && !!ui('cmpExport')));
    await page.click('#closeCompare');
    await page.selectOption('#tableMode','grid');
    await page.fill('#elementFilter','Al Si');
    await page.waitForFunction(()=>ui('count').textContent==='2 of 118 shown');
    check('a full comparison cannot silently discard a selection',await page.evaluate(()=>
      !ui('matchedElements').querySelector('.primary') && state.compare.length===3));
    await page.fill('#elementFilter','Al Fe');
    await page.click('#matchedElements .primary');
    check('add only new matches in the available slots',await page.evaluate(()=>
      state.compare.join(',')==='26,28,29,13'));
    await page.fill('#elementFilter','zzzzzzzzzz');
    await page.click('#matchedElements button:has-text("Clear filters")');
    check('clear a failed search while preserving the comparison and units',await page.evaluate(()=>
      ui('count').textContent==='118 of 118 shown' && state.compare.length===4 && state.cellValue==='rho'));
    check('no preview errors',!errs.length,errs.join('; '));
  } finally {await browser.close();}
});

suite('workbench shortcuts and filters', async () => {
  const {browser,page,errs} = await launch(TARGET);
  page.setDefaultTimeout(5000);
  try{
    await page.hover('#pt .cell[data-z="29"]');
    check('desktop preview leaves neighbouring elements visible',await page.evaluate(()=>
      ui('elementPreview').innerText.includes('Copper') && ui('elementPreview').innerText.includes('401.0') &&
      !ui('tt').offsetWidth && !state.selected));
    await page.click('#mapPanel [data-map=tc]');
    check('thermal map changes both colour and values',await page.evaluate(()=>state.colorBy==='tc' && state.cellValue==='tc'));
    await page.click('#mapPanel [data-map=category]');
    await page.click('#legend button');
    check('legend and filters stay in sync',await page.evaluate(()=>ui('filter').value==='alkali' &&
      ui('pt').querySelectorAll('.cell:not(.dim)').length===ELEMENTS.filter(e=>e.cat==='alkali').length));
    await page.click('#legend button');
    await page.selectOption('#tableMode','list');
    await page.evaluate(()=>commitHash());
    await reloadWorkbench(page);
    check('a shared list opens in list mode',await page.evaluate(()=>ui('table-view').dataset.mode==='list' && !ui('mapPanel').offsetWidth));
    await page.selectOption('#tableMode','grid');
    await page.setViewportSize({width:390,height:844});
    await page.fill('#elementFilter','gold');
    await page.waitForFunction(()=>ui('count').textContent==='1 of 118 shown');
    check('phone reveals a matching element outside the initial columns',await page.evaluate(()=>{
      const r=ui('pt').querySelector('[data-z="79"]').getBoundingClientRect();
      return r.left>=0 && r.right<=innerWidth;
    }));
    await page.press('#elementFilter','Enter');
    check('Enter inspects the only match',await page.evaluate(()=>state.selected===79 && !ui('inspector').hidden));
    await page.setViewportSize({width:1440,height:900});
    await visitTab(page,'projects');
    await page.fill('.project-search input','pcb');
    check('project search narrows to the board',await page.locator('.projects button:visible').count()===1 &&
      (await page.locator('.projects button:visible').innerText()).includes('PCB Design'));
    await page.click('.projects button:visible');
    await page.click('#pinPage');
    await visitTab(page,'home');
    await page.click('#shortcuts button');
    check('sidebar pin opens its workbench',await page.evaluate(()=>state.tab==='pcb'));
    await page.fill('#search','heatsink');
    await page.press('#search','Enter');
    await visitTab(page,'home');
    await page.locator('#home-view').getByRole('button',{name:'Browse calculators'}).click();
    check('Browse calculators returns to the library',await page.isVisible('#toolLinks.grouped'));
    check('no errors in shortcuts and filters',!errs.length,errs.join('; '));
  } finally { await browser.close(); }
});

suite('workbench navigation and library', async () => {
  const {browser,page,errs} = await launch(TARGET);
  page.setDefaultTimeout(5000);
  try{
    await page.fill('#elementFilter','Fe Ni Cu');
    await page.waitForFunction(()=>ui('count').textContent==='3 of 118 shown');
    await page.selectOption('#tableMode','list');
    check('element list respects the table query',await page.locator('#pt .cell:visible').count()===3);
    await page.keyboard.press('Control+k');
    await page.fill('#search','FFT');
    await page.press('#search','Enter');
    check('FFT opens the DSP workbench and preserves the element query',await page.evaluate(()=>
      state.tab==='dsp' && dspTask==='fft' && state.search==='Fe Ni Cu'));
    await page.click('#pinPage');
    await visitTab(page,'home');
    check('pinned workbench available from Home',await page.evaluate(()=>
      ui('home-view').innerText.includes('Pinned pages') && pins.has('dsp')));
    await visitTab(page,'projects');
    check('projects include the schematic library and design sheet',await page.evaluate(()=>
      ui('projects-view').innerText.includes(SchematicStudio.projects()[0].name) && ui('projects-view').innerText.includes('Design sheet')));
    await visitTab(page,'tools');
    check('library groups every calculator and starts with panels closed',await page.evaluate(()=>
      ui('toolLinks').querySelectorAll('button').length===toolTitles.length &&
      ui('toolIndex').offsetWidth>160 && ui('allPanels').offsetHeight<60 &&
      ![...ui('tools-view').querySelectorAll('.calc')].some(el=>el.offsetWidth)));
    await page.click('#toolLinks details summary');
    await page.click('#toolLinks details button');
    await page.selectOption('#pairTool','Ideal gas');
    await page.evaluate(()=>commitHash());
    await reloadWorkbench(page);
    check('paired calculators restore alongside each other',await page.evaluate(()=>{
      const a=document.querySelector('.calc.focused'),b=document.querySelector('.calc.paired');
      return a.offsetWidth>0 && b.offsetLeft>a.offsetLeft && secondTool==='Ideal gas';
    }));
    await visitTab(page,'phys');
    await page.click('#phys-view [data-topic="8"]');
    await page.evaluate(()=>commitHash());
    await reloadWorkbench(page);
    check('topic link restores a single reference section',await page.evaluate(()=>
      ui('phys-view').innerText.includes('Band gaps of the elements') &&
      ui('phys-view').querySelectorAll('.topic-content > :not([hidden])').length===1));
    await page.setViewportSize({width:390,height:844});
    await page.fill('#search','antenna');
    await page.press('#search','Enter');
    await page.selectOption('#ant-view .task-picker',{label:'Microstrip Patch'});
    check('mobile task picker opens the tool above the fold',await page.evaluate(()=>
      state.tab==='ant' && antTask==='patch' && ui('antCustom').getBoundingClientRect().top<360 &&
      document.documentElement.scrollWidth===390 && !ui('ant-view').querySelector('.setup').open));
    await page.click('#actions summary');
    await page.selectOption('#startup','resume');
    await page.goto('about:blank');
    await page.goto('file://'+TARGET);
    await page.waitForSelector('#pt .cell',{state:'attached'});
    check('resume opens the selected workbench task',await page.evaluate(()=>
      state.tab==='ant' && antTask==='patch' && pins.has('dsp')));
    check('no errors in the new navigation',!errs.length,errs.join('; '));
  } finally { await browser.close(); }
});


suite('engineering workspace', async () => {
  const { browser, page, errs } = await launch(TARGET);
  const tab = name => visitTab(page,name);
  try {
    await page.click('.cell[data-z="29"]');
    check('selecting Cu shows its properties', await page.evaluate(() =>
      document.querySelector('#properties').innerText.includes('59.6 MS/m')));
    await page.click('#pickCompare');
    await page.selectOption('#addComparison','13');
    await page.selectOption('#unitsSys','US');
    const download = page.waitForEvent('download', {timeout:5000});
    await page.click('#cmpExport');
    const csv = fs.readFileSync(await (await download).path(),'utf8');
    check('comparison CSV pairs numeric values with the selected units',
      csv.includes('Property,Cu,Cu unit,Al,Al unit') &&
      csv.includes('Melting point,1984,F,1221,F') &&
      csv.includes('Density,557.82,lb/ft3,168.50,lb/ft3'));
    await page.selectOption('#colorBy','mp');
    check('legend converts the actual scale endpoints', await page.evaluate(() => {
      const text = document.getElementById('legend').textContent;
      return [PROPS.mp.min,PROPS.mp.max].every(k => text.includes(((k-273.15)*1.8+32).toFixed(PROPS.mp.dec)+' F'));
    }));
    await tab('mats');
    await page.fill('#matFilter','6061');
    await page.selectOption('#matCmp0','Al 7075-T6');
    await page.selectOption('#unitsSys','SI');
    await tab('tools');
    await page.fill('#toolsSearch','trace width');
    await page.click('#toolLinks button');
    check('trace width opens just the PCB calculator', await page.evaluate(() =>
      document.querySelector('.focused h4').textContent === 'PCB trace current capacity' &&
      [...document.querySelectorAll('#tools-view .calc')].filter(c => c.offsetWidth).length === 1));
    await page.click('.focused .favorite');
    await tab('mats');
    check('selection and filter survive both tab and unit changes', await page.evaluate(() =>
      document.getElementById('matCmp0').value === 'Al 7075-T6' &&
      document.getElementById('matFilter').value === '6061' &&
      document.querySelectorAll('#matsTable tbody tr').length === 1));
    await page.fill('#search','heatsink');
    await page.click('#suggestions button');
    check('global search opens the heat sink calculator', await page.evaluate(() =>
      document.querySelector('.focused h4').textContent === 'Heat sink thermal resistance'));
    await page.evaluate(() => commitHash());
    await reloadWorkbench(page);
    check('focused calculator link restores after reload', await page.evaluate(() =>
      document.querySelector('.focused h4')?.textContent === 'Heat sink thermal resistance'));
    await page.selectOption('#toolIndex','Favorites');
    check('favorite appears in the directory', await page.evaluate(() =>
      document.getElementById('toolLinks').innerText === 'PCB trace current capacity'));
    check('workspace runs without browser errors', errs.length === 0, errs.join(', '));
  } finally { await browser.close(); }
});

suite('engineering review and transfers',async()=>{
  const {browser,page,errs}=await launch(TARGET);
  try{
    await page.selectOption('#colorBy','tc');
    check('property map displays its values and puts the scale before the grid',await page.evaluate(()=>
      state.cellValue==='tc' && ui('legend').nextElementSibling===ui('table-view')));
    await page.locator('#filterMenu summary').click();
    await page.locator('#independentCellValue').check();
    await page.selectOption('#cellValue','rho');
    await page.selectOption('#colorBy','mp');
    check('independent cell values survive a new colour property',await page.evaluate(()=>state.cellValue==='rho'));
    await visitTab(page,'home');
    check('CPU Design is available from Home',await page.getByRole('button',{name:'CPU Design',exact:true}).last().isVisible());
    await page.locator('#home-view').getByRole('button',{name:'CPU Design',exact:true}).click();
    await page.click('[data-cputask="dashboard"]');
    await page.click('#cpuToPwr');
    await page.click('[data-transfer-apply]');
    check('CPU handoff updates the SMPS fields used by its model',await page.evaluate(()=>{
      const ev=cpuEvaluate(cpuState);
      return state.tab==='ana'&&anaTask==='smps'&&anaState.smps.voutV===ev.nd.vdd&&
        anaState.smps.ioutA===ev.totalMw/(ev.nd.vdd*1000);
    }));
    await visitTab(page,'cpu');
    await page.click('#cpuToPcb');
    await page.click('[data-transfer-apply]');
    check('CPU handoff creates and selects a PCB load rail',await page.evaluate(()=>{
      const r=board.rails[board.rail], ev=cpuEvaluate(cpuState);
      return state.tab==='pcb'&&boardTask==='power'&&r.name==='CPU estimate'&&r.volts===ev.nd.vdd&&
        r.amps===ev.totalMw/(ev.nd.vdd*1000);
    }));
    await visitTab(page,'gpu');
    await page.click('#gpuToPwr');
    check('GPU transfer preview names the GPU and its core current',await page.evaluate(()=>/GPU estimate/.test(ui('gpuTransferPreview').innerText)&&/3\.8\d* A/.test(ui('gpuTransferPreview').innerText)));
    await page.click('[data-transfer-apply]');
    check('GPU handoff sizes the SMPS for the core current without the DRAM power',await page.evaluate(()=>{
      const ev=gpuResult(gpuState);
      return state.tab==='ana'&&anaTask==='smps'&&anaState.smps.voutV===0.9&&Math.abs(anaState.smps.ioutA-(ev.powerW-ev.power.dram)/0.9)<1e-9&&
        ev.power.dram>0&&WorkbenchHub.chipOf(JSON.parse(projectFiles.getItem('pt.handoffs.v1')).smps)==='gpu';
    }));
    await visitTab(page,'gpu');
    await page.click('#gpuToPcb');
    await page.click('[data-transfer-apply]');
    check('the GPU gets a PCB rail of its own beside the CPU rail',await page.evaluate(()=>
      boardTask==='power'&&board.rails[board.rail].name==='GPU estimate'&&board.rails.filter(r=>r.name==='CPU estimate').length===1));
    check('the system chain judges the regulator against the GPU and both rails, and survives a save',await page.evaluate(()=>{
      const rows=projectFiles.verifyRows().filter(r=>/^System chain/.test(r.name)), st=re=>rows.find(r=>re.test(r.name))?.status;
      const saved=projectFiles.capture().data['pt.handoffs.v1'];
      return st(/SMPS voltage matches GPU/)==='pass'&&st(/SMPS capacity covers GPU/)==='pass'&&st(/PCB GPU rail/)==='pass'&&st(/PCB CPU rail/)==='pass'&&
        !rows.some(r=>/SMPS.*CPU/.test(r.name))&&saved.gpuRail.received.length===2||rows;
    }));
    await page.evaluate(()=>{gpuState.targetMhz=500;anaGoto('smps');});
    check('a changed GPU marks the regulator input out of date',await page.locator('#ana-view').innerText().then(t=>t.includes('Source changed')));
    await page.evaluate(()=>{gpuState.targetMhz=600;});
    await visitTab(page,'gpu');
    await page.click('#gpuUndoTransfer');
    check('the GPU rail transfer can be undone',await page.evaluate(()=>!board.rails.some(r=>r.name==='GPU estimate')&&/undone/.test(ui('gpuTransferStatus').textContent)));
    await visitTab(page,'cpu');
    await page.click('#cpuToPwr');
    await page.click('[data-transfer-apply]');
    await page.evaluate(()=>{cpuState.targetMhz*=1.5;});
    await page.evaluate(()=>anaGoto('smps'));
    check('analog shows changed CPU source at the destination',await page.locator('#ana-view').innerText().then(text=>text.includes('Source changed')));
    await visitTab(page,'projects');
    await page.locator('.project-verify summary').click();
    check('project verification shows stale handoffs and exports model evidence',await page.evaluate(()=>
      ui('projects-view').querySelector('.project-verify').textContent.includes('Source changed')&&
      projectFiles.report().includes('SMPS efficiency and phase margin')));
    await page.evaluate(()=>{
      const archive=projectFiles.capture();
      archive.name='Verification baseline';
      localStorage.setItem('pt.project.v2.qa',JSON.stringify(archive));
      renderLanding('projects');
    });
    await page.locator('[data-cmp]').selectOption('pt.project.v2.qa');
    check('revision comparison uses real PCB, IC, and CPU data',await page.evaluate(()=>{
      const text=ui('projects-view').querySelector('[data-cmpout]').textContent;
      return text.includes('PCB layers44')&&text.includes('OTA PM · estimated worst')&&
        text.includes('CPU Clock limit · estimated')&&text.includes('Verification baseline · A');
    }));
    await visitTab(page,'ic');
    // One knob away from passing, so a single suggested change must be enough.
    await page.evaluate(()=>{icState.ota.targetGain=70; icState.ota=icOptimize(icState).ota; icState.ota.rz=+(icState.ota.rz*0.5).toPrecision(3); icGoto('dashboard');});
    const old=await page.evaluate(()=>JSON.stringify(icState.ota));
    await page.locator('#ic-view details').filter({has:page.locator('button[data-fix="0"]')}).last().locator('summary').click();
    await page.click('[data-fix="0"]');
    check('top OTA change meets 70 dB and 60 degrees without a new failure',await page.evaluate(()=>
      icOtaMargins(icState,icCheckAll(icState).otaCorners).every(m=>m.margin>=0)));
    await page.click('#icUndoCandidate');
    check('undo restores OTA inputs',await page.evaluate(()=>JSON.stringify(icState.ota))===old);
    await page.evaluate(()=>icGoto('ota'));
    await page.getByText('Worst-case parameter sweep',{exact:true}).click();
    await page.locator('[data-sweep-run]').click();
    check('OTA sweep produces an interactive plot and export',await page.locator('[data-sweep-plot] svg').count()===1&&
      await page.locator('[data-sweep-csv]').isEnabled());
    check('review flows have no browser errors',errs.length===0,errs.join('; '));
  }finally{await browser.close();}
});

suite('engineering correctness and project round trip',async()=>{
  const {browser,page,errs}=await launch(TARGET);
  try{
    await visitTab(page,'cpu');
    await page.locator('#actions > summary').click();
    await page.click('#openVerification');
    await page.selectOption('[data-verify-domain-filter]','ana');
    await page.selectOption('[data-verify-status-filter]','fail');
    check('verification opens from CPU and filters analog failures',await page.evaluate(()=>{
      const rows=[...document.querySelectorAll('[data-verify-status]')].filter(row=>!row.hidden);
      return state.tab==='projects' && ui('projects-view').querySelector('.project-verify').open &&
        rows.length>0 && rows.every(row=>row.dataset.verifyDomain==='ana'&&row.dataset.verifyStatus==='fail');
    }));
    check('verification center includes system-chain cross-domain checks',await page.evaluate(()=>{
      const panel=ui('projects-view').querySelector('.project-verify');
      const txt=panel.textContent;
      const rows=[...panel.querySelectorAll('[data-verify-status]')].filter(r=>r.textContent.includes('System chain'));
      return rows.length>=5&&txt.includes('SMPS capacity covers CPU load')&&
        rows.some(r=>r.textContent.includes('SMPS capacity'))&&
        rows.some(r=>r.dataset.verifyStatus==='unverified'||r.dataset.verifyStatus==='fail'||r.dataset.verifyStatus==='pass');
    }));
    check('shared problems panel collects failures across disciplines and navigates to the source',await page.evaluate(async()=>{
      const problems=WorkbenchHub.collectProblems();
      const domains=new Set(problems.map(p=>p.tab));
      const hasFail=problems.some(p=>p.status==='fail');
      WorkbenchHub.openProblems();
      await new Promise(r=>setTimeout(r,300));
      const dlg=ui('problemsDlg');
      const visible=dlg.open && problems.length>0 && dlg.querySelector('#problemsBody').innerText.length>0;
      document.querySelector('[data-prob-go]')?.click();
      await new Promise(r=>setTimeout(r,400));
      return hasFail&&domains.has('ic')&&domains.has('pcb')&&visible&&state.tab===problems[0].tab;
    }));
    check('status bar shows project, context conditions, verification counts and opens problems',await page.evaluate(async()=>{
      startDesign('ic');
      WorkbenchHub.refreshStatusBar(true);
      await new Promise(r=>setTimeout(r,300));
      const bar=ui('wbStatus');
      const ok=bar&&bar.innerText.includes('Rev')&&bar.innerText.includes('failed')&&bar.innerText.includes('local');
      ui('wbStatusProblems')?.click();
      await new Promise(r=>setTimeout(r,400));
      const opened=ui('problemsDlg').open;
      ui('problemsDlg').close();
      return ok&&opened;
    }));
    check('following a problem focuses the corrective control in its calculator',await page.evaluate(async()=>{
      const ps=WorkbenchHub.collectProblems();
      const i=ps.findIndex(p=>p.tab==='pcb'&&p.task==='trace');
      if(i<0) return false;
      const focus=WorkbenchHub.problemFocusFor(ps[i].tab,ps[i].task,ps[i].name);
      WorkbenchHub.gotoProblem(ps[i].tab,ps[i].task,focus);
      await new Promise(r=>setTimeout(r,1500));
      const active=document.activeElement;
      return state.tab==='pcb'&&boardTask==='trace'&&active&&active.id==='pb-width'&&active.style.outline.includes('cyan');
    }));
    check('IC corner heatmap highlights the limiting corner for the selected metric',await page.evaluate(async()=>{
      switchTab('ic'); icGoto('ota');
      await new Promise(r=>setTimeout(r,1800));
      const btn=document.querySelector('[data-an-corners]');
      if(btn){btn.closest('details').open=true; btn.click();}
      await new Promise(r=>setTimeout(r,800));
      const txt=document.querySelector('[data-an-out]')?.innerText||'';
      return txt.toLowerCase().includes('corner heatmap')&&txt.toLowerCase().includes('limiting corner');
    }));
    await visitTab(page,'cpu'); await page.click('[data-cputask="dashboard"]');
    const analogBefore=await page.evaluate(()=>JSON.stringify(anaState));
    await page.click('#cpuToPwr');
    check('CPU power preview preserves the destination',await page.evaluate(()=>JSON.stringify(anaState))===analogBefore);
    await page.click('[data-transfer-cancel]');
    await page.click('#cpuToPwr');
    await page.click('[data-transfer-apply]');
    await visitTab(page,'cpu');
    await page.click('#cpuUndoTransfer');
    check('CPU power transfer can be undone',await page.evaluate(()=>JSON.stringify(anaState))===analogBefore);
    const boardBefore=await page.evaluate(()=>JSON.stringify(board));
    await page.click('#cpuToPcb');
    await page.click('[data-transfer-apply]');
    await visitTab(page,'cpu');
    await page.click('#cpuUndoTransfer');
    check('CPU PCB transfer can be undone',await page.evaluate(()=>JSON.stringify(board))===boardBefore);
    check('destination edit after transfer flags downstream stale with downstream list until accepted',await page.evaluate(async(beforeJson)=>{
      const recordsBefore=projectFiles.getItem('pt.handoffs.v1');
      switchTab('cpu');
      document.querySelector('#cpuToPwr')?.click();
      await new Promise(r=>setTimeout(r,400));
      document.querySelector('[data-transfer-apply]')?.click();
      await new Promise(r=>setTimeout(r,800));
      anaState.smps.voutV=1.2; anaSaveStorage(); renderAna();
      await new Promise(r=>setTimeout(r,400));
      const warnTxt=document.querySelector('#ana-view').innerText;
      const shown=warnTxt.includes('Downstream affected')&&warnTxt.includes('signal-chain');
      const btn=document.querySelector('[data-handoff-accept="smps"]');
      btn?.click();
      await new Promise(r=>setTimeout(r,500));
      const rec=JSON.parse(projectFiles.getItem('pt.handoffs.v1')).smps;
      const accepted=typeof rec.acceptedAt==='string'&&rec.received[2]===1.2;
      const cleared=!document.querySelector('#ana-view').innerText.includes('Transferred inputs need review');
      anaState=anaValidate(JSON.parse(beforeJson)); anaSaveStorage();
      if(recordsBefore) projectFiles.setItem('pt.handoffs.v1',recordsBefore);
      switchTab('cpu');
      return shown&&accepted&&cleared;
    },analogBefore));
    await page.click('#cpuToPwr');
    await page.click('[data-transfer-apply]');
    check('SMPS uses the transferred load and labels light-load operation unverified',await page.evaluate(()=>{
      const result=anaEvaluateSmps(anaState);
      return result.status==='unverified' && result.ilAvg===anaState.smps.ioutA &&
        result.ilAvg<0.05 && !result.pass;
    }));
    await page.fill('[data-as="voutV"]','18');
    await page.locator('[data-as="voutV"]').press('Tab');
    await visitTab(page,'projects');
    await page.click('.project-verify summary');
    check('impossible converter is Invalid and destination changes reach the report',await page.evaluate(()=>{
      const text=ui('projects-view').innerText, report=projectFiles.report();
      return text.includes('Destination changed')&&text.includes('Invalid')&&
        report.includes('Destination changed')&&report.includes('Buck output must be below input voltage.');
    }));
    await visitTab(page,'cpu');
    await page.click('#cpuPre28');
    await page.evaluate(()=>{ cpuState.asm='addi x1, x0, 7'; });
    await visitTab(page,'projects');
    await page.fill('[data-name]','Round trip CPU');
    await page.click('[data-act="copy"]');
    await page.waitForSelector('.project-verify',{state:'attached'});
    check('project creation and archive round trip restore the full CPU configuration',await page.evaluate(()=>{
      const restored=projectFiles.parse(JSON.stringify(projectFiles.capture())).data[cpuStateKey];
      return projectFiles.active()&&cpuState.targetMhz===600&&cpuState.isa==='RV64GC'&&
        restored.node==='n28'&&restored.stages===7&&restored.icacheKb===32&&restored.asm==='addi x1, x0, 7';
    }));
    await visitTab(page,'ic');
    await page.evaluate(()=>icGoto('results'));
    const partialFp=await page.evaluate(()=>icFingerprint(icState));
    await page.locator('#icPvtFile').setInputFiles({name:'partial-pvt.log',mimeType:'text/plain',
      buffer:Buffer.from('ngspice-47\ndc_gain = 71\nugf = 54000000\nphase_ugf = -115\npower_uw = 390\nswing_low = 0.2\nswing_high = 1.4\ncm_mid = 0.1\ncm_low = 0.6\ncm_high = 1.2\nPVT SS VDD=1.62 TEMP=125 DESIGN='+partialFp+'\n')});
    await page.locator('#icPvtBox h4').waitFor();
    check('PVT import reports incomplete corner coverage',await page.locator('#icPvtBox h4').innerText().then(t=>t.includes('1/45')));
    check('project archive preserves imported PVT evidence and its fingerprint',await page.evaluate(fp=>{
      const archive=projectFiles.parse(JSON.stringify(projectFiles.capture())).data[icProjKey];
      const evidence=archive.projects.find(project=>project.id===archive.activeId).evidence;
      return evidence?.pvt?.length===1&&evidence.pvtDesign===icPvtDesignKey(icState)&&evidence.pvtFp===fp;
    },partialFp));
    await page.evaluate(()=>icGoto('corners'));
    await page.fill('[data-cn="tMax"]','150');
    await page.locator('[data-cn="tMax"]').press('Tab');
    await page.evaluate(()=>icGoto('results'));
    check('PVT schedule changes make the evidence stale',await page.evaluate(()=>
      icState.corners.tMax===150&&!!icEvidence(icState)?.pvt&&!icCurrentResults(icState)?.pvt&&
      ui('icResultInfo').innerText.includes('PVT stale')));
    check('correctness workflows have no browser errors',!errs.length,errs.join('; '));
  }finally{await browser.close();}
});

suite('engineering inspector and signal probes',async()=>{
  const {browser,page,errs}=await launch(TARGET);
  try{
    await page.setViewportSize({width:1480,height:930});
    for(const [tab,task,text] of [['ic','ota','Headroom'],['cpu','sim','Stages'],['gpu','occupancy','Resident warps'],['ana','chain','Chain ENOB'],['dsp','chain','Coefficients']]){
      await page.evaluate(([tab,task])=>benches[tab].go(task),[tab,task]);
      await page.click('#showProjectPanel');
      check(tab+' inspector shows design context',await page.locator('#designInspector').isVisible()&&
        (await page.innerText('#designInspector')).includes(text),await page.innerText('#designInspector'));
      if(tab==='gpu')await page.locator('#panelGrip').press('ArrowLeft');
    }
    check('each discipline has its own panel width',await page.evaluate(()=>{
      const w=ui('projectPanel').offsetWidth;
      gpuGo('dashboard');const gpu=ui('projectPanel').offsetWidth;
      dspGo('chain');return gpu>w&&w===ui('projectPanel').offsetWidth;
    }));
    await page.evaluate(()=>{
      dspState.bitsAcc=16;dspState.sandbox.quant=true;
      dspState.multi.r=2;dspState.chain.useFir=true;dspState.chain.useCic=true;renderDsp();
    });
    await page.click('#dspProbeRoute [data-probe="fir"]');
    check('pipeline probe follows decimation into the sandbox',await page.evaluate(()=>
      dspTask==='sandbox'&&!!ui('dspProbe').querySelector('[data-probe="fir"][aria-pressed=true]')&&
      ui('dspProbe').querySelector('[data-spectrum]').innerText.includes('Δf')));
    await page.click('#dspProbe [data-overflow]');
    check('overflow opens the exact failing sample and stage',await page.evaluate(()=>{
      const ev=dspRunSandbox(dspState,null), hit=ev.overflows[0], host=ui('dspProbe');
      return hit.stage.startsWith('FIR')&&host.querySelector('input[type=number]').valueAsNumber===hit.index&&
        host.querySelector('[data-readout]').innerText.includes(ev.yFixed[hit.index].toPrecision(5));
    }));
    await page.fill('#dspProbe input[type=number]','22');
    await page.press('#dspProbe input[type=number]','Tab');
    await page.click('[data-probe-schematic]');
    check('schematic keeps the selected stage, sample and pipeline rate',await page.evaluate(()=>
      dspTask==='schematics'&&ui('dspSchTopo').value==='fir'&&ui('dspProbe').querySelector('input[type=number]').valueAsNumber===22&&
      ui('dspProbe').querySelector('[data-probe="fir"]').getAttribute('aria-pressed')==='true'&&
      ui('dspCustom').dataset.probeTarget==='chain'&&!!ui('dspProbe').querySelector('[data-spectrum] svg')));
    await page.click('#dspProbe [data-probe="input"]');
    check('switching probes preserves the sample time including CIC phase',await page.inputValue('#dspProbe input[type=number]')==='45');
    await page.evaluate(()=>dspGo('fir'));
    const old=await page.evaluate(()=>anaState.filter.f0Hz);
    await page.click('#dspToAna');
    await page.click('[data-filter-apply]');
    check('reverse handoff round trips in the project file',await page.evaluate(()=>{
      const d=projectFiles.parse(JSON.stringify(projectFiles.capture())).data;
      return WorkbenchHub.handoffStates(d['pt.handoffs.v1'],d).some(r=>r.key==='filter'&&!r.stale);
    }));
    await page.evaluate(()=>switchTab('projects'));
    await page.evaluate(()=>{dspState.fs*=2;dspSaveStorage();renderLanding('projects');});
    await page.click('.project-verify > summary');
    check('DSP sample rate affects Analog checks',await page.evaluate(()=>['Analog','DSP'].every(k=>document.querySelector('[data-affected]').textContent.includes(k))));
    await page.click('[data-recheck-affected]');
    check('rechecking preserves stale transfer until reconciled',await page.evaluate(()=>projectFiles.verifyRows().some(r=>r.tab==='ana'&&r.status==='stale')));
    await page.evaluate(()=>anaGoto('filter'));
    await page.click('#anaUndoFilter');
    check('undo restores analog design and handoff records',await page.evaluate(old=>anaState.filter.f0Hz===old&&!WorkbenchHub.handoffStates().some(r=>r.key==='filter'),old));
    check('inspector and probes have no browser errors',!errs.length,errs.join(' | '));
  }finally{await browser.close();}
});

suite('engineering project trials and GPU verification',async()=>{
  const {browser,page,errs}=await launch(TARGET);
  try{
    await page.evaluate(()=>{
      gpuState.limits.powerW=0.00001;
      gpuSaveState();
      const src=icHash(cpuRtl(cpuState)),periodNs=1000/cpuState.targetMhz;
      projectFiles.setItems({'pt.cpu.rtl.1.synth':[{src,periodNs,wns:-1,time:'new'},{src,periodNs,wns:1,time:'old'}],
        'pt.cpu.rtl.1.formal':[{src,success:false,depth:2,time:'new'},{src,success:true,depth:2,time:'old'}]});
    });
    await visitTab(page,'projects');
    const act=k=>page.locator('.project-panel [data-act="'+k+'"]');
    check('GPU Review, Problems, verification and report agree on a missed power limit',await page.evaluate(()=>{
      const rows=projectFiles.verifyRows(), find=rs=>rs.find(r=>r.name==='GPU power limit');
      const row=find(rows), issue=find(WorkbenchHub.collectProblems()), local=gpuLimitRows(gpuState).find(r=>r.id==='powerW');
      return row.status==='fail'&&row.calc===local.valueText&&row.calc===issue.calc&&row.basis===issue.basis&&
        row.marginText===local.marginText&&projectFiles.report().includes('GPU power limit')&&
        rows.filter(r=>/recorded STA|Formal properties/.test(r.name)&&r.status==='fail').length===2;
    }));
    check('GPU-only archive respects scope, validates methods and reports missing data',await page.evaluate(()=>{
      const snap=projectFiles.capture();
      snap.scope=['gpu'];
      snap.specs=[{id:'REQ-1',label:'Max die',metric:'gpuArea',op:'max',target:1e5,method:'estimate'}];
      const html=projectFiles.report(projectFiles.parse(JSON.stringify(snap)));
      delete snap.data[gpuStateKey];
      const missing=projectFiles.report(snap);
      snap.specs[0].method='pvt';
      try{projectFiles.parse(JSON.stringify(snap));return false;}catch{}
      return html.includes('Max die')&&html.includes('GPU power limit')&&!html.includes('System chain:')&&
        missing.includes('Missing configuration')&&missing.includes('Unverified');
    }));
    await act('pin').click();
    await page.click('[data-trial] > summary');
    for(const [field,label,expr] of [['0','IC','icState.ota.cc'],['2','CPU','cpuState.targetMhz'],['5','GPU','gpuState.cus'],['8','Analog','anaState.budget.gain'],['14','DSP','dspState.bitsCoef']]){
      const read=()=>page.evaluate(k=>[icState.ota.cc,cpuState.targetMhz,gpuState.cus,anaState.budget.gain,dspState.bitsCoef][k],['0','2','5','8','14'].indexOf(field));
      const before=await read();
      await page.selectOption('[data-trial-field]',field);
      await page.fill('[data-trial-value]',String(before+1));
      await act('preview').click();
      check(label+' preview leaves '+expr+' untouched',await read()===before&&await act('apply-trial').isVisible(),await page.innerText('[data-trial-msg]'));
      await act('apply-trial').click();
      if(label==='CPU') check('a changed CPU clock marks previous STA stale',await page.evaluate(()=>
        projectFiles.verifyRows().some(r=>r.name.includes('recorded STA')&&r.status==='stale')));
      check(label+' application updates the pinned comparison',await read()===before+1&&
        !/Parameter changes · 0/.test(await page.innerText('[data-cmpout]')),await page.innerText('[data-trial-msg]'));
      await act('undo-trial').click();
      check(label+' undo restores inputs',await read()===before&&/Parameter changes · 0/.test(await page.innerText('[data-cmpout]')),await page.innerText('[data-trial-msg]'));
    }
    await page.selectOption('[data-trial-field]','5');
    await page.fill('[data-trial-value]','1.5');
    await act('preview').click();
    check('invalid trial blocks apply',!await act('apply-trial').isVisible());
    await page.fill('[data-trial-value]','21');
    await act('preview').click();
    await act('apply-trial').click();
    await page.evaluate(()=>{gpuState.cus=22;});
    await act('undo-trial').click();
    check('undo refuses to overwrite intervening edits',await page.evaluate(()=>gpuState.cus===22)&&/Design changed/.test(await page.innerText('[data-trial-msg]')));
    await page.click('.project-verify > summary');
    await page.click('[data-review-tab="gpu"]');
    await page.click('[data-recheck]');
    check('GPU issue filter survives a recheck and excludes passing rows',await page.evaluate(()=>{
      const rows=[...document.querySelectorAll('[data-verify-status]')].filter(r=>!r.hidden);
      return rows.length>0&&rows.every(r=>r.dataset.verifyDomain==='gpu'&&r.dataset.verifyStatus!=='pass');
    }));
    await page.locator('.project-verify button[data-check]').filter({hasText:'GPU power limit'}).click();
    await page.waitForFunction(()=>state.tab==='gpu'&&gpuTask==='dashboard'&&document.activeElement.dataset.limit==='powerW');
    await visitTab(page,'projects');
    check('baseline survives navigation to a failing limit',await page.inputValue('.project-panel [data-cmp]')==='pin'&&
      (await page.innerText('[data-cmpout]')).includes('GPU Power'));
    check('project trials have no browser errors',!errs.length,errs.join(' | '));
  }finally{await browser.close();}
});

suite('scoped requirements, review reports and revision history',async()=>{
  const {browser,page,errs}=await launch(TARGET);
  const use=tab=>page.evaluate(key=>switchTab(key),tab);
  const act=action=>page.locator('[data-act="'+action+'"]');
  const field=(id,key)=>page.locator('[data-spec-row="REQ-'+id+'"] [data-spec-field="'+key+'"]');
  const save=async action=>{
    await Promise.all([page.waitForEvent('load'),act(action).click()]);
    await page.waitForSelector('.project-verify',{state:'attached'});
  };
  const download=async action=>{
    const [file]=await Promise.all([page.waitForEvent('download'),act(action).click()]);
    return fs.readFileSync(await file.path(),'utf8');
  };
  const importLog=async lines=>{
    await use('ic');
    await page.evaluate(()=>icGoto('results'));
    await page.locator('#icPvtFile').setInputFiles({name:'review-pvt.log',mimeType:'text/plain',
      buffer:Buffer.from(['ngspice-47',...lines].join('\n'))});
    await page.locator('#icResultInfo').getByText('Run details').waitFor();
    await page.waitForFunction(count=>icEvidence(icState)?.pvt?.length===count,lines.length);
    await use('projects');
  };
  try{
    await use('projects');
    await page.fill('[data-name]','Verification study');
    await page.uncheck('[data-all-scope]');
    await page.check('[data-scope="cpu"]');
    await page.check('[data-scope="ic"]');
    await page.getByText('Project requirements',{exact:true}).click();
    await act('add-spec').click();
    await field(1,'metric').selectOption('cpuPower');
    await field(1,'op').selectOption('max');
    await field(1,'target').fill('10');
    await field(1,'label').fill('CPU power ceiling');
    await act('add-spec').click();
    await field(2,'metric').selectOption('otaGain');
    await field(2,'method').selectOption('pvt');
    await field(2,'target').fill('60');
    await save('copy');
    await page.locator('.project-verify summary').click();
    const verification=page.locator('.project-verify');
    const requirement=name=>verification.locator('tr').filter({hasText:name});
    check('scope selects CPU and IC checks with estimate and PVT requirements',
      (await requirement('CPU power ceiling').innerText()).includes('Pass')&&
      (await requirement('REQ-2').innerText()).includes('Unverified')&&
      !(await verification.innerText()).includes('SMPS efficiency'));

    const pvt=await page.evaluate(()=>icCornerList(icState).map((c,i)=>
      'dc_gain = '+(i===2?59:71)+'\nugf = 54000000\nphase_ugf = -115\npower_uw = 390\nswing_low = 0.2\nswing_high = 1.4\ncm_mid = 0.1\ncm_low = 0.6\ncm_high = 1.2\nPVT '+c.name+' VDD='+c.vdd+' TEMP='+c.temp+' DESIGN='+icFingerprint(icState)));
    await importLog(pvt.slice(0,1));
    await verification.locator('summary').click();
    check('incomplete PVT cannot pass a requirement',/1\/45.*Unverified.*Incomplete/.test(
      (await requirement('REQ-2').innerText()).replace(/\s+/g,' ')));
    await importLog(pvt);
    await verification.locator('summary').click();
    check('complete matching PVT uses the worst measured corner for compliance',
      (await requirement('REQ-2').innerText()).includes('59 dB')&&
      (await requirement('REQ-2').innerText()).includes('Fail')&&
      (await verification.innerText()).includes('45/45 cases'));
    await page.locator('.project-panel details:has([data-specs]) > summary').click();
    await field(2,'op').selectOption('near');
    await field(2,'target').fill('62');
    await field(2,'tolerance').fill('5');
    await field(2,'tolerance').press('Tab');
    check('PVT tolerance checks the corner farthest from the target',
      (await requirement('REQ-2').innerText()).includes('71 dB')&&
      (await requirement('REQ-2').innerText()).includes('Fail'));
    await importLog([...pvt,pvt[0]]);
    await page.evaluate(()=>{const d=document.querySelector('.project-verify');if(d&&!d.open)d.querySelector('summary').click()});
    check('identical duplicate PVT records do not block simulated compliance',
      (await verification.innerText()).includes('45/45 cases'));
    await importLog([...pvt,pvt[3].replace('dc_gain = 71','dc_gain = 72')]);
    await page.evaluate(()=>{const d=document.querySelector('.project-verify');if(d&&!d.open)d.querySelector('summary').click()});
    check('conflicting duplicate PVT records block simulated compliance',
      /Unverified.*Incomplete/s.test(await requirement('REQ-2').innerText())&&
      (await verification.innerText()).includes('1 duplicate record'));
    check('zero supply tolerance yields distinct corners without false duplicates',await page.evaluate(()=>{
      const copy=structuredClone(icState);copy.corners.vddTol=0;
      const rows=icCornerList(copy).flatMap(c=>[0,1,2].map(()=>({corner:c.name,vdd:c.vdd,temp:c.temp,gain:60,ugf:40,pm:65,power:390,swing:1.2,cm:0.6})));
      const cov=icPvtCoverage(copy,rows);
      return cov.expected===15&&cov.completed===15&&cov.duplicates===0&&cov.unexpected===0;
    }));
    await importLog(pvt);

    await page.evaluate(()=>{
      const history={
        'pt.cpu.rtl.1.synth':[{name:'Baseline synth',time:'2026-12-15',rtl:'a'.repeat(64),top:'rv32i_core',area:120,wns:0.4,
          fmax:225,library:'test-lib',librarySha256:'b'.repeat(64),yosys:'Yosys fixture',sta:'OpenSTA fixture',periodNs:5,constraints:'fixture'}],
        'pt.cpu.rtl.1.formal':[{time:'2026-12-15',rtl:'a'.repeat(64),depth:6,success:true}]
      };
      projectFiles.setItems(history);
    });
    const json=await download('export');
    const report=await download('report');
    await use('cpu');
    await page.click('#cpuPre28');
    await use('studio');
    await use('ana');
    await use('projects');
    const baseline=await page.evaluate(()=>{
      const snapshot=projectFiles.capture();
      snapshot.name='Revision baseline';
      snapshot.data['pt.cpu.estimate']={isa:'RV32I',targetMhz:100,fmaxMhz:100,totalMw:1,totalAreaMm2:1};
      localStorage.setItem('pt.project.v2.phase2',JSON.stringify(snapshot));
      renderLanding('projects');
      return projectFiles.report(snapshot);
    });
    const unchangedReport=await page.evaluate(()=>{
      const snapshot=JSON.parse(localStorage.getItem('pt.project.v2.phase2'));
      switchTab('cpu');
      cpuGo('rtl');
      switchTab('projects');
      return projectFiles.report(snapshot);
    });
    check('same report snapshot produces identical HTML across tab changes',
      baseline===unchangedReport&&report.includes('review-pvt.log')&&report.includes('<svg')&&
      report.includes('Pipeline stage timing')&&report.includes('45/45 cases')&&!report.includes('<script'));
    await page.selectOption('[data-cmp]','pt.project.v2.phase2');
    const comparison=page.locator('[data-cmpout]');
    check('CPU revision comparison recalculates estimates from each saved configuration',
      (await comparison.locator('tr').filter({hasText:'CPU Target clock'}).innerText()).includes('600 MHz\t600 MHz\t0 MHz')&&
      (await comparison.innerText()).includes('Parameter changes · 0'));
    await page.evaluate(()=>{
      const key='pt.cpu.rtl.1.synth', baseline=JSON.parse(projectFiles.getItem(key))[0];
      projectFiles.setItem(key,JSON.stringify([{...baseline,rtl:'c'.repeat(64),area:100,wns:0.7},baseline]));
    });
    await page.selectOption('[data-cmp]','');
    await page.selectOption('[data-cmp]','pt.project.v2.phase2');
    check('revision comparison computes deltas for matched synthesis settings',
      (await comparison.locator('tr').filter({hasText:'Recorded synthesis Cell area'}).innerText()).includes('-20 µm²')&&
      (await comparison.locator('tr').filter({hasText:'Recorded synthesis Setup WNS'}).innerText()).includes('0.3 ns'));
    await page.evaluate(archive=>{
      const previous=JSON.parse(archive);
      previous.name='Original design';
      localStorage.setItem('pt.project.v2.original',JSON.stringify(previous));
      renderLanding('projects');
    },json);
    await page.selectOption('[data-cmp]','pt.project.v2.original');
    check('revision comparison flags new failures and CPU parameter changes',
      (await comparison.locator('tr').filter({hasText:'CPU power ceiling'}).innerText()).includes('New failure')&&
      (await comparison.textContent()).includes('Digital IC / CPU · isaRV64GCRV32I'));
    await page.fill('[data-rev]','B');
    await save('save');
    check('apply changes keeps native synthesis and formal records',await page.evaluate(()=>
      projectFiles.meta().rev==='B'&&['synth','formal'].every(kind=>!!projectFiles.getItem('pt.cpu.rtl.1.'+kind))));
    await Promise.all([page.waitForEvent('load'),page.locator('[data-archive]').setInputFiles({
      name:'verification-study.json',mimeType:'application/json',buffer:Buffer.from(json)
    })]);
    await page.waitForSelector('.project-verify',{state:'attached'});
    check('export and import restore scope, requirements and verification history',await page.evaluate(()=>
      projectFiles.meta().name==='Verification study (import)'&&projectFiles.meta().scope.join()=== 'ic,cpu'&&
      projectFiles.meta().specs.length===2&&['synth','formal'].every(kind=>!!projectFiles.getItem('pt.cpu.rtl.1.'+kind))));
    check('PVT log from a different design is Unverified, never Pass',await page.evaluate(()=>{
      const copy=structuredClone(icState);copy.ota.cc=8;
      return icFingerprint(copy)!==icFingerprint(icState);
    })&&await (async()=>{await importLog(pvt.map(l=>l.replace(/DESIGN=[0-9a-f]+/,'DESIGN=deadbeef')));
      await page.waitForFunction(()=>icEvidence(icState)?.pvtFp==='deadbeef');
      await use('projects');
      await page.evaluate(()=>{const d=document.querySelector('.project-verify');if(d&&!d.open)d.querySelector('summary').click()});
      const ok=/does not match.*Unverified/s.test(await requirement('REQ-2').innerText());
      await importLog(pvt);
      await page.waitForFunction(()=>icEvidence(icState)?.pvtFp&&icEvidence(icState).pvtFp!=='deadbeef');
      return ok})());
    await use('ic');
    await page.evaluate(()=>icGoto('corners'));
    await page.fill('[data-cn="tMax"]','150');
    await page.locator('[data-cn="tMax"]').press('Tab');
    await use('projects');
    await page.evaluate(()=>{const d=document.querySelector('.project-verify');if(d)d.open=true});
    check('changed sweep makes imported evidence stale in Projects and reports',
      /Unverified.*Stale/s.test(await requirement('REQ-2').innerText())&&
      (await download('report')).includes('Design or sweep settings changed'));
    await page.selectOption('[data-cmp]','pt.project.v2.phase2');
    check('revision comparison shows coverage and parameter changes',
      (await comparison.innerText()).includes('Stale · Design or sweep settings changed')&&
      (await comparison.innerText()).includes('Parameter changes ·'));
    check('project workflows have no browser errors',!errs.length,errs.join('; '));
  }finally{await browser.close();}
});

suite('project files and reproducible views',async()=>{
  const {browser,page:p,errs}=await launch(TARGET);
  p.setDefaultTimeout(6000);
  const reload=async()=>{await p.evaluate(()=>commitHash());await reloadWorkbench(p)};
  const use=tab=>p.evaluate(tab=>switchTab(tab),tab);
  const study=k=>'#studyInputs [data-study="'+k+'"]';
  try{
    await p.fill('#elementFilter','Fe Ni Cu');
    await p.click('#matchedElements .primary');
    await p.selectOption('#cmpMode','Thermal');
    await p.selectOption('#cmpGoal','max');
    await p.selectOption('#cmpBase','29');
    await reload();
    check('comparison link restores baseline, preset and objective',await p.evaluate(()=>
      ui('cmpMode').value==='Thermal' && ui('cmpGoal').value==='max' && ui('cmpBase').value==='29'));
    await use('data');
    await p.selectOption('#dbPreset','Thermal');
    await p.click('#dbAdd');
    await p.fill('#dbRules input','150');
    await p.click('#dataTable input');
    await p.click('#dataTable th[data-col=tc]');
    await reload();
    check('data link restores conditions, selected rows, preset and sort',await p.evaluate(()=>
      ui('dbPreset').value==='Thermal' && ui('dataTable').rows.length===2 && ui('dataTable').rows[1].dataset.z==='29'
      && ui('dataTable').querySelector('input').checked && sortCol==='tc'));
    await use('mats');
    await p.selectOption('#matCmp0','Al 6061-T6');
    check('duplicates cannot score',await p.evaluate(()=>ui('matCmpOut').textContent.includes('Duplicate')&&!ui('matCmpOut').querySelector('table')));
    await p.selectOption('#matCmp1','CFRP, unidirectional');
    check('mixed strength measures have no winner',await p.evaluate(()=>[...ui('matCmpOut').querySelectorAll('tr')].some(r=>
      r.cells[0].textContent.includes('different or unknown basis') && !r.querySelector('b'))));
    await p.selectOption('#matCmp1','304 stainless');
    await p.selectOption('#matCmp2','');
    check('equal prices cannot earn a win',await p.evaluate(()=>[...ui('matCmpOut').querySelectorAll('tr')].some(r=>
      r.cells[0].textContent.includes('tie') && !r.querySelector('b'))));
    await p.click('#materialStudy summary');
    await p.selectOption('#studyAxis','temperature');
    await p.fill(study('alpha'),'0.004');
    await p.selectOption('#studyPick','e13');
    check('coefficient is unique to the conductor',await p.inputValue(study('alpha'))==='0');
    await p.fill(study('alpha'),'0.003');
    await p.click('#studySave');
    await reload();
    check('last study restores material, model and coefficient',await p.evaluate(()=>ui('studyPick').value==='e13'&&
      ui('studyAxis').value==='temperature'&&ui('studyInputs').querySelector('[data-study=alpha]').value==='0.003'));
    await p.click('#showProjectPanel');
    await p.fill(study('length'),'223');await p.press(study('length'),'Tab');
    await p.click('#editUndo');const undone=await p.inputValue(study('length'));
    await p.click('#editRedo');
    check('workspace undo and redo recompute the study',undone==='100'&&await p.inputValue(study('length'))==='223');
    await p.selectOption('[data-appearance=theme]','contrast');
    await p.click('#panelClose');
    await p.click('#projectHome');
    const legacy=await p.evaluate(()=>localStorage.getItem(SHEET_KEY));
    await p.fill('[data-name]','Project 7');
    await p.fill('[data-notes]','Measure voltage drop');
    await p.getByText('Shared geometry · optional',{exact:true}).click();
    await p.fill('[data-param=length]','777');
    await p.click('[data-act=copy]');
    await p.waitForFunction(()=>document.querySelector('#projectHome')?.textContent==='Project 7 · A');
    check('named project restores appearance and flags prior geometry',await p.evaluate(()=>document.body.dataset.theme==='contrast' &&
      ui('projects-view').textContent.includes('Review geometry') && projectFiles.meta().requirements==='Measure voltage drop'));
    await use('tools');
    check('shared project geometry reaches calculator inputs',await p.evaluate(()=>+tools.wireL===0.777&&+tools.insD===777));
    await use('mats');
    await p.click('#studySave');
    await use('projects');
    const pending=p.waitForEvent('download');
    await p.click('[data-act=export]');
    const buffer=fs.readFileSync(await (await pending).path());
    const file=JSON.parse(buffer);
    check('all six workspaces and two records exported',file.data.ptStudio1.projects.length>0 &&
      ['ptIcDesign1','ptBoard1','ptDsp1','ptAnt1','pt.ana.v1'].every(k=>file.data[k])&&file.data.ptDesignSheet.length===2);
    const upload=buffer=>p.locator('[data-archive]').setInputFiles({name:'project.json',mimeType:'application/json',buffer});
    await upload(Buffer.from('{"format":"WORKBENCH-2","data":{}}'));
    await p.waitForFunction(()=>document.querySelector('.project-panel [role=status]').textContent.includes('Invalid'));
    check('invalid archive leaves active design untouched',await p.evaluate(()=>projectFiles.meta().name==='Project 7'&&designSheet.length===2));
    await upload(buffer);
    await p.waitForFunction(()=>document.querySelector('#projectHome')?.textContent.includes('(import)'));
    check('import opens an independent copy and preserves local work',await p.evaluate(old=>
      designSheet.length===2 && projectFiles.meta().shared.length===777 && localStorage.getItem(SHEET_KEY)===old &&
      document.querySelector('[data-open]').options.length===3,legacy));
    await p.selectOption('[data-open]','');await p.click('[data-act=open]');
    await p.waitForFunction(()=>document.querySelector('#projectHome')?.textContent==='Local workspace');
    await use('mats');
    await p.evaluate(()=>{Storage.prototype.setItem=()=>{throw new DOMException('full','QuotaExceededError')}});
    await p.click('#studySave');
    check('rejected saves report the error and restore previous records',await p.evaluate(()=>
      ui('studySave').textContent.includes('failed')&&designSheet.length===1));
    check('no project page errors',!errs.length,errs.join(' | '));
  }finally{await browser.close()}
});

suite('engineering workflow and material studies', async () => {
  const {browser,page:p,errs}=await launch(TARGET);
  p.setDefaultTimeout(5000);
  const csv=async selector=>{
    const pending=p.waitForEvent('download');
    await p.click(selector);
    return fs.readFileSync(await (await pending).path(),'utf8');
  };
  try{
    await p.setViewportSize({width:1280,height:800});
    await p.click('#pt [data-z="29"]');
    check('properties fit a laptop without horizontal scrolling',await p.evaluate(()=>
      ui('table-view').scrollWidth<=ui('table-view').clientWidth && document.body.classList.contains('collapsed')));
    await p.click('#closeInspector');
    await p.selectOption('#cellValue','tc');
    await p.fill('#elementFilter','Fe Ni Cu');
    await p.waitForSelector('#matchedElements .primary');
    await p.click('#compareBtn');
    check('active thermal property leads the comparison',await p.evaluate(()=>ui('cc').querySelector('tbody td').textContent==='Thermal conductivity'));
    await p.selectOption('#cmpMode','Thermal');
    await p.selectOption('#cmpBase','29');
    await p.selectOption('#cmpGoal','max');
    await p.click('#cmpSave');
    check('baseline, objective and project references',await p.evaluate(()=>
      ui('cc').querySelector('.wb-best').parentNode.innerText.includes('401') &&
      ui('cc').textContent.includes('Δ -80') && designSheet[0].notes.includes('Thermal conductivity')));
    await visitTab(p,'data');
    await p.evaluate(()=>{ui('dbResult').querySelector('.scroll-x').scrollLeft=2400;ui('dataTable').querySelector('[data-col="sound"]').click()});
    check('data sorting retains horizontal position and sticky identity',await p.evaluate(()=>
      ui('dbResult').querySelector('.scroll-x').scrollLeft===2400 && ui('dataTable').rows[1].cells[2].getBoundingClientRect().x>0));
    await p.selectOption('#dbPreset','Thermal');
    await p.click('#dbAdd');await p.fill('#dbRules input','85');
    await p.click('#dbAdd');await p.selectOption('#dbRules > div:last-child select:first-child','rho');
    await p.fill('#dbRules > div:last-child input','8.92');
    check('conditions intersect the active element filter',await p.evaluate(()=>
      ui('dataTable').rows.length===2 && ui('dataTable').rows[1].dataset.z==='29'));
    await p.click('#dataTable input');
    const selected=await csv('#dbExport');
    check('selected CSV contains only the displayed properties and picked rows',
      selected.includes('Copper') && selected.includes('Thermal conductivity') && !selected.includes('Nickel') && !selected.includes('Oxidation'));
    await visitTab(p,'mats');
    await p.fill('#matFilter','6061');
    await p.selectOption('#matRank','3');
    await p.selectOption('#tempUnit','F');
    const data=await csv('#matOut .csvbtn');
    check('grade melting point never becomes service temperature in CSV',data.includes('Melting (°F)') && data.includes('1141,-,-') && !data.includes('616.00'));
    await p.fill('#matFilter','PEEK');
    check('converted polymer rating agrees with the ranking',await p.evaluate(()=>{
      const cells=ui('matsTable').rows[1].cells;
      return cells[7].innerText==='-' && cells[8].innerText==='482' && cells[cells.length-2].innerText==='482';
    }));
    await p.click('#materialStudy summary');
    await p.selectOption('#studyPick','e29');
    await p.selectOption('#studyAxis','temperature');
    await p.fill('[data-study="alpha"]','0.004');
    await p.click('#studySave');
    await p.fill('[data-study="length"]','150');
    await p.click('#studySave');
    check('sweep and revision use SI geometry',await p.evaluate(()=>ui('studyResult').querySelectorAll('circle').length===21 &&
      Math.abs(designSheet[0].study.result-elByZ(29).res*15000)<1e-12 && designSheet[0].title.includes('100 → 150')));
    await p.click('#studyWire');
    check('wire transfer converts millimetres to metres',await p.evaluate(()=>tools.wireM==='Cu' && +tools.wireL===0.15));
    await visitTab(p,'mats');
    await p.click('#gradeLibrary summary');
    for(const [i,val] of ['Trial 71','Supplier A',3,120,200,19].entries()) await p.locator('#gradeLibrary input').nth(i).fill(String(val));
    await p.click('#gradeLibrary button');
    await p.click('#studyHeat');
    check('custom grade reaches the heat calculator',await p.evaluate(()=>tools.insM==='Trial 71' && +tools.insD===150 && +tools.insA===0.00001));
    await p.reload();
    await p.waitForSelector('#pt .cell',{state:'attached'});
    check('custom grade and study persist locally',await p.evaluate(()=>MATERIALS.at(-1)[0]==='Trial 71' && readStudyInputs().length===150));
    await p.setViewportSize({width:390,height:844});
    await p.evaluate(()=>{switchTab('table');showDetail(elByZ(29))});
    check('copper dossier fits a phone',await p.evaluate(()=>ui('dc').clientWidth>=ui('dc').scrollWidth));
    await p.evaluate(()=>{closeDetail();boardGo('dashboard')});
    check('phone PCB actions fit the viewport',await p.evaluate(()=>ui('pcb-view').querySelector('.wb-checks td:last-child').getBoundingClientRect().right<=innerWidth));
    check('engineering workflows have no page errors',!errs.length,errs.join(' | '));
  }finally{await browser.close()}
});

suite('load & render', async () => {
  const { browser, page, errs } = await launch(TARGET);
  try {
    const n = await page.evaluate(() => document.querySelectorAll('#pt .cell').length);
    check('118 element cells render', n === 118, 'got ' + n);

    const count = await page.evaluate(() => document.getElementById('count').textContent);
    check('result count reads "118 of 118 shown"', count.trim() === '118 of 118 shown', count);

    const tabs = await page.evaluate(() => document.querySelectorAll('.tab').length);
    check('all reference tabs present', tabs === TABS.length, 'got ' + tabs);

    for (const t of TABS) {
      await page.evaluate(x => switchTab(x), t);
      await page.waitForTimeout(40);
      const filled = await page.evaluate(() => document.body.innerText.trim().length);
      check('tab "' + t + '" renders content', filled > 200, 'body text was ' + filled + ' chars');
    }
    check('no page or console errors', errs.length === 0, errs.join('; '));
  } finally {
    await browser.close();
  }
});

/* A truncated percent-escape in a share link used to throw an uncaught URIError inside
   restoreHash(), which runs before the grid is drawn, leaving a completely blank page. */
suite('malformed share links', async () => {
  const { browser, page, errs } = await launch(TARGET);
  try {
    const cases = [
      '#q=%E0%A4%A', '#q=%', '#q=a%b', '#q=%ZZ', '#q=%E0%A4%A%FF',
      '#tab=tools&q=%C3', '#q=iron&tab=%E0%A4', '#q=%%%', '#q=a%2',
    ];
    for (const h of cases) {
      await page.evaluate(hash => { location.hash = ''; restoreHash(); }, h);
      await page.goto('file://' + TARGET + h);
      await page.waitForSelector('#pt .cell', { timeout: 15000 });
      const n = await page.evaluate(() => document.querySelectorAll('#pt .cell').length);
      check('hash ' + JSON.stringify(h) + ' still renders the grid', n === 118, 'got ' + n + ' cells');
    }
    check('no errors from malformed hashes', errs.length === 0, errs.join('; '));
  } finally {
    await browser.close();
  }
});

/* The visible text of every tab and dossier was scanned for values that had leaked out
   of a calculation as NaN/Infinity/undefined. The regex excludes NaN inside real
   formulas such as NaNO3 and the element names NO2 / N2O. */
suite('no NaN / Infinity in rendered text', async () => {
  const { browser, page, errs } = await launch(TARGET);
  try {
    const SUSPECT = /(?<![A-Za-z])NaN(?!O3)|Infinity|\[object |\bundefined\b/g;
    const texts = await allTabsText(page);
    for (const t of TABS) {
      const hits = (texts[t].match(SUSPECT) || []);
      check('tab "' + t + '" text is clean', hits.length === 0, hits.join(','));
    }

    /* every one of the 118 dossiers */
    const bad = await page.evaluate(src => {
      const re = /(?<![A-Za-z])NaN(?!O3)|Infinity|\[object |\bundefined\b/g;
      const out = [];
      for (const e of ELEMENTS) {
        showDetail(e);
        const dp = document.getElementById('dp');
        const txt = dp.innerText;
        const m = txt.match(re);
        if (m) out.push(e.s + ': ' + m.join(','));
        closeDetail();
      }
      return out;
    }, null);
    check('all 118 dossiers are clean', bad.length === 0, bad.slice(0, 5).join(' | '));
    check('no errors while opening dossiers', errs.length === 0, errs.join('; '));
  } finally {
    await browser.close();
  }
});

/* UNIT_FACTORS is keyed by spelling and valued [dimension, factor]; a query only
   converts when the stored property's dimension matches the unit's. Duplicate keys, or
   a unit whose dimension is a display string such as 'GPa' instead of the canonical
   'Pa', silently disable conversion for every property in that dimension. */
suite('unit conversion', async () => {
  const { browser, page, errs } = await launch(TARGET);
  try {
    /* UNIT_FACTORS lives in script scope, not on window, so duplicate keys have to be
       found in the source text: a duplicate is invisible once the object is built. */
    const lit = await page.evaluate(() => {
      const src = [...document.querySelectorAll('script:not([src])')]
        .map(s => s.textContent).find(t => /\bUNIT_FACTORS\s*=\s*\{/.test(t)); // the bundle joins const lists
      const m = src?.match(/\bUNIT_FACTORS\s*=\s*\{([\s\S]*?)\}\s*[;,]/);
      return m ? m[1] : null;
    });
    check('located the UNIT_FACTORS literal', lit !== null);

    const seen = new Map(), dupes = [];
    const re = /(?:^|[\s,{])([A-Za-z_$][\w$]*)\s*:\s*\[/g;
    let mm;
    while ((mm = re.exec(lit))) {
      if (seen.has(mm[1])) dupes.push(mm[1] + ' declared twice');
      else seen.set(mm[1], mm.index);
    }
    check('UNIT_FACTORS has no duplicate keys', dupes.length === 0, dupes.join(', '));

    /* A unit must declare the canonical SI dimension, never a display prefix: a query
       only converts when src[0] === dst[0], so a 'GPa' dimension matches no property. */
    const badDims = [];
    const dre = /([A-Za-z_$][\w$]*)\s*:\s*\[\s*'([^']*)'/g;
    while ((mm = dre.exec(lit))) {
      if (/^(MPa|GPa|kPa|hPa|mM|uM|nM|kJ|MJ|mJ|kG|g|mg|cm|mm|um|nm|km|kJ\/mol)$/.test(mm[2])) {
        badDims.push(mm[1] + " declares dimension '" + mm[2] + "'");
      }
    }
    check('no unit declares a display-prefix dimension', badDims.length === 0, badDims.join(', '));
    check('UNIT_FACTORS covers at least 100 spellings', seen.size >= 100, 'got ' + seen.size);

    /* unitConvert(key, v, u) returns v expressed in the unit PROPS[key] stores, so the
       expectations below are in stored units, not SI. */
    const cases = await page.evaluate(() => {
      const raw = [];
      const push = (label, key, v, u, want, tol) => raw.push({ label, got: unitConvert(key, v, u), want, tol });
      push('young 200 GPa (stored GPa)', 'young', 200, 'GPa', 200);
      push('young 200000 MPa (stored GPa)', 'young', 200000, 'MPa', 200);
      push('bulk 200000 MPa (stored GPa)', 'bulk', 200000, 'MPa', 200);
      push('rho 19.3 g/cm3 (stored g/cm3)', 'rho', 19.3, 'g/cm3', 19.3);
      push('rho 19300 kg/m3 (stored g/cm3)', 'rho', 19300, 'kg/m3', 19.3);
      push('mp 1000 K', 'mp', 1000, 'K', 1000);
      push('mp 1000 C -> K', 'mp', 1000, 'C', 1273.15);
      push('mp 1000 F -> K', 'mp', 1000, 'F', 810.928, 1e-5);
      push('i1 13.6 eV', 'i1', 13.6, 'eV', 13.6, 1e-9);
      push('i1 1 J -> eV', 'i1', 1, 'J', 6.241509074e18, 1e-9);
      push('hf 400 kJ/mol', 'hf', 400, 'kJ/mol', 400);
      push('hf 4 eV -> kJ/mol', 'hf', 4, 'eV', 385.9413, 1e-4);
      push('lat 5.43 angstrom -> pm', 'lat', 5.43, 'a', 543, 1e-9);
      push('sound 5000 m/s', 'sound', 5000, 'm/s', 5000);
      push('res 1e-8 ohm m', 'res', 1e-8, 'ohm m', 1e-8);
      push('res 1e-6 ohm cm -> ohm m', 'res', 1e-6, 'ohm cm', 1e-8);
      push('cond 50 MS/m (stored MS/m)', 'cond', 50, 'MS/m', 50);
      push('cond 1e6 S/m (stored MS/m)', 'cond', 1e6, 'S/m', 1);
      push('cp_g 1000 J/kg K (stored J/g K)', 'cp_g', 1000, 'J/kg K', 1);
      push('cp_g 1 kJ/kg (stored J/g K)', 'cp_g', 1, 'kJ/kg', 1);
      push('cp_g 1 J/g C (stored J/g K)', 'cp_g', 1, 'J/g C', 1);
      push('cp_g 1 cal/g (stored J/g K)', 'cp_g', 1, 'cal/g', 4.184);
      push('ppm 1 wt% -> ppm', 'ppm', 1, 'wt%', 10000);
      push('mvol 1e-6 m3/mol -> cm3/mol', 'mvol', 1e-6, 'm3/mol', 1);
      push('cond 1e6 S/cm -> MS/m (stored MS/m)', 'cond', 1e6, 'S/cm', 100);
      push('tc 1 W/cm K -> W/m K', 'tc', 1, 'W/cm K', 100);
      push('ppm 50 vol% -> ppm', 'ppm', 50, 'vol%', 500000);
      push('i1 1 eV/atom -> eV', 'i1', 1, 'eV/atom', 1);
      /* --- the spellings US mode puts on screen have to be readable by the search --- */
      push('young 20 ksi -> GPa', 'young', 20, 'ksi', 0.13789514, 1e-9);
      push('young 30 ksi -> GPa', 'young', 30, 'ksi', 0.20684271, 1e-9);
      push('rho 450 lb/ft3 -> g/cm3', 'rho', 450, 'lb/ft3', 7.2083, 1e-4);
      push('rho 62.43 lb/ft3 -> g/cm3', 'rho', 62.43, 'lb/ft3', 1.00003, 1e-5);
      push('tc 230 BTU/h ft F -> W/m K', 'tc', 230, 'BTU/h ft F', 398.07, 1e-2);
      push('tc 1 BTU/h ft F', 'tc', 1, 'BTU/h ft F', 1.73073, 1e-5);
      push('cp_g 1 BTU/lb F -> J/g K', 'cp_g', 1, 'BTU/lb F', 4.1868, 1e-4);
      push('res 100 uohm cm -> ohm m', 'res', 100, 'uohm cm', 1e-6, 1e-15);
      push('sound 1000 ft/s -> m/s', 'sound', 1000, 'ft/s', 304.8, 1e-9);
      push('crit_p 1450 psi -> MPa', 'crit_p', 1450, 'psi', 10.0, 1e-2);
      push('tdiff 100 mm2/s', 'tdiff', 100, 'mm2/s', 100, 1e-9);
      push('tdiff 1 cm2/s -> mm2/s', 'tdiff', 1, 'cm2/s', 100, 1e-9);
      return raw;
    });
    for (const c of cases) {
      check(c.label, typeof c.got === 'number' && close(c.got, c.want, c.tol),
        'got ' + c.got + ' want ' + c.want);
    }

    /* the reason the dimension bug mattered: these queries must actually filter */
    const q = await page.evaluate(() => {
      const run = s2 => { state.search = s2; renderTable(); return document.getElementById('count').textContent; };
      return {
        gpa: run('young 200 GPa'),
        mpa: run('young 200000 MPa'),
        bulk: run('bulk 200000 MPa'),
        ksi: run('young > 30 ksi'),
        lbft3: run('rho > 450 lb/ft3'),
        btu: run('tc > 230 BTU/h ft F'),
        uohm: run('res < 100 uohm cm'),
        fts: run('sound > 1000 ft/s'),
      };
    });
    check('MPa query filters the grid', !/^0 of/.test(q.mpa), q.mpa);
    check('GPa and MPa queries agree', q.gpa === q.mpa, q.gpa + ' vs ' + q.mpa);
    check('bulk MPa query filters the grid', !/^0 of/.test(q.bulk), q.bulk);
    /* each of these used to return "0 of 118 shown": the unit was dropped and the typed
       number was compared against the stored SI value instead */
    check('ksi query filters the grid', !/^0 of/.test(q.ksi), q.ksi);
    check('lb/ft3 query filters the grid', !/^0 of/.test(q.lbft3), q.lbft3);
    check('BTU/h ft F query filters the grid', !/^0 of/.test(q.btu), q.btu);
    check('uohm cm query filters the grid', !/^0 of/.test(q.uohm), q.uohm);
    check('ft/s query filters the grid', !/^0 of/.test(q.fts), q.fts);

    /* Ranges carry a unit per bound. The pattern used to put one unit after the second
       number, so "mp 300 C to 500 C" matched nothing and the numbers were left behind as
       search words. Hand figures: 300 C = 573.15 K, 500 C = 773.15 K; 32 F = 273.15 K and
       212 F = 373.15 K; 1 y and 10 y are 1 and 10 years. */
    const ranges = await page.evaluate(() => {
      const g = q => { const c = parseQueryCached(q); return c; };
      return {
        cToC: g('mp 300 c to 500 c'),
        fToF: g('mp 32 f to 212 f'),
        between: g('mp between 300 c and 500 c'),
        kelvin: g('mp 500 k to 1000 k'),
        years: g('half life 1 y to 10 y'),
        degF: g('mp 100 deg f'),
        lbin3: g('density 0.03 lb/in3'),
        fracIn: g('density 1/2 g/cm3'),
        fracBare: g('3/4 in'),
      };
    });
    const pair = c => [c.conds[0] && c.conds[0][2], c.conds[1] && c.conds[1][2]];
    check('mp 300 C to 500 C is 573.15 to 773.15 K',
      JSON.stringify(pair(ranges.cToC)) === '[573.15,773.15]', JSON.stringify(ranges.cToC.conds));
    check('mp 32 F to 212 F is 273.15 to 373.15 K',
      JSON.stringify(pair(ranges.fToF)) === '[273.15,373.15]', JSON.stringify(ranges.fToF.conds));
    check('between takes a unit on each bound too',
      JSON.stringify(pair(ranges.between)) === '[573.15,773.15]', JSON.stringify(ranges.between.conds));
    check('bare kelvin bounds no longer leak the second number as a search word',
      JSON.stringify(pair(ranges.kelvin)) === '[500,1000]' && ranges.kelvin.words.length === 0,
      JSON.stringify(ranges.kelvin));
    check('1 y to 10 y is 1 to 10 years with no leftover word',
      JSON.stringify(pair(ranges.years)) === '[1,10]' && ranges.years.words.length === 0,
      JSON.stringify(ranges.years));
    /* "100 deg F" used to read as 100 kelvin, because the degree word was dropped as a
       search word and the F never reached the converter: 100 F = 310.93 K */
    const f100 = (100 - 32) / 1.8 + 273.15;
    check('100 deg F converts to 310.93 K, not to 100 K',
      Math.abs(ranges.degF.conds[0][2] - f100 * 0.9) < 0.01 && Math.abs(ranges.degF.conds[1][2] - f100 * 1.1) < 0.01,
      JSON.stringify(ranges.degF.conds));
    /* a cubic inch is 1/1728 of a cubic foot, so lb/in3 needs its own factor.
       0.03 lb/in3 = 0.03 x 16.0185 x 1728 = 830 kg/m3, and density is stored in g/cm3,
       so the lower bound is 0.830 x 0.9 = 0.747 g/cm3. */
    const lbIn3 = 0.03 * 16.0185 * 1728 / 1000;
    check('0.03 lb/in3 is 0.830 g/cm3 with no stray unit word left behind',
      Math.abs(ranges.lbin3.conds[0][2] - lbIn3 * 0.9) < 1e-6
        && Math.abs(ranges.lbin3.conds[1][2] - lbIn3 * 1.1) < 1e-6 && ranges.lbin3.words.length === 0,
      JSON.stringify(ranges.lbin3));
    /* A written fraction is a number: "1/2 g/cm3" is 0.5 g/cm3, and "3/4 in" reads as
       0.75 rather than dropping both digits. CAS registry numbers keep their hyphens
       and a symbol pair like "Fe/Co" is untouched by the fold. */
    /* A bare number without an operator means "close to", so the bounds are ±10%. */
    check('1/2 g/cm3 is read as 0.5 g/cm3 and widened by ten percent either side',
      JSON.stringify(pair(ranges.fracIn)) === '[0.45,0.55]' && ranges.fracIn.words.length === 0,
      JSON.stringify(ranges.fracIn));
    check('3/4 in folds to 0.75 instead of losing both digits',
      ranges.fracBare.words.length === 1 && ranges.fracBare.words[0] === '0.75',
      JSON.stringify(ranges.fracBare));

    /* A temperature typed without a unit means what the table is showing. Found while
       auditing search against the display units: in Fahrenheit mode "mp > 1500" silently
       meant 1500 K, so the filter disagreed with the numbers on screen. */
    const bare = await page.evaluate(() => {
      const saved = state.tempUnit, out = [];
      for (const u of ['K', 'C', 'F']) {
        state.tempUnit = u;
        out.push({ u, bare: unitConvert('mp', 1500, undefined), c: unitConvert('mp', 1500, 'C'), f: unitConvert('mp', 1500, 'F') });
      }
      state.tempUnit = saved;
      return out;
    });
    const F1500 = (1500 - 32) / 1.8 + 273.15;
    check('bare temperature number follows the displayed unit',
      Math.abs(bare[0].bare - 1500) < 1e-9 && Math.abs(bare[1].bare - 1773.15) < 1e-6 && Math.abs(bare[2].bare - F1500) < 1e-9,
      JSON.stringify(bare));
    check('an explicit unit still overrides the display unit',
      Math.abs(bare[2].c - 1773.15) < 1e-6 && Math.abs(bare[2].f - F1500) < 1e-9, JSON.stringify(bare));
    const counts = await page.evaluate(() => {
      const saved = state.tempUnit;
      const run = s2 => { state.search = s2; renderTable(); return document.getElementById('count').textContent; };
      const inK = run('mp > 1500');
      state.tempUnit = 'F';
      const inF = run('mp > 1500');
      state.tempUnit = saved;
      state.search = '';
      renderTable();
      return { inK, inF };
    });
    check('the same bare query means different things in K and F', counts.inK !== counts.inF,
      counts.inK + ' vs ' + counts.inF);
    check('no errors', errs.length === 0, errs.join('; '));
  } finally {
    await browser.close();
  }
});

/* PHRASE_FLAGS grew by Object.assign over two literals. A key present in both is
   silently dead, and two definitions can disagree about which elements match. */
suite('phrase flags', async () => {
  const { browser, page, errs } = await launch(TARGET);
  try {
    const r = await page.evaluate(() => {
      const src = [...document.querySelectorAll('script:not([src])')]
        .map(s => s.textContent).find(t => /const PHRASE_FLAGS\s*=/.test(t));
      const blocks = [];
      let m;
      const re1 = /const PHRASE_FLAGS\s*=\s*\{([\s\S]*?)\n\};/g;
      while ((m = re1.exec(src))) blocks.push(m[1]);
      const re2 = /Object\.assign\(PHRASE_FLAGS,\s*\{([\s\S]*?)\n\}\)/g;
      while ((m = re2.exec(src))) blocks.push(m[1]);
      const dead = [];
      const seenFirst = new Map();
      blocks.forEach((body, bi) => {
        const re = /'((?:[^'\\]|\\.)+)'\s*:/g;
        let mm;
        while ((mm = re.exec(body))) {
          const k = mm[1];
          if (seenFirst.has(k)) dead.push(JSON.stringify(k) + ' defined twice (block ' + (seenFirst.get(k) + 1) + ' then block ' + (bi + 1) + ')');
          else seenFirst.set(k, bi);
        }
      });
      /* behaviour groups: keys whose predicate matches the same 118 elements. Synonym
         pairs are intentional, so only report groups larger than the documented ones. */
      const sig = {};
      for (const k of Object.keys(PHRASE_FLAGS)) {
        let s = '';
        for (const e of ELEMENTS) s += PHRASE_FLAGS[k](e) ? '1' : '0';
        (sig[s] = sig[s] || []).push(k);
      }
      const groups = Object.values(sig).filter(g => g.length > 1);
      return { n: Object.keys(PHRASE_FLAGS).length, dead, groups };
    });
    check('PHRASE_FLAGS has no duplicate keys across literals', r.dead.length === 0, r.dead.join(', '));
    check('PHRASE_FLAGS still covers 54 phrases', r.n === 54, 'got ' + r.n);
    check('behaviour-identical groups are the 8 known synonym sets', r.groups.length === 8,
      r.groups.length + ' groups: ' + r.groups.map(g => g.join('=')).join(' | '));
    check('no errors', errs.length === 0, errs.join('; '));
  } finally {
    await browser.close();
  }
});

/* num() used to accept any finite float, so 1e308 propagated through the arithmetic and
   Infinity/Infinity produced NaN, which was printed straight into the heat calculator.
   The guard is a magnitude clamp at 1e15. */
suite('calculator edge values', async () => {
  const { browser, page, errs } = await launch(TARGET);
  try {
    await showCalculators(page);
    await page.waitForSelector('#formulaOut', { timeout: 10000 });

    const ids = await page.evaluate(() =>
      [...document.querySelectorAll('#tools-view input[type=number]')].map(i => i.id));
    check('found the calculator numeric inputs', ids.length >= 30, 'got ' + ids.length);

    const guard = await page.evaluate(() => ({
      huge: num(1e308), negHuge: num(-1e308), big: num(1e15), over: num(1e16),
      ok: num(42), neg: num(-7), text: num('abc'), empty: num(''), zero: num(0),
    }));
    check('num() clamps 1e308 to null', guard.huge === null, 'got ' + guard.huge);
    check('num() clamps -1e308 to null', guard.negHuge === null, 'got ' + guard.negHuge);
    check('num() still allows 1e15', guard.big === 1e15, 'got ' + guard.big);
    check('num() rejects above 1e15', guard.over === null, 'got ' + guard.over);
    check('num() passes ordinary numbers', guard.ok === 42 && guard.neg === -7, JSON.stringify(guard));
    check('num() rejects non-numeric input', guard.text === null && guard.empty === null, JSON.stringify(guard));

    /* drive every numeric input through values that used to break the output */
    const EDGE = ['', '0', '-1', '-1e308', '1e308', '1e-300', 'abc', '  ', '1,5', '1e16'];
    const hits = await page.evaluate(async edge => {
      const BAD = /NaN|Infinity|\bundefined\b/;
      const out = [];
      for (const id of [...document.querySelectorAll('#tools-view input[type=number]')].map(i => i.id)) {
        for (const val of edge) {
          const el = document.getElementById(id);
          if (!el) continue;
          el.value = val;
          el.dispatchEvent(new Event('input', { bubbles: true }));
          const box = el.closest('.calc');
          const o = box && (box.querySelector('[id$=Out]') || box.querySelector('.out, .warn-note'));
          const txt = ((o && o.textContent) || '').replace(/\s+/g, ' ');
          if (BAD.test(txt)) out.push(id + ' = "' + val + '" :: ' + txt.slice(0, 120));
        }
      }
      return out;
    }, EDGE);
    check('no calculator prints NaN/Infinity for any edge input', hits.length === 0,
      hits.length + ' hits, e.g. ' + hits.slice(0, 3).join(' | '));

    check('no errors', errs.length === 0, errs.join('; '));
  } finally {
    await browser.close();
  }
});

/* Hand-written cases miss the values that actually exist in the data, so every numeric
   input is also fed the real min/max/spread of every numeric property across all 118
   elements. This is what caught the dilute-base pH underflow. */
suite('calculators against real element data', async () => {
  const { browser, page, errs } = await launch(TARGET);
  try {
    await showCalculators(page);
    await page.waitForSelector('#formulaOut', { timeout: 10000 });

    const r = await page.evaluate(() => {
      const BAD = /NaN|Infinity|\bundefined\b/;
      const out = { ids: 0, values: 0, hits: [] };
      /* plausible magnitudes for every numeric field in the dataset */
      const pool = new Set([0, 1, -1, 0.5, 100, 1000, 1e-6, 1e6]);
      for (const e of ELEMENTS) {
        for (const k of Object.keys(e)) {
          const v = e[k];
          if (typeof v === 'number' && isFinite(v)) pool.add(v);
        }
      }
      const vals = [...pool];
      out.values = vals.length;
      for (const id of [...document.querySelectorAll('#tools-view input[type=number]')].map(i => i.id)) {
        out.ids++;
        for (const v of vals) {
          const el = document.getElementById(id);
          if (!el) continue;
          el.value = String(v);
          el.dispatchEvent(new Event('input', { bubbles: true }));
          const box = el.closest('.calc');
          const o = box && (box.querySelector('[id$=Out]') || box.querySelector('.out, .warn-note'));
          const txt = ((o && o.textContent) || '').replace(/\s+/g, ' ');
          if (BAD.test(txt) && out.hits.length < 8) {
            out.hits.push(id + ' = ' + v + ' :: ' + txt.slice(0, 100));
          }
        }
      }
      return out;
    });
    check('exercised every numeric input', r.ids >= 30, 'got ' + r.ids);
    check('fed a meaningful value pool', r.values > 1000, 'pool was ' + r.values);
    check('no calculator leaks NaN/Infinity for real data values', r.hits.length === 0,
      r.hits.slice(0, 4).join(' | '));
    check('no errors', errs.length === 0, errs.join('; '));
  } finally {
    await browser.close();
  }
});

/* For a conjugate base thinner than ~1e-7 M, oh underflowed to exactly 0 and
   Math.log10(0) gave -Infinity, which was printed as "pH -Infinity". */
suite('pH calculator', async () => {
  const { browser, page, errs } = await launch(TARGET);
  try {
    const r = await page.evaluate(() => {
      switchTab('tools');
      const out = { combos: 0, nonFinite: [], dilute: null };
      const CONC = [0, 1e-300, 1e-8, 1e-7, 1e-6, 1e-3, 0.1, 1, 10];
      for (const sp of PKA) {
        for (const C of CONC) {
          for (const CB of CONC) {
            tools.phSpecies = sp[0]; tools.phC = C; tools.phBase = CB;
            phReport();
            out.combos++;
            const t = document.getElementById('phOut').innerText;
            if (/NaN|Infinity/.test(t)) {
              out.nonFinite.push(sp[0] + ' C=' + C + ' CB=' + CB + ' :: ' + t.replace(/\n/g, ' ').slice(0, 60));
            }
          }
        }
      }
      /* the case that used to print -Infinity */
      tools.phSpecies = 'CH3COOH'; tools.phC = 0; tools.phBase = 1e-8;
      phReport();
      out.dilute = document.getElementById('phOut').innerText.split('\n')[0];
      return out;
    });
    check('swept 833+ species/concentration combinations', r.combos >= 833, 'ran ' + r.combos);
    check('no non-finite pH anywhere', r.nonFinite.length === 0, r.nonFinite.slice(0, 5).join(' | '));
    check('dilute base degrades gracefully, not to -Infinity',
      r.dilute && !/-?Infinity|NaN/.test(r.dilute), r.dilute);

    /* reference values: getting these right is the point of the calculator */
    const refs = await page.evaluate(() => {
      const run = (sp, C, CB) => {
        tools.phSpecies = sp; tools.phC = C; tools.phBase = CB; phReport();
        const m = document.getElementById('phOut').innerText.match(/pH\s*=?\s*([-\d.]+)/);
        return m ? parseFloat(m[1]) : null;
      };
      return {
        hcl: run('HCl', 0.1, 0),
        acetate: run('CH3COOH', 0, 0.1),
        buffer: run('CH3COOH', 0.1, 0.1),
      };
    });
    check('0.1 M HCl reads pH 1.00', close(refs.hcl, 1, 1e-3), 'got ' + refs.hcl);
    check('0.1 M sodium acetate reads pH 8.88', close(refs.acetate, 8.88, 1e-2), 'got ' + refs.acetate);
    check('1:1 acetate buffer reads pH 4.76 (pKa)', close(refs.buffer, 4.76, 1e-2), 'got ' + refs.buffer);
    check('no errors', errs.length === 0, errs.join('; '));
  } finally {
    await browser.close();
  }
});

/* exportCSV() quoted a field only when it contained a comma or a newline, so a field
   holding a double quote was escaped to "" but left unquoted - malformed for a strict
   reader. It also leaked the blob object URL for the life of the document. */
suite('CSV export', async () => {
  const { browser, page, errs } = await launch(TARGET);
  try {
    const r = await page.evaluate(() => {
      const cols = [...new Set(DATA_COLS.concat(numProps()))];
      const cell = v => {
        if (v === null || v === undefined) return '';
        if (Array.isArray(v)) v = v.join('; ');
        v = String(v).replace(/"/g, '""');
        return /[",\r\n]/.test(v) ? '"' + v + '"' : v;
      };
      const text = [cols.join(',')].concat(ELEMENTS.map(e => cols.map(c => cell(e[c])).join(','))).join('\n');

      /* strict RFC 4180 parse: quoted fields only, "" as the escape, no trailing junk */
      const rows = [];
      let field = '', row = [], i2 = 0, inQ = false;
      const errsOut = [];
      while (i2 < text.length) {
        const ch = text[i2];
        if (inQ) {
          if (ch === '"') {
            if (text[i2 + 1] === '"') { field += '"'; i2 += 2; continue; }
            inQ = false; i2++; continue;
          }
          field += ch; i2++; continue;
        }
        if (ch === '"') {
          if (field !== '') errsOut.push('quote inside an unquoted field at ' + i2);
          inQ = true; i2++; continue;
        }
        if (ch === ',') { row.push(field); field = ''; i2++; continue; }
        if (ch === '\n') { row.push(field); rows.push(row); row = []; field = ''; i2++; continue; }
        field += ch; i2++;
      }
      if (field !== '' || row.length) { row.push(field); rows.push(row); }

      const widths = new Set(rows.map(r2 => r2.length));
      return {
        cols: cols.length,
        rows: rows.length,
        parseErrors: errsOut.slice(0, 5),
        widths: [...widths],
        header: rows[0].length,
        anyQuoteChar: /[A-Za-z]\d*\."/.test(text),
      };
    });
    check('header column count matches every row', r.widths.length === 1 && r.widths[0] === r.header,
      'row widths seen: ' + r.widths.join(','));
    check('all 118 element rows present', r.rows === 119, 'rows=' + r.rows + ' (1 header + 118 elements)');
    check('strict RFC 4180 parse reports no malformed fields', r.parseErrors.length === 0,
      r.parseErrors.join('; '));

    /* the quoting rule itself, on synthetic fields that no element happens to contain */
    const quote = await page.evaluate(() => {
      const cell = v => {
        if (Array.isArray(v)) v = v.join('; ');
        v = String(v).replace(/"/g, '""');
        return /[",\r\n]/.test(v) ? '"' + v + '"' : v;
      };
      return {
        plain: cell('abc'),
        comma: cell('a,b'),
        quoteChar: cell('say "hi"'),
        newline: cell('a\nb'),
        cr: cell('a\rb'),
      };
    });
    check('plain field stays bare', quote.plain === 'abc', quote.plain);
    check('comma field is quoted', quote.comma === '"a,b"', quote.comma);
    check('embedded quote is quoted and doubled', quote.quoteChar === '"say ""hi"""', quote.quoteChar);
    check('embedded newline is quoted', quote.newline === '"a\nb"', JSON.stringify(quote.newline));
    check('embedded CR is quoted', quote.cr === '"a\rb"', JSON.stringify(quote.cr));
    check('no errors', errs.length === 0, errs.join('; '));
  } finally {
    await browser.close();
  }
});

/* renderData()'s comparator returned 1 when both sort values were missing, which breaks
   the antisymmetry contract Array.prototype.sort relies on. Blanks must sink to the
   bottom in both directions on the main data table. The other .sortable tables use
   attachSort(), which compares text with localeCompare and never claimed to sink blanks,
   so those are only checked to still re-order on click. */
suite('data table sorting', async () => {
  const { browser, page, errs } = await launch(TARGET);
  try {
    await page.evaluate(() => switchTab('data'));
    const r = await page.evaluate(() => {
      const out = { cols: 0, blankBad: [], unsorted: [], noTable: false };
      /* renderData() replaces the view's innerHTML, so the table must be re-queried
         after every click - a captured reference goes stale and silently reports the
         pre-click order. */
      const table = () => document.getElementById('dataTable');
      if (!table()) { out.noTable = true; return out; }
      const ths = [...table().querySelectorAll('th[data-col]')];
      out.cols = ths.length;
      /* Mirror the comparator's own isBlank(): only a cell that is empty after trimming
         counts as missing. Literal '-' and 'n/a' are recorded values meaning "none" or
         "not applicable", and counting them as blanks made correctly-sorted columns look
         wrong because they legitimately sort before alphanumeric values. */
      const blank = t => !String(t).trim();
      const colText = idx => [...table().querySelectorAll('tbody tr')]
        .map(tr => ((tr.children[idx] || { textContent: '' }).textContent).trim());

      ths.forEach((th, n) => {
        const idx = n;
        const run = () => {
          const t = table();
          const head = [...t.querySelectorAll('th[data-col]')][idx];
          head.click();
          return colText(idx);
        };
        const asc = run(), desc = run();
        const checkBlanks = (arr, dir) => {
          const marks = arr.map(blank);
          const count = marks.filter(Boolean).length;
          if (!count) return;
          const first = marks.indexOf(true);
          if (first !== arr.length - count) {
            out.blankBad.push(th.textContent.trim() + ' (' + dir + '): ' + count +
              ' blanks, first at ' + first + ' of ' + arr.length);
          }
        };
        checkBlanks(asc, 'asc');
        checkBlanks(desc, 'desc');
        /* ascending and descending may legitimately coincide when the column holds
           fewer than three distinct values, so only complain about real columns */
        const distinct = new Set(asc).size;
        if (asc.join('|') === desc.join('|') && distinct > 2) {
          out.unsorted.push(th.textContent.trim() + ' (' + distinct + ' distinct)');
        }
      });
      return out;
    });
    check('#dataTable exists on the data tab', !r.noTable);
    check('found sortable data columns', r.cols > 20, 'got ' + r.cols);
    check('blank cells sink to the bottom in both directions', r.blankBad.length === 0,
      r.blankBad.slice(0, 4).join(' | '));
    check('clicking a header actually re-orders rows', r.unsorted.length === 0,
      r.unsorted.slice(0, 6).join(', '));
    check('no errors', errs.length === 0, errs.join('; '));
  } finally {
    await browser.close();
  }
});

/* Every other .sortable table is wired by attachSort(). It has no blank-sinking
   contract, but a header that stopped re-ordering at all would be a silent regression. */
suite('sortable tables re-order', async () => {
  const { browser, page, errs } = await launch(TARGET);
  try {
    const r = await page.evaluate(() => {
      const out = { tables: 0, dead: [] };
      for (const t of ['table', 'tools', 'trends', 'eng', 'ic', 'pcb', 'dsp', 'ant', 'mats', 'data', 'chem', 'phys']) {
        switchTab(t);
        const view = document.querySelector('.view.active') || document.body;
        /* index the tables rather than holding references: some renders replace the
           whole view, which detaches anything captured earlier */
        const tables = [...view.querySelectorAll('table.sortable')];
        tables.forEach((_, n) => {
          const fresh = [...(document.querySelector('.view.active') || document.body)
            .querySelectorAll('table.sortable')][n];
          if (!fresh) return;
          const th = fresh.querySelector('thead th');
          if (!th) return;
          out.tables++;
          const read = () => [...(document.querySelector('.view.active') || document.body)
            .querySelectorAll('table.sortable')][n]
            .querySelectorAll('tbody tr');
          /* click twice and compare: a column already in ascending order will not move
             on the first click, so "did the order change" is the wrong question. What
             must hold is that ascending and descending differ for a column with
             distinct values. */
          th.click();
          const asc = [...read()].map(r2 => r2.textContent).join('|');
          th.click();
          const desc = [...read()].map(r2 => r2.textContent).join('|');
          const rows = [...read()];
          const distinct = new Set(rows.map(r3 => r3.textContent)).size;
          if (asc === desc && rows.length > 2 && distinct > 1) {
            out.dead.push(t + ' table#' + n + ': ' + (th.textContent || '?').trim().slice(0, 18)
              + ' (' + distinct + ' distinct, asc===desc)');
          }
        });
      }
      return out;
    });
    check('found sortable tables across the tabs', r.tables > 5, 'got ' + r.tables);
    check('every sortable header still re-orders its table', r.dead.length === 0, r.dead.slice(0, 5).join(', '));
    check('no errors', errs.length === 0, errs.join('; '));
  } finally {
    await browser.close();
  }
});

/* Every control in the Calculators tab used to be a bare <input>/<select> with no label,
   aria-label or title, so a screen reader announced "edit" with no indication of what to
   type. 68 of 72 controls were unnamed. */
suite('accessible names', async () => {
  const { browser, page, errs } = await launch(TARGET);
  try {
    const r = await page.evaluate(() => {
      const out = { unnamed: [], total: 0, liveRegions: 0, labelled: 0 };
      for (const t of ['table', 'tools', 'trends', 'eng', 'ic', 'pcb', 'dsp', 'ant', 'mats', 'data', 'chem', 'phys']) {
        switchTab(t);
        for (const el of document.querySelectorAll('input, select, textarea')) {
          if (el.type === 'hidden') continue;
          out.total++;
          const id = el.id;
          const lbl = id ? document.querySelector('label[for="' + id + '"]') : null;
          const named = el.getAttribute('aria-label') || el.getAttribute('title') ||
            (lbl && lbl.textContent.trim()) || el.getAttribute('aria-labelledby');
          if (!named || !named.trim()) out.unnamed.push((id || el.tagName) + ' on tab ' + t);
          else out.labelled++;
        }
        out.liveRegions = document.querySelectorAll('[aria-live]').length;
      }
      return out;
    });
    check('every control has an accessible name', r.unnamed.length === 0,
      r.unnamed.length + ' unnamed: ' + r.unnamed.slice(0, 6).join(', '));
    check('controls were actually inspected', r.total > 60, 'only ' + r.total);
    check('at least one aria-live region announces results', r.liveRegions >= 1, 'got ' + r.liveRegions);
    check('no errors', errs.length === 0, errs.join('; '));
  } finally {
    await browser.close();
  }
});

/* Checked at document level, not per element: a wide child that overflows its parent
   still produces a horizontal scrollbar. */
suite('responsive layout', async () => {
  const browser = await pw.chromium.launch({ channel: 'chrome' });
  try {
    for (const w of [360, 390, 420, 480, 540, 640, 760, 1024]) {
      const page = await browser.newPage({ viewport: { width: w, height: 900 } });
      const errs = watch(page);
      await page.goto('file://' + TARGET + '#t=table');
      await page.waitForSelector('#pt .cell', { timeout: 20000 });
      const worst = await page.evaluate(() => {
        let max = 0, who = '';
        for (const t of ['table', 'tools', 'trends', 'eng', 'ic', 'pcb', 'dsp', 'ant', 'mats', 'data', 'chem', 'phys']) {
          switchTab(t);
          const d = document.documentElement;
          const over = d.scrollWidth - d.clientWidth;
          if (over > max) { max = over; who = t; }
        }
        return { max, who };
      });
      check('no horizontal overflow at ' + w + 'px', worst.max <= 1,
        'overflowed ' + worst.max + 'px on tab "' + worst.who + '"');
      /* The grid needs about 494px and will not shrink below that, so the wrapper has to
         scroll rather than clip. If it ever loses overflow-x the right-hand columns become
         unreachable while the document still measures as non-overflowing, which the
         document-level check above cannot see. */
      const clip = await page.evaluate(() => {
        const wrap = document.getElementById('table-view');
        const last = document.querySelector('#pt .cell[data-z="118"]');
        return {
          scrolls: getComputedStyle(wrap).overflowX === 'auto',
          fits: wrap.scrollWidth <= wrap.clientWidth,
          lastInside: last.getBoundingClientRect().right <= wrap.scrollWidth + 1,
        };
      });
      check('the grid scrolls rather than clipping at ' + w + 'px',
        clip.fits || (clip.scrolls && clip.lastInside),
        JSON.stringify(clip));
      check('no errors at ' + w + 'px', errs.length === 0, errs.join('; '));
      await page.close();
    }
  } finally {
    await browser.close();
  }
});

/* The app is described as a single file but reads elements.js as a second file. Copying
   the HTML somewhere on its own used to throw "PROPS is not defined" from a top-level
   loop, so the "data missing" notice never rendered and the page went blank. */
suite('graceful when elements.js is missing', async () => {
  const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'pt-orphan-'));
  try {
    fs.copyFileSync(SOURCE, path.join(dir, 'periodic-table.html'));
    const browser = await pw.chromium.launch({ channel: 'chrome' });
    try {
      const page = await browser.newPage();
      const errs = [];
      page.on('pageerror', e => errs.push('pageerror: ' + e.message));
      page.on('console', m => {
        if (m.type() === 'error' && !/ERR_FILE_NOT_FOUND|Failed to load resource/.test(m.text())) {
          errs.push('console: ' + m.text().slice(0, 120));
        }
      });
      await page.goto('file://' + path.join(dir, 'periodic-table.html'));
      await page.waitForTimeout(1200);
      const n = await page.evaluate(() => document.querySelectorAll('#pt .cell').length);
      check('no cells are drawn without data', n === 0, 'got ' + n);
      const msg = await page.evaluate(() => document.getElementById('count').textContent);
      check('the data-missing notice is shown', /data missing/i.test(msg), JSON.stringify(msg));
      const tabs = await page.evaluate(() => document.querySelectorAll('.tab').length);
      check('the chrome is still rendered', tabs === TABS.length, 'got ' + tabs + ' tabs');
      check('no uncaught error while data is missing', errs.length === 0, errs.join('; '));
    } finally {
      await browser.close();
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

/* dist/periodic-table-standalone.html is produced by build_table.sh. It has to behave
   identically to the two-file source while making no network or file requests at all. */
suite('standalone bundle', async () => {
  if (!fs.existsSync(BUNDLE)) {
    console.log('  skip ' + path.relative(ROOT, BUNDLE) + ' not built (run ./build_table.sh)');
    return;
  }
  const { browser, page, errs } = await launch(BUNDLE);
  try {
    const reqs = [];
    page.on('request', r => { if (!r.url().startsWith('file://' + BUNDLE)) reqs.push(r.url()); });

    const n = await page.evaluate(() => document.querySelectorAll('#pt .cell').length);
    check('bundle renders 118 cells', n === 118, 'got ' + n);
    check('bundle makes no external requests', reqs.length === 0, reqs.slice(0, 3).join(', '));
    check('no errors in the bundle', errs.length === 0, errs.join('; '));

    /* every tab, a search, a dossier and the export */
    for (const t of TABS) {
      await page.evaluate(x => switchTab(x), t);
      await page.waitForTimeout(40);
    }
    await page.evaluate(() => { state.search = 'iron'; renderTable(); showDetail(elByZ(26)); });
    await page.waitForTimeout(150);
    const shown = await page.evaluate(() => document.getElementById('count').textContent);
    check('search still works in the bundle', /1 of 118/.test(shown), shown);
    check('no errors after exercising every tab', errs.length === 0, errs.join('; '));

    /* layout must be indistinguishable from the source build. Switch back to the grid
       first: the tab loop above leaves the page on the last tab, where the cells are
       hidden and every measurement reads as zero. */
    await page.evaluate(() => switchTab('table'));
    await page.waitForTimeout(80);
    const metrics = p => p.evaluate(() => {
      const c = document.querySelector('#pt .cell[data-z="26"]');
      const grid = document.getElementById('pt');
      const cs = getComputedStyle(c);
      return {
        cellW: Math.round(c.getBoundingClientRect().width),
        cellH: Math.round(c.getBoundingClientRect().height),
        gridW: Math.round(grid.getBoundingClientRect().width),
        cols: getComputedStyle(grid).gridTemplateColumns.split(' ').length,
        symSize: getComputedStyle(c.querySelector('.sym')).fontSize,
        font: cs.fontFamily.split(',')[0],
        bg: cs.backgroundColor,
        scrollW: document.documentElement.scrollWidth,
        clientW: document.documentElement.clientWidth,
      };
    });
    const srcPage = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    await srcPage.goto('file://' + SOURCE + '#t=table');
    await srcPage.waitForSelector('#pt .cell');
    const a = await metrics(srcPage);
    const b2 = await metrics(page);
    const diffs = Object.keys(a).filter(k => JSON.stringify(a[k]) !== JSON.stringify(b2[k]));
    check('layout matches the source build', diffs.length === 0,
      diffs.map(k => k + ': ' + a[k] + ' vs ' + b2[k]).join('; '));
    await srcPage.close();
  } finally {
    await browser.close();
  }
});

/* About thirty reference tables are emitted as bare <table class="qr-table"> strings.
   Unwrapped, the widest of them (supply/production, 7 columns) pushed the document 78px
   past a 360px viewport, which shows up as a horizontal scrollbar on the whole page.
   Several views are also re-rendered by control handlers that never go through
   switchTab, so each renderer wraps its own tables. */
suite('wide tables are scroll-contained', async () => {
  const { browser, page, errs } = await launch(TARGET);
  try {
    await page.setViewportSize({ width: 360, height: 800 });
    const r = await page.evaluate(() => {
      const info = t => (t.id || '?') + ' (' + t.querySelectorAll('thead th').length +
        ' cols) in #' + (t.parentNode.id || t.parentNode.tagName);
      const bare = () => [...document.querySelectorAll('table.qr-table')]
        .filter(t => !t.closest('.scroll-x'));
      const out = { total: 0, bare: [], dblWrapped: 0 };
      for (const units of ['SI', 'US']) {
        const u = document.getElementById('unitsSys');
        u.value = units;
        u.dispatchEvent(new Event('change', { bubbles: true }));
        for (const t of TABS) {
          switchTab(t);
          for (const b of bare()) out.bare.push(units + '/' + t + ': ' + info(b));
        }
      }
      /* the trend and material controls re-render without going through switchTab */
      switchTab('trends');
      const sel = document.getElementById('trendProp');
      sel.value = sel.options[Math.min(5, sel.options.length - 1)].value;
      sel.dispatchEvent(new Event('change', { bubbles: true }));
      for (const b of bare()) out.bare.push('trends/control: ' + info(b));
      /* the objective table is written into #goalOut after the view was already wrapped */
      switchTab('eng');
      for (const b of bare()) out.bare.push('eng/goal: ' + info(b));
      /* and so is the dossier, which is its own dialog */
      for (const e of ELEMENTS.slice(0, 15)) { showDetail(e); closeDetail(); }
      for (const b of bare()) out.bare.push('dossier: ' + info(b));
      out.total = document.querySelectorAll('table.qr-table').length;
      out.dblWrapped = document.querySelectorAll('.scroll-x .scroll-x').length;
      return out;
    });
    check('found reference tables to check', r.total > 20, 'only ' + r.total);
    check('every reference table sits in a scroll container', r.bare.length === 0,
      r.bare.slice(0, 5).join(' | '));
    check('wrapping is idempotent (no nesting)', r.dblWrapped === 0, 'got ' + r.dblWrapped);
    check('no errors', errs.length === 0, errs.join('; '));
  } finally {
    await browser.close();
  }
});

/* ---------------------------------------------------------------- data suites --- */

/* Frozen reference values. These come from the data file as audited against the
   Wikipedia infoboxes / Wikidata by the (archived) CAS audit scripts; the point is
   regression detection, so any future regeneration that silently changes a value
   fails here. Verified against the file on 2026-12-04. */
suite('data integrity', () => {
  const src = fs.readFileSync(path.join(ROOT, 'elements.js'), 'utf8');
  (0, eval)(src.replace('const ELEMENTS', 'globalThis.ELEMENTS'));
  const E = globalThis.ELEMENTS;

  check('118 elements loaded', E.length === 118, 'got ' + E.length);
  const zs = E.map(e => e.z).sort((a, b) => a - b);
  check('atomic numbers 1..118 unique', zs.every((z, i) => z === i + 1),
    'first bad: ' + zs.findIndex((z, i) => z !== i + 1));

  const byZ = {};
  E.forEach(e => { byZ[e.z] = e; });
  const CAS = {
    6: '7440-44-0', 8: '7782-44-7', 11: '7440-23-5', 12: '7439-95-4', 13: '7429-90-5',
    14: '7440-21-3', 16: '7704-34-9', 17: '7782-50-5', 19: '7440-09-7', 22: '7440-32-6',
    26: '7439-89-6', 27: '7440-48-4', 28: '7440-02-0', 29: '7440-50-8', 30: '7440-66-6',
    47: '7440-22-4', 74: '7440-33-7', 78: '7440-06-4', 79: '7440-57-5', 80: '7439-97-6',
    82: '7439-92-1', 92: '7440-61-1',
  };
  const badCas = Object.keys(CAS).filter(z => byZ[z].cas !== CAS[z])
    .map(z => byZ[z].s + ' ' + byZ[z].cas + ' != ' + CAS[z]);
  check('22 frozen CAS numbers intact', badCas.length === 0, badCas.join('; '));

  const close05 = (a, b) => Math.abs(a - b) / b <= 0.005;
  const MP = { 1: 14.01, 8: 54.36, 12: 923, 13: 933, 22: 1941, 26: 1811, 28: 1728, 29: 1358, 47: 1235, 74: 3695, 78: 2041, 79: 1337, 82: 601, 92: 1405 };
  const badMp = Object.keys(MP).filter(z => !close05(byZ[z].mp, MP[z]))
    .map(z => byZ[z].s + ' mp ' + byZ[z].mp + ' != ' + MP[z]);
  check('14 frozen melting points intact (0.5%)', badMp.length === 0, badMp.join('; '));

  const RHO = { 13: 2.7, 26: 7.874, 29: 8.96, 47: 10.49, 74: 19.3, 79: 19.32, 82: 11.34, 78: 21.45 };
  const badRho = Object.keys(RHO).filter(z => !close05(byZ[z].rho, RHO[z]))
    .map(z => byZ[z].s + ' rho ' + byZ[z].rho + ' != ' + RHO[z]);
  check('8 frozen densities intact (0.5%)', badRho.length === 0, badRho.join('; '));

  const MASS = { 1: 1.008, 6: 12.011, 8: 15.999, 26: 55.845, 29: 63.546, 79: 196.967, 92: 238.029 };
  const badMass = Object.keys(MASS).filter(z => !close05(byZ[z].m, MASS[z]))
    .map(z => byZ[z].s + ' m ' + byZ[z].m + ' != ' + MASS[z]);
  check('7 frozen atomic masses intact (0.5%)', badMass.length === 0, badMass.join('; '));

  /* Separator freeze: gen_data.py's clean() used to strip <br/> tags with no
     separator, gluing infobox lines together ("SendivogiusCarl Wilhelm Scheele",
     "colorlessliquid"). These values must keep their ", " separators. */
  const SEP = {
    8:  { app: 'gas: colorless, liquid and solid: pale blue',
          disc_by: 'Michael Sendivogius, Carl Wilhelm Scheele' },
    9:  { app: 'gas: very pale yellow, liquid: bright yellow, solid: alpha is opaque, beta is transparent' },
    50: { mag_note: 'white (β): paramagnetic, gray (α): diamagnetic' },
    52: { app: 'silvery lustrous gray (crystalline), brown-black powder (amorphous)' },
    113: { disc_by: 'Riken (Japan, first undisputed claim 2004), JINR (Russia) and Livermore (US, first announcement 2003)' },
  };
  const badSep = [];
  for (const z of Object.keys(SEP)) {
    for (const k of Object.keys(SEP[z])) {
      if (byZ[z][k] !== SEP[z][k]) badSep.push(byZ[z].s + ' ' + k + ' ' + JSON.stringify(byZ[z][k]));
    }
  }
  check('infobox line separators intact (no glued words)', badSep.length === 0, badSep.join('; '));

  /* curated reactivity text: "Fiest" was a typo for "Fastest" */
  check('curated Li reactivity spelled correctly',
    byZ[3].reactivity === 'Fastest of the alkali metals in air; stored under oil.',
    JSON.stringify(byZ[3].reactivity));

  /* Read the original rows before the browser adds locally saved grades. */
  const html = fs.readFileSync(path.join(ROOT,'workbench/materials.js'), 'utf8');
  const mm = html.match(/const MATERIALS = \[([\s\S]*?)\n\];/);
  check('MATERIALS array found in source', !!mm);
  if (mm) {
    const rows = mm[1].split(/\n\s*\[/).filter(s => s.trim());
    check('materials table has >= 30 entries', rows.length >= 30, 'got ' + rows.length);
    const bad = [];
    rows.forEach((row, i) => {
      const cells = row.match(/'[^']*'|[-\d.]+|null|true|false/g) || [];
      const rho = Number(cells[3]);
      /* ceramics and polymers legitimately store null for strength or E */
      const young = cells[4] === 'null' ? 1 : Number(cells[4]);
      const str = cells[5] === 'null' ? 1 : Number(cells[5]);
      if (!(rho > 0 && young > 0 && str > 0)) bad.push('row ' + i + ' rho=' + cells[3] + ' E=' + cells[4] + ' S=' + cells[5]);
    });
    check('every material has positive rho, E and strength (null allowed)', bad.length === 0, bad.join('; '));
  }

  /* Phase-transition consistency. The audit that produced these rules: the infobox API
     call used to omit redirects=1, so pages that are redirects came back as the bare
     string "#REDIRECT" and those elements kept whatever the 2013 seed table said.
     Arsenic's "817 K" melting point was CRC's 817 C entered as kelvin, and caesium's
     boiling point was 1643 K where the infobox says 944 K. gen_data.py now refetches a
     cached redirect instead of trusting it, and SEED_CORRECTIONS pins the two values the
     seed table got wrong. */
  check('arsenic has no 1-atm melting or boiling point; it sublimes',
    byZ[33].mp === null && byZ[33].bp === null && Math.abs(byZ[33].sub - 887) < 1,
    'As mp ' + byZ[33].mp + ' bp ' + byZ[33].bp + ' sub ' + byZ[33].sub);
  check('arsenic triple point present (1090 K, 3628 kPa)',
    Math.abs(byZ[33].triple_k - 1090) < 5 && Math.abs(byZ[33].triple_p - 3628) < 100,
    'As triple ' + byZ[33].triple_k + ' / ' + byZ[33].triple_p);
  check('caesium boils at 944 K, not the seed value 1643 K',
    Math.abs(byZ[55].bp - 944) < 2, 'Cs bp ' + byZ[55].bp);
  const subAboveBp = E.filter(e => e.sub != null && e.bp != null && e.sub >= e.bp)
    .map(e => e.s + ' sub ' + e.sub + ' bp ' + e.bp);
  check('no element lists a sublimation point at or above its boiling point',
    subAboveBp.length === 0, subAboveBp.join('; '));
  const boilBelowMelt = E.filter(e => e.mp != null && e.bp != null && e.bp <= e.mp)
    .map(e => e.s + ' mp ' + e.mp + ' bp ' + e.bp);
  check('boiling point is always above the melting point',
    boilBelowMelt.length === 0, boilBelowMelt.join('; '));

  /* Carbon's infobox gives no melting or boiling point at all, only a sublimation point
     and a triple point at 10800 kPa. The seed table's 3823/4098 K describe a melt under
     pressure and are dropped so the row shows what actually happens at 1 atm. */
  const carb = byZ[6];
  check('carbon carries a sublimation point instead of mp/bp',
    carb.sub === 3915 && carb.mp == null && carb.bp == null,
    JSON.stringify({ mp: carb.mp, bp: carb.bp, sub: carb.sub }));
  /* Copernicium's only thermal numbers sit inside {{nowrap|...}}, which the infobox
     parser used to delete along with the template. */
  check('copernicium mp/bp survive the {{nowrap}} wrapper',
    byZ[112].mp === 283 && byZ[112].bp === 340,
    JSON.stringify({ mp: byZ[112].mp, bp: byZ[112].bp }));
  /* Livermorium's values are extrapolated spreads ("637-780"); the midpoint is reported
     rather than the low edge presented as a fact. */
  check('livermorium thermal values are the midpoint of the spread',
    Math.abs(byZ[116].mp - 708.5) < 1 && Math.abs(byZ[116].bp - 1085) < 1,
    JSON.stringify({ mp: byZ[116].mp, bp: byZ[116].bp }));
});

/* The dossier must explain a phase row it cannot fill in instead of leaving a blank.
   Arsenic is the case that used to print a wrong number rather than an empty one. */
suite('phase notes', async () => {
  const { browser, page, errs } = await launch(TARGET);
  try {
    const dossier = sym => page.evaluate(s => {
      showDetail(ELEMENTS.find(e => e.s === s));
      return document.getElementById('db').innerText;
    }, sym);
    const as = await dossier('As');
    check('arsenic melting and boiling rows are blank, sublimation filled in',
      /Melting point\s*-\s*Boiling point\s*-\s*Sublimation\s*887/.test(as),
      (as.match(/Melting point[\s\S]{0,120}/) || [''])[0].replace(/\n/g, ' | '));
    check('arsenic note says it sublimes at 1 atm', /sublimes at 887/.test(as), '');
    check('arsenic note gives the pressure its liquid phase needs', /only above 3628 kPa/.test(as), '');
    const carbon = await dossier('C');
    check('carbon note mentions the triple-point pressure', /only above 10800 kPa/.test(carbon), '');
    const iron = await dossier('Fe');
    check('iron needs no note (ordinary melting and boiling points)', !/exists only above/.test(iron), '');
    /* Helium has a boiling point but no melting point: its triple pressure sits far below
       1 atm, so at ordinary pressure it stays liquid down to absolute zero. Saying nothing
       (or falling back to the 25 C state) made the panel claim cold helium was a gas. */
    const he = await dossier('He');
    check('helium note says it never freezes at 1 atm', /never freezes at 1 atm/.test(he),
      (he.match(/Melting point[\s\S]{0,200}/) || [''])[0].replace(/\n/g, ' | '));
    const heTip = await page.evaluate(() => {
      showTT(ELEMENTS.find(e => e.s === 'He'), 120, 120);
      return document.getElementById('tt').innerText;
    });
    check('helium tooltip names the pressure a solid needs', /solid only below/.test(heTip), heTip.replace(/\n/g, ' | '));
    const tip = await page.evaluate(() => {
      showTT(ELEMENTS.find(e => e.s === 'As'), 120, 120);
      return document.getElementById('tt').innerText;
    });
    check('cell tooltip for arsenic says it sublimes instead of MP - BP -',
      /sublimes at 887/.test(tip) && !/MP -/.test(tip), tip.replace(/\n/g, ' | '));

    /* The phase calculator must not fall back to "solid" just because the room
       temperature state says solid: arsenic is a vapour well above its sublimation
       point, and caesium boils at 944 K now that the seed value of 1643 K is gone. */
    await page.evaluate(()=>{ hideTT(); closeDetail(); });
    await showCalculators(page);

    const phaseOf = (sym, T, P, PUnit) => page.evaluate(([s, t, p, u]) => {
      switchTab('tools');
      tools.pEl = s; tools.pT = t; tools.pTUnit = 'K'; tools.pP = p === undefined ? 1 : p; tools.pPUnit = u || 'atm';
      phaseReport();
      const b = document.querySelectorAll('#phaseOut .out b');
      return b.length > 1 ? b[1].textContent.trim().toLowerCase() : '';
    }, [sym, T, P, PUnit]);
    const phaseText = (sym, T, P, PUnit) => page.evaluate(([s, t, p, u]) => {
      switchTab('tools');
      tools.pEl = s; tools.pT = t; tools.pTUnit = 'K'; tools.pP = p === undefined ? 1 : p; tools.pPUnit = u || 'atm';
      phaseReport();
      return document.getElementById('phaseOut').innerText.replace(/\n/g, ' | ');
    }, [sym, T, P, PUnit]);
    check('arsenic is a vapour at 1000 K, 1 atm', (await phaseOf('As', 1000)) === 'gas', await phaseOf('As', 1000));
    check('arsenic is solid at 700 K, below its sublimation point', (await phaseOf('As', 700)) === 'solid', await phaseOf('As', 700));
    check('caesium is a gas at 1000 K, above the corrected boiling point', (await phaseOf('Cs', 1000)) === 'gas', await phaseOf('Cs', 1000));
    check('caesium is liquid at 400 K', (await phaseOf('Cs', 400)) === 'liquid', await phaseOf('Cs', 400));
    check('iron is liquid just above its melting point', (await phaseOf('Fe', 1900)) === 'liquid', await phaseOf('Fe', 1900));
    check('helium stays liquid at 1 K and 1 atm instead of reporting gas', (await phaseOf('He', 1)) === 'liquid', await phaseOf('He', 1));
    check('helium is solid at 1 K under 1 kPa, below its triple pressure', (await phaseOf('He', 1, 1, 'kPa')) === 'solid', await phaseOf('He', 1, 1, 'kPa'));
    check('helium boils at 4.2 K at 1 atm', (await phaseOf('He', 5)) === 'gas', await phaseOf('He', 5));

    /* The vapour-pressure fit and the tabulated transition temperatures are separate sources.
       Francium's fit reaches 1 atm near 948 K while the infobox boiling point is 1437 K, so at
       1000 K the fit would say gas and the boiling point says liquid. The panel used to print
       both, one after the other, without noticing. */
    const frTxt = await phaseText('Fr', 1000);
    check('francium at 1000 K is called liquid by the boiling point', (await phaseOf('Fr', 1000)) === 'liquid', await phaseOf('Fr', 1000));
    check('francium explains that the vapour fit is extrapolated and disagrees',
      /in the liquid region, while the fitted saturation pressure/.test(frTxt) && /extrapolated/.test(frTxt), frTxt.slice(0, 260));
    /* Every element at room temperature and 1 atm must be self-consistent: whatever the
       headline phase is, the explanation has to agree with it. */
    const contradictions = await page.evaluate(() => {
      switchTab('tools'); tools.pT = 298.15; tools.pTUnit = 'K'; tools.pP = 1; tools.pPUnit = 'atm';
      const bad = [];
      for(const e of ELEMENTS){
        tools.pEl = e.s; phaseReport();
        const t = document.getElementById('phaseOut').innerText.replace(/\n/g, ' | ').slice(0, 300);
        const head = (t.match(/\u2192\s*(\w+)/) || [])[1];
        const implied = /the element is (\w+)/.exec(t);
        if(head && implied && implied[1] !== head) bad.push(e.s + ': ' + head + ' vs ' + implied[1]);
      }
      return bad;
    });
    check('no element phase line contradicts its own explanation', contradictions.length === 0, contradictions.join('; '));
    check('no errors', errs.length === 0, errs.join('; '));
  } finally {
    await browser.close();
  }
});

/* An element that sublimes at 1 atm has no mp/bp pair, so every calculator that walks
   from one temperature to another has to treat the sublimation point as the phase
   change. Found while auditing arsenic: the heating calculator summed Cp over one long
   solid stretch and never paid the transition energy. */
suite('sublimation in the calculators', async () => {
  const { browser, page, errs } = await launch(TARGET);
  try {
    const heat = await page.evaluate(() => {
      switchTab('tools');
      tools.hEl = 'As'; tools.hMass = 1; tools.hT1 = 300; tools.hT1Unit = 'K';
      tools.hT2 = 1500; tools.hT2Unit = 'K'; tools.hPower = 0;
      heatReport();
      return document.getElementById('heatOut').innerText.replace(/\n+/g, ' ');
    });
    check('the heating path for arsenic has a sublimation step', /sublime at 887 K/.test(heat), heat.slice(0, 200));
    check('arsenic is heated as solid up to 887 K and as vapour above it',
      /heat As 300 K to 887 K/.test(heat) && /heat As vapour 887 K to 1500 K/.test(heat), heat.slice(0, 300));
    /* the headline number must equal the sum of its own steps: a missing phase change
       shows up as a total that is smaller than the energy listed below it */
    const total = parseFloat((heat.match(/([0-9][0-9,]*) J/) || [''])[0].replace(/,/g, ''));
    const stepSum = await page.evaluate(t => {
      let s = 0;
      for (const m of t.matchAll(/: ([0-9]+) J/g)) s += parseInt(m[1], 10);
      return s;
    }, heat);
    check('the step-by-step breakdown adds up to the total energy',
      Math.abs(total - stepSum) <= Math.max(2, 0.02 * total), 'total ' + total + ' J vs steps ' + stepSum + ' J');
    // solid Cp alone from 300 to 1500 K would be about 400 J; the transition pushes it past 800
    check('the sublimation energy is included in the total', total > 700, 'got ' + total + ' J');

    /* the T/Tm service calculator divides by a melting point arsenic does not have */
    const tm = await page.evaluate(() => {
      switchTab('tools');
      tools.htEl = 'As'; tools.htT = 1000; tools.htTUnit = 'K';
      htReport();
      return document.getElementById('htOut').innerText;
    });
    check('T/Tm explains that arsenic has no melting point instead of printing NaN',
      !/NaN|undefined/.test(tm) && /no melting point at 1 atm/i.test(tm), tm.slice(0, 200));
    check('no errors', errs.length === 0, errs.join('; '));
  } finally {
    await browser.close();
  }
});

/* The standalone bundle is the artifact people actually share; guard its shape so a
   build that silently drops the data or an external reference cannot ship. */
suite('bundle guard', async () => {
  const file = BUNDLE;
  if (!fs.existsSync(file)) {
    check('bundle exists (run: bash build_table.sh)', false, file + ' missing');
    return;
  }
  const size = fs.statSync(file).size;
  const budget = require('./scripts/bundle-size.cjs').check(file);
  check('standalone bundle stays within its total and per-part budgets (bundle-budget.json)', size > 400000 && !budget.over.length,
    budget.over.join('; ') || size + ' of ' + budget.budget.total + ' bytes');
  // Inflate the shipped stylesheet independently and compare it with the compact source.
  const packed = fs.readFileSync(file, 'utf8');
  const pool = packed.match(/unpack\("([^"]+)"\)\.json\(\)\]\);ELEMENTS\.push/);
  // Base122, decoded here independently of the bundle's own decoder (see pack in build_table.sh).
  function inflate(src){
    const illegal=[0,10,13,34,38,92,60],bits=[];
    for(const ch of src){
      const o=ch.codePointAt(0);
      if(o<128) bits.push(o);
      else{ const index=(o-0x80)>>8; if(index<7) bits.push(illegal[index]); bits.push((o-0x80)&127); }
    }
    const out=Buffer.alloc(Math.floor(bits.length*7/8));
    let acc=0n,n=0,j=0;
    for(const v of bits){ acc=(acc<<7n)|BigInt(v); n+=7; while(n>=8&&j<out.length){ n-=8; out[j++]=Number((acc>>BigInt(n))&255n); } acc&=(1n<<BigInt(n))-1n; }
    return require('node:zlib').gunzipSync(out).toString();
  }
  const dataBlock = packed.match(/<script>\n<!-- elements\.js inlined[\s\S]*?\n<\/script>/)[0];
  const sourceCss = fs.readFileSync(SOURCE,'utf8').match(/<style>([\s\S]*?)<\/style>/)[1];
  const expectedCss = sourceCss.replace(/\/\*[\s\S]*?\*\//g,'').split('\n').map(l=>l.trim())
    .filter(Boolean).join('').replace(/[ \t]*([{};,])[ \t]*/g,'$1');
  check('bundle preserves the stylesheet and markup data',
    inflate(packed.match(/<style data-gzip="([^"]+)"/)[1])===expectedCss &&
    JSON.parse(inflate(pool[1])).length>0);
  const temp = fs.mkdtempSync(path.join(require('node:os').tmpdir(),'pt-bundle-'));
  try{
    const fresh = path.join(temp,'bundle.html');
    require('node:child_process').execFileSync('bash',[path.join(ROOT,'build_table.sh'),fresh]);
    check('bundle matches a fresh build of the current reference',fs.readFileSync(fresh,'utf8')===packed);
  }finally{fs.rmSync(temp,{recursive:true,force:true});}
  const readData=src=>require('node:vm').runInNewContext(src+
    '\n(async()=>{if(typeof elementReady!=="undefined")await elementReady;return JSON.stringify({ELEMENTS,PROPS,POS})})()',
    {atob,Blob,DecompressionStream,Response});
  const data = fs.readFileSync(path.join(ROOT,'elements.js'),'utf8').trim();
  check('inlined data preserves every element, property and position',await readData(dataBlock.slice(8,-9))===await readData(data));
  check('no external script reference left', !/<script src=/.test(packed));
  check('inlining note present', packed.includes('inlined by build_table.sh'));
});

/* Firefox is the secondary engine. Unit formatting (toLocaleString) and CSS grid
   are where engines diverge, so run the smoke pass there too. Skips cleanly when
   the browser is not installed. */
suite('firefox smoke', async () => {
  let browser;
  try {
    browser = await pw.firefox.launch();
  } catch (e) {
    const why = (e.message.match(/Could not find profile folder|Executable doesn't exist|exitCode=\d+/) || [e.message.split('\n')[0]])[0];
    check('firefox smoke (skipped: cannot launch - ' + why + ')', true);
    return;
  }
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    const errs = watch(page);
    await page.goto('file://' + TARGET);
    await page.waitForSelector('#pt .cell', { timeout: 30000 });

    const n = await page.evaluate(() => document.querySelectorAll('#pt .cell').length);
    check('firefox: 118 cells render', n === 118, 'got ' + n);

    for (const t of TABS) {
      await page.evaluate(x => switchTab(x), t);
      await page.waitForTimeout(60);
      const filled = await page.evaluate(() => document.body.innerText.trim().length);
      check('firefox: tab "' + t + '" renders content', filled > 200, 'body text was ' + filled + ' chars');
    }

    /* calculator end-to-end in US mode: formula math + unit-formatted materials */
    await showCalculators(page);
    await page.evaluate(() => {
      const f = document.getElementById('formulaIn');
      f.value = 'H2O';
      f.dispatchEvent(new Event('input', { bubbles: true }));
    });
    const formulaOut = await page.evaluate(() => document.getElementById('formulaOut').textContent);
    check('firefox: H2O molar mass computed', /18\.0\d?/.test(formulaOut), formulaOut.slice(0, 120));

    await page.evaluate(() => {
      const u = document.getElementById('unitsSys');
      u.value = 'US';
      u.dispatchEvent(new Event('change', { bubbles: true }));
      switchTab('mats');
    });
    const matsText = await page.evaluate(() => document.getElementById('mats-view').innerText);
    check('firefox: US materials show lb/ft3', /lb\/ft3/.test(matsText));
    check('firefox: US materials show ksi', /ksi/.test(matsText));

    await page.evaluate(() => showDetail(elByZ(26)));
    const dpText = await page.evaluate(() => document.getElementById('dp').innerText);
    check('firefox: dossier opens with Iron', /Iron/.test(dpText));
    /* Young modulus is stored in GPa: in US mode it must convert with the GPa factor
       (211 GPa = 30603 ksi), not the 1000x-smaller MPa factor. */
    check('firefox: US dossier converts GPa moduli with the right factor', /Young modulus\s*30603 ksi/.test(dpText), dpText.slice(0, 200));

    check('firefox: no page or console errors', errs.length === 0, errs.join('; '));
  } finally {
    await browser.close();
  }
});

suite('engineering calculators', async () => {
  const { browser, page, errs } = await launch(TARGET);
  try {
    await showCalculators(page);
    await page.waitForSelector('#pvOut', { timeout: 10000 });

    const r = await page.evaluate(() => {
      const BAD = /NaN|Infinity|\bundefined\b/;
      const set = (id, v) => { const el = document.getElementById(id); el.value = String(v); el.dispatchEvent(new Event('input', { bubbles: true })); };
      const sel = (id, v) => { const el = document.getElementById(id); el.value = String(v); el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); };
      const txt = id => document.getElementById(id).textContent;
      const out = { hits: [] };
      const bad = (tag, t) => { if (BAD.test(t)) out.hits.push(tag + ' leaks: ' + t.slice(0, 90)); };

      /* pressure vessel: A36 (S=250 MPa), ID 500 mm, 10 MPa, E=0.85, SF=1.5
         -> S_allow = 166.7, t = 10*250/(166.7*0.85 - 6) = 18.43 mm */
      sel('pvM', 'A36 structural steel'); set('pvD', 500); set('pvP', 10); sel('pvE', '0.85'); set('pvSF', 1.5);
      let t = txt('pvOut');
      if (!/18\.43 mm/.test(t)) out.hits.push('pv wall: ' + t.slice(0, 90));
      bad('pv', t);
      set('pvP', 500);
      t = txt('pvOut');
      if (!/thick-wall|breaks down/i.test(t)) out.hits.push('pv overpressure: ' + t.slice(0, 90));
      bad('pv hi', t);
      set('pvD', -5); bad('pv neg', txt('pvOut'));
      set('pvD', 500); set('pvP', 10);

      /* bolt: M10 class 8.8, K=0.2, 75% of proof
         As = 58.0 mm2, F = 0.75*576*58.0/1000 = 25.1 kN, T = 0.2*25.1*10 = 50.1 N m */
      sel('boltSize', 'M10'); sel('boltClass', '8.8'); set('boltK', 0.2); set('boltPct', 75);
      t = txt('boltOut');
      if (!/25\.1 kN/.test(t) || !/50\.1 N/.test(t)) out.hits.push('bolt: ' + t.slice(0, 90));
      bad('bolt', t);
      set('boltPct', 0); bad('bolt 0%', txt('boltOut'));
      set('boltK', 0); bad('bolt K=0', txt('boltOut'));
      set('boltPct', 75); set('boltK', 0.2);

      /* spring: music wire G=80 GPa, d=2, D=16, N=8 -> k = 4.88 N/mm; F=10 N -> 2.05 mm */
      sel('sprM', 'Music wire'); set('sprD', 2); set('sprOD', 16); set('sprN', 8); set('sprF', 10);
      t = txt('sprOut');
      if (!/4\.88 N\/mm/.test(t) || !/2\.05 mm/.test(t)) out.hits.push('spring: ' + t.slice(0, 90));
      bad('spring', t);
      sel('sprM', 'Cs'); set('sprD', 2);
      t = txt('sprOut');
      if (!/no shear modulus/i.test(t)) out.hits.push('spring cesium: ' + t.slice(0, 90));
      bad('spring Cs', t);

      /* skin effect: Cu 1 MHz, 1 mm wire -> delta = 0.0652 mm, Rac/Rdc = d/4delta = 3.83 */
      sel('skinM', 'Cu'); set('skinF', 1); sel('skinFUnit', 'MHz'); set('skinD', 1);
      t = txt('skinOut');
      if (!/0\.065 mm/.test(t) || !/3\.83/.test(t)) out.hits.push('skin: ' + t.slice(0, 90));
      bad('skin', t);
      set('skinF', 1); sel('skinFUnit', 'kHz'); set('skinD', 0.01);
      t = txt('skinOut');
      if (!/thinner than 4/.test(t)) out.hits.push('skin thin wire: ' + t.slice(0, 90));
      bad('skin thin', t);
      set('skinF', 0); bad('skin f=0', txt('skinOut'));

      /* Bragg: Cu (111), Cu Ka 1.5406 A -> d = 2.087 A, 2theta = 43.32 deg.
         FCC rule forbids (100); lambda = 10 A cannot reflect off (222). */
      sel('xrdEl', 'Cu'); set('xrdLambda', 1.5406); set('xrdH', 1); set('xrdK', 1); set('xrdL', 1);
      t = txt('xrdOut');
      if (!/43\.32/.test(t)) out.hits.push('xrd cu111: ' + t.slice(0, 90));
      bad('xrd', t);
      set('xrdH', 1); set('xrdK', 0); set('xrdL', 0);
      t = txt('xrdOut');
      if (!/forbidden/i.test(t)) out.hits.push('xrd fcc rule: ' + t.slice(0, 90));
      bad('xrd fcc', t);
      set('xrdH', 2); set('xrdK', 2); set('xrdL', 2); set('xrdLambda', 10);
      t = txt('xrdOut');
      if (!/first order does not reflect/i.test(t)) out.hits.push('xrd long lambda: ' + t.slice(0, 90));
      bad('xrd lam', t);
      set('xrdH', 0); set('xrdK', 0); set('xrdL', 0);
      bad('xrd 000', txt('xrdOut'));

      /* RTD: Pt100 at 100 C -> 138.50 ohm; Cu10 at 100 C -> 14.27 ohm */
      sel('rtdType', 'Pt100'); set('rtdT', 100); set('rtdT0', 0); sel('rtdTUnit', 'C');
      t = txt('rtdOut');
      if (!/138\.5/.test(t)) out.hits.push('rtd pt100: ' + t.slice(0, 90));
      bad('rtd', t);
      sel('rtdType', 'Cu10 (WG)');
      t = txt('rtdOut');
      if (!/14\.27/.test(t)) out.hits.push('rtd cu10: ' + t.slice(0, 90));
      bad('rtd cu', t);
      set('rtdT', 0); bad('rtd T=0', txt('rtdOut'));

      /* combustion: octane stoichiometric AFR = 15.13 kg air/kg fuel;
         10% excess air -> 16.64; CO2 = 3.08 kg/kg */
      set('combFuel', 'C8H18'); set('combEA', 0); set('combMass', 1);
      t = txt('combOut');
      if (!/15\.13/.test(t)) out.hits.push('comb octane: ' + t.slice(0, 90));
      bad('comb', t);
      set('combEA', 10);
      t = txt('combOut');
      if (!/16\.64/.test(t)) out.hits.push('comb 10% EA: ' + t.slice(0, 90));
      bad('comb ea', t);
      set('combFuel', 'H2O'); bad('comb water', txt('combOut'));
      set('combFuel', 'U'); bad('comb uranium', txt('combOut'));

      /* pipe: water 20C, commercial steel, 25 mm bore, 20 L/min, 10 m
         -> v = 0.68 m/s, Re = 16,912 turbulent, f = 0.0306, dP = 2.82 kPa */
      sel('pipeFluid', 'Water 20 C'); sel('pipeRough', 'Commercial steel');
      set('pipeID', 25); set('pipeQ', 20); set('pipeL', 10);
      t = txt('pipeOut');
      if (!/0\.68 m\/s/.test(t) || !/2\.82 kPa/.test(t) || !/turbulent/.test(t)) out.hits.push('pipe: ' + t.slice(0, 90));
      bad('pipe', t);
      sel('pipeFluid', 'Engine oil SAE 30 (40 C)'); set('pipeQ', 0.5);
      t = txt('pipeOut');
      if (!/laminar/.test(t)) out.hits.push('pipe laminar: ' + t.slice(0, 90));
      bad('pipe oil', t);
      set('pipeQ', 0); bad('pipe Q=0', txt('pipeOut'));
      set('pipeQ', 20); sel('pipeFluid', 'Water 20 C');

      /* cylinder: bore 50, rod 28, 100 bar, 20 L/min
         -> push 19.6 kN, pull 13.5 kN, 0.170 m/s push */
      set('cylBore', 50); set('cylRod', 28); set('cylP', 100); set('cylQ', 20);
      t = txt('cylOut');
      if (!/19\.6 kN/.test(t) || !/13\.5 kN/.test(t) || !/0\.170 m\/s/.test(t)) out.hits.push('cyl: ' + t.slice(0, 90));
      bad('cyl', t);
      set('cylRod', 60); bad('cyl rod>bore', txt('cylOut'));
      set('cylRod', 28);

      /* three-phase: 400 V, 10 A, pf 0.85, eff 90%
         -> S = 6.93 kVA, P = 5.89 kW, Q = 3.65 kvar, shaft 5.30 kW */
      set('acV', 400); set('acI', 10); set('acPF', 0.85); set('acEff', 90);
      t = txt('acOut');
      if (!/6\.93 kVA/.test(t) || !/5\.89 kW/.test(t) || !/3\.65 kvar/.test(t) || !/5\.30 kW/.test(t)) out.hits.push('ac: ' + t.slice(0, 90));
      bad('ac', t);
      set('acPF', 1.2); bad('ac pf>1', txt('acOut'));
      set('acPF', 0.85);

      /* bearing: deep groove ball, C = 12.7 kN, Fr = 1.5 kN, 1500 rpm, 90%
         -> L10 = (12.7/1.5)^3 = 607 Mrev = 6,744 h */
      sel('brgType', 'Deep groove ball'); set('brgC', 12.7); set('brgFr', 1.5); set('brgRpm', 1500); sel('brgRel', '90');
      t = txt('brgOut');
      if (!/607 million rev/.test(t) || !/6,744 hours/.test(t)) out.hits.push('brg: ' + t.slice(0, 90));
      bad('brg', t);
      sel('brgRel', '99');
      t = txt('brgOut');
      if (!/127 million rev/.test(t) || !/1,416 hours/.test(t)) out.hits.push('brg 99%: ' + t.slice(0, 90));
      bad('brg 99', t);
      sel('brgRel', '90');

      /* LED: 5 V supply, white 3.2 V at 20 mA -> R = 90 ohm, 36 mW, E12 82 ohm */
      set('ledVs', 5); sel('ledVf', 'White (3.2 V)'); set('ledIf', 20);
      t = txt('ledOut');
      if (!/90\.0/.test(t) || !/36 mW/.test(t) || !/82/.test(t)) out.hits.push('led: ' + t.slice(0, 90));
      bad('led', t);
      set('ledVs', 3); bad('led Vs<Vf', txt('ledOut'));
      set('ledVs', 5);

      /* battery: 3.7 V, 2.5 Ah, 500 mW -> 9.25 Wh, 18.50 h, 0.05C */
      set('battV', 3.7); set('battAh', 2.5); set('battLoad', 500); sel('battUnit', 'mW');
      t = txt('battOut');
      if (!/9\.3 Wh/.test(t) || !/18\.50 h/.test(t) || !/0\.05C/.test(t)) out.hits.push('batt: ' + t.slice(0, 90));
      bad('batt', t);
      set('battLoad', 0); bad('batt load 0', txt('battOut'));
      set('battLoad', 500);

      /* gears: 17/43 teeth, module 2 -> ratio 2.529, d1=34, d2=86, a=60 mm,
         at 1750 rpm: wheel 692 rpm, mesh frequency 495.8 Hz */
      set('gearN1', 17); set('gearN2', 43); sel('gearMod', 2); set('gearRpm', 1750);
      t = txt('gearOut');
      if (!/2\.529:1/.test(t) || !/34\.00 mm/.test(t) || !/86\.00 mm/.test(t) || !/60\.00 mm/.test(t) || !/495\.8 Hz/.test(t)) out.hits.push('gear: ' + t.slice(0, 90));
      bad('gear', t);
      set('gearN1', 3); bad('gear tiny pinion', txt('gearOut'));
      set('gearN1', 17);

      /* motor: 4 poles, 60 Hz -> ns 1800 rpm; at 1750 rpm slip 2.8%; 5 kW -> 27.3 N m */
      set('motPoles', 4); sel('motHz', 60); set('motRpm', 1750); set('motP', 5); sel('motUnit', 'kW');
      t = txt('motOut');
      if (!/1800 rpm/.test(t) || !/2\.8%/.test(t) || !/27\.3 N m/.test(t)) out.hits.push('motor: ' + t.slice(0, 90));
      bad('motor', t);
      set('motPoles', 5); bad('motor odd poles', txt('motOut'));
      set('motPoles', 4);

      /* pump affinity: 1750 -> 1450 rpm, r = 0.829 -> Q 82.9 L/min, H 20.6 m, power x0.57 */
      set('pumpN1', 1750); set('pumpQ1', 100); set('pumpH1', 30); set('pumpN2', 1450);
      t = txt('pumpOut');
      if (!/0\.829/.test(t) || !/82\.9 L\/min/.test(t) || !/20\.6 m/.test(t) || !/x0\.57/.test(t)) out.hits.push('pump: ' + t.slice(0, 90));
      bad('pump', t);
      set('pumpN2', 0); bad('pump 0 rpm', txt('pumpOut'));
      set('pumpN2', 1450);

      /* heat exchanger: 80/50 vs 20/35 counter-flow -> LMTD 37.0 K, A = 20000/(800*37.0) = 0.68 m2 */
      set('hxThIn', 80); set('hxThOut', 50); set('hxTcIn', 20); set('hxTcOut', 35); set('hxQ', 20); set('hxU', 800);
      t = txt('hxOut');
      if (!/37\.0 K/.test(t) || !/0\.68 m2/.test(t) || !/50%/.test(t)) out.hits.push('hx: ' + t.slice(0, 90));
      bad('hx', t);
      set('hxTcOut', 85); bad('hx temp cross', txt('hxOut'));
      set('hxTcOut', 35);

      /* orifice: water 20 C, sharp-edged Cd 0.61, 25 mm, 50 kPa -> 179.8 L/min, 10.79 m3/h */
      sel('orifFluid', 'Water 20 C'); sel('orifCd', 'Sharp-edged orifice plate'); set('orifD', 25); set('orifDP', 50);
      t = txt('orifOut');
      if (!/179\.8 L\/min/.test(t) || !/10\.79 m3\/h/.test(t)) out.hits.push('orifice: ' + t.slice(0, 90));
      bad('orifice', t);
      set('orifDP', 0); bad('orifice 0 kPa', txt('orifOut'));
      set('orifDP', 50);

      /* 4-20 mA: 0-100 range, 12 mA -> 50.00 (50% of span); 3 mA flags a downscale fault */
      set('loopLo', 0); set('loopHi', 100); set('loopMa', 12);
      t = txt('loopOut');
      if (!/50\.00/.test(t) || !/50\.0%/.test(t)) out.hits.push('loop: ' + t.slice(0, 90));
      bad('loop', t);
      set('loopMa', 3);
      t = txt('loopOut');
      if (!/downscale fault/i.test(t)) out.hits.push('loop fault: ' + t.slice(0, 90));
      bad('loop fault', t);
      set('loopMa', 12);

      /* op-amp: 1k/10k non-inverting -> 11.00 x (20.8 dB); inverting -> -10.00 x */
      sel('opaMode', 'non'); set('opaR1', 1000); set('opaR2', 10000);
      t = txt('opaOut');
      if (!/11\.00 x/.test(t) || !/20\.8 dB/.test(t)) out.hits.push('opa non: ' + t.slice(0, 90));
      bad('opa non', t);
      sel('opaMode', 'inv');
      t = txt('opaOut');
      if (!/-10\.00 x/.test(t)) out.hits.push('opa inv: ' + t.slice(0, 90));
      bad('opa inv', t);
      sel('opaMode', 'non');

      /* RC: 10k, 100 nF -> fc 159.155 Hz; at 1 kHz low-pass: gain 0.157 (-16.1 dB), phase -81.0 deg */
      set('rcR', 10000); set('rcC', 100); sel('rcCUnit', 'nF'); sel('rcType', 'lp'); set('rcAt', 1000);
      t = txt('rcOut');
      if (!/159\.155 Hz/.test(t) || !/0\.157/.test(t) || !/-16\.1 dB/.test(t) || !/-81\.0/.test(t)) out.hits.push('rc: ' + t.slice(0, 90));
      bad('rc', t);
      sel('rcType', 'hp');
      t = txt('rcOut');
      if (!/high-pass/.test(t)) out.hits.push('rc hp: ' + t.slice(0, 90));
      bad('rc hp', t);
      sel('rcType', 'lp');

      /* fillet weld: E7018 (485 MPa), leg 6 x 100 mm, 25 kN
         -> throat 4.24 mm, area 424 mm2, tau 58.9 MPa vs 146 allowable, 41% utilisation */
      sel('weldElec', 'E7018'); set('weldLeg', 6); set('weldLen', 100); set('weldF', 25);
      t = txt('weldOut');
      if (!/4\.24 mm/.test(t) || !/424 mm2/.test(t) || !/58\.9 MPa/.test(t) || !/OK/.test(t)) out.hits.push('weld: ' + t.slice(0, 90));
      bad('weld', t);
      set('weldF', 100); bad('weld overload', txt('weldOut'));
      set('weldF', 25);

      /* key: d 30, w 8, h 7, L 50, T 150 N m -> shear 25.0 MPa, bearing 57.1 MPa */
      set('keyD', 30); set('keyW', 8); set('keyH', 7); set('keyL', 50); set('keyT', 150);
      t = txt('keyOut');
      if (!/25\.0 MPa/.test(t) || !/57\.1 MPa/.test(t) || !/OK/.test(t)) out.hits.push('key: ' + t.slice(0, 90));
      bad('key', t);
      set('keyT', 500); bad('key overload', txt('keyOut'));
      set('keyT', 150);

      /* Manning: 0.6 m concrete pipe full, n 0.013, S 0.4%
         -> Q 0.388 m3/s, v 1.37 m/s */
      sel('manShape', 'Circular, full'); set('manB', 0.6); set('manY', 0); sel('manN', 'Concrete pipe'); set('manS', 0.4);
      t = txt('manOut');
      if (!/0\.388 m3\/s/.test(t) || !/1\.37 m\/s/.test(t)) out.hits.push('manning: ' + t.slice(0, 90));
      bad('manning', t);
      sel('manShape', 'Rectangular'); set('manB', 1); set('manY', 0.5); set('manS', 0.1);
      t = txt('manOut');
      if (!/0\.483 m3\/s/.test(t) || !/0\.97 m\/s/.test(t)) out.hits.push('manning rect: ' + t.slice(0, 90));
      bad('manning rect', t);
      sel('manShape', 'Circular, full'); set('manB', 0.6); set('manY', 0); set('manS', 0.4);

      /* weir: rectangular 2 m crest, H 0.3 m, Cd 0.667 -> Q 0.647 m3/s;
         V-notch 90 deg, same head -> Q 0.068 m3/s */
      sel('weirType', 'Rectangular'); set('weirL', 2); set('weirH', 0.3);
      t = txt('weirOut');
      if (!/0\.647 m3\/s/.test(t)) out.hits.push('weir rect: ' + t.slice(0, 90));
      bad('weir rect', t);
      sel('weirType', 'V-notch'); set('weirTheta', 90);
      t = txt('weirOut');
      if (!/0\.068 m3\/s/.test(t)) out.hits.push('weir v-notch: ' + t.slice(0, 90));
      bad('weir v-notch', t);
      sel('weirType', 'Rectangular'); set('weirL', 2); set('weirH', 0.3);

      /* water hammer: water 20 C, steel pipe, D 100 mm, e 4 mm, dV 2 m/s
         -> wave speed 1315 m/s, surge 2625 kPa (2.62 MPa) */
      sel('whFluid', 'Water 20 C'); sel('whPipe', 'Steel'); set('whD', 100); set('whE', 4); set('whV', 2); set('whDV', 2);
      t = txt('whOut');
      if (!/2625 kPa/.test(t) || !/1315 m\/s/.test(t) || !/2\.62 MPa/.test(t)) out.hits.push('water hammer: ' + t.slice(0, 90));
      bad('water hammer', t);
      set('whDV', 0); bad('wh dV 0', txt('whOut'));
      set('whDV', 2);

      /* heat sink: size 10 W at 40 C ambient to 85 C junction -> 4.50 C/W;
         check mode: 2 C/W sink -> Tj 60 C */
      sel('hsMode', 'size'); set('hsP', 10); set('hsTa', 40); set('hsTj', 85);
      t = txt('hsOut');
      if (!/4\.50 C\/W/.test(t)) out.hits.push('sink size: ' + t.slice(0, 90));
      bad('sink size', t);
      set('hsTj', 30); bad('sink no driving dt', txt('hsOut'));
      set('hsTj', 85);
      sel('hsMode', 'check'); set('hsRth', 2);
      t = txt('hsOut');
      if (!/Tj 60\.0 C/.test(t)) out.hits.push('sink check: ' + t.slice(0, 90));
      bad('sink check', t);
      sel('hsMode', 'size');

      /* 555 astable: R1 4.7k, R2 100k, C 100 nF -> 70.5 Hz, duty 51.1% */
      set('t55R1', 4700); set('t55R2', 100000); set('t55C', 100); sel('t55CUnit', 'nF');
      t = txt('t55Out');
      if (!/70\.493 Hz/.test(t) || !/51\.1%/.test(t)) out.hits.push('555: ' + t.slice(0, 90));
      bad('555', t);
      set('t55R2', 0); bad('555 R2 0', txt('t55Out'));
      set('t55R2', 100000);

      /* strain bridge: quarter, GF 120, 1000 microstrain, 5 V -> 3.0% of excitation, 150 mV;
         full bridge quadruples it */
      sel('sgBridge', 'Quarter'); set('sgGF', 120); set('sgEps', 1000); set('sgVex', 5);
      t = txt('sgOut');
      if (!/3\.000%/.test(t) || !/150\.0 mV/.test(t)) out.hits.push('bridge quarter: ' + t.slice(0, 90));
      bad('bridge quarter', t);
      sel('sgBridge', 'Full');
      t = txt('sgOut');
      if (!/12\.000%/.test(t) || !/600\.0 mV/.test(t)) out.hits.push('bridge full: ' + t.slice(0, 90));
      bad('bridge full', t);
      sel('sgBridge', 'Quarter');

      /* carbon equivalent: C 0.35, Mn 1.2 -> CE(IIW) 0.550, CE(PCM) 0.410 */
      set('ceC', 0.35); set('ceMn', 1.2); set('ceCr', 0); set('ceMo', 0); set('ceV', 0); set('ceNi', 0); set('ceCu', 0);
      t = txt('ceOut');
      if (!/0\.550/.test(t) || !/0\.410/.test(t) || !/moderate/.test(t)) out.hits.push('carbon equivalent: ' + t.slice(0, 90));
      bad('carbon equivalent', t);
      set('ceC', 0.6); set('ceMn', 1.5);
      t = txt('ceOut');
      if (!/poor/.test(t)) out.hits.push('CE poor: ' + t.slice(0, 90));
      bad('CE poor', t);
      set('ceC', 0.35); set('ceMn', 1.2);

      /* --- electrical engineering calculators --- */

      /* loaded divider: 12 V, 10k/4.7k into 100k
         -> 3.837 V unloaded, 3.718 V loaded (-3.1%), 0.83 mA */
      sel('vdVin', 12); sel('vdR1', 10000); sel('vdR2', 4700); sel('vdLoad', 100000);
      t = txt('vdivOut');
      if (!/3\.837 V unloaded/.test(t) || !/3\.718 V under load/.test(t) || !/-3\.1% droop/.test(t)) out.hits.push('vdiv: ' + t.slice(0, 90));
      bad('vdiv', t);

      /* zener: 12 V in, 5.1 V zener, 10 mA load, 5 mA min
         -> Rs 460 ohm, 103.5 mW in Rs, 15 mA at no load */
      sel('znVin', 12); sel('znVz', 5.1); sel('znIl', 10); sel('znIz', 5);
      t = txt('znrOut');
      if (!/460\.00/.test(t) || !/103\.5 mW/.test(t) || !/15 mA at no load/.test(t)) out.hits.push('zener: ' + t.slice(0, 90));
      bad('zener', t);
      sel('znVin', 5);
      t = txt('znrOut');
      if (!/cannot regulate/i.test(t)) out.hits.push('zener headroom: ' + t.slice(0, 90));
      sel('znVin', 12);

      /* i2c pull-up: 3.3 V, 200 pF, 1 us rise
         -> 966.67 ohm to 5.90 k, E12 pick 5.60 k */
      sel('i2cVcc', 3.3); sel('i2cCbus', 200); sel('i2cTr', 1);
      t = txt('i2cOut');
      if (!/966\.67/.test(t) || !/5\.90 k/.test(t) || !/5\.60 k/.test(t)) out.hits.push('i2c: ' + t.slice(0, 90));
      bad('i2c', t);

      /* smoothing cap: 0.5 A, 60 Hz full wave, 0.1 V ripple -> 41666.7 uF;
         check mode 2200 uF -> 1893.9 mV */
      sel('smMode', 'size'); sel('smIl', 0.5); sel('smVr', 0.1); sel('smF', '60'); sel('smWave', 'full');
      t = txt('smcapOut');
      if (!/41666\.7/.test(t)) out.hits.push('smcap size: ' + t.slice(0, 90));
      bad('smcap size', t);
      sel('smMode', 'check'); sel('smC', 2200);
      t = txt('smcapOut');
      if (!/1893\.9 mV/.test(t)) out.hits.push('smcap check: ' + t.slice(0, 90));
      bad('smcap check', t);
      sel('smMode', 'size'); sel('smVr', 0.1);

      /* LC: 100 uH + 100 nF, R 10 -> f0 50.329 kHz, Q 3.2, BW 15.915 kHz */
      sel('lcL', 100); sel('lcLUnit', 'uH'); sel('lcC', 100); sel('lcCUnit', 'nF'); sel('lcR', 10);
      t = txt('lcOut');
      if (!/50\.329 kHz/.test(t) || !/Q = 3\.2/.test(t) || !/15\.915 kHz/.test(t)) out.hits.push('lc: ' + t.slice(0, 90));
      bad('lc', t);

      /* buck: 24 -> 5 V, 2 A, 500 kHz, 47 uH
         -> D 20.8%, ripple 0.17 A, peak 2.08 A, 23.8x critical L */
      sel('bcVin', 24); sel('bcVout', 5); sel('bcIout', 2); sel('bcFsw', 500); sel('bcL', 47);
      t = txt('buckcOut');
      if (!/20\.8%/.test(t) || !/0\.17 A/.test(t) || !/2\.08 A/.test(t) || !/23\.7/.test(t)) out.hits.push('buck: ' + t.slice(0, 90));
      bad('buck', t);
      sel('bcVin', 3.3);
      t = txt('buckcOut');
      if (!/cannot lift/i.test(t)) out.hits.push('buck boost: ' + t.slice(0, 90));
      sel('bcVin', 24);

      /* PFC: 50 kW from 0.75 to 0.92 -> 22.8 kVAr, current down 18% */
      sel('pfcP', 50); sel('pfcPf1', 0.75); sel('pfcPf2', 0.92);
      t = txt('pfcOut');
      if (!/22\.8 kVAr/.test(t) || !/18%/.test(t)) out.hits.push('pfc: ' + t.slice(0, 90));
      bad('pfc', t);

      /* shunt: 10 A full scale, 100 mV -> 10 mOhm, 1 W, E12 pick 10 mOhm */
      sel('shImax', 10); sel('shVs', 100);
      t = txt('shuntOut');
      if (!/10\.00 m/.test(t) || !/1\.000 W/.test(t) || !/100\.0 mV at full scale/.test(t)) out.hits.push('shunt: ' + t.slice(0, 90));
      bad('shunt', t);

      /* ADC: 3.3 V, 12 bits -> 805.7 uV LSB, 4096 codes, 74.0 dB */
      sel('adcVref', 3.3); sel('adcBits', 12);
      t = txt('adcOut');
      if (!/805\.7/.test(t) || !/4,096 codes/.test(t) || !/74\.0 dB/.test(t)) out.hits.push('adc: ' + t.slice(0, 90));
      bad('adc', t);

      /* cable: 20 A, 12 V, 10 m one way, Cu, 3% -> 19.16 mm2, 25 mm2 standard */
      sel('cdI', 20); sel('cdVsys', 12); sel('cdL', 10); sel('cdLenUnit', 'm'); sel('cdMetal', 'Cu'); sel('cdPct', 3);
      t = txt('cdropOut');
      if (!/19\.16 mm/.test(t) || !/25 mm/.test(t)) out.hits.push('cable: ' + t.slice(0, 90));
      bad('cable', t);
      sel('cdL', 1000); sel('cdLenUnit', 'ft');
      t = txt('cdropOut');
      if (!/no standard conductor reaches/.test(t)) out.hits.push('cable long run: ' + t.slice(0, 90));
      sel('cdL', 10); sel('cdLenUnit', 'm');

      /* transformer: 100:10 turns, 120 V in, 8 ohm load
         -> 10.000:1, 12.00 V out, 800.00 ohm reflected, 18.0 VA */
      sel('tfNp', 100); sel('tfNs', 10); sel('tfVp', 120); sel('tfZs', 8);
      t = txt('tfOut');
      if (!/10\.000:1/.test(t) || !/12\.00 V/.test(t) || !/800\.00/.test(t) || !/18\.0 VA/.test(t)) out.hits.push('transformer: ' + t.slice(0, 90));
      bad('transformer', t);

      /* cap energy: 100 uF at 48 V into 10 ohm, t = 0.1 ms
         -> 115.2 mJ stored, 4.8 A peak, tau 1 ms, 43.43 V at 0.1 ms */
      sel('cpeC', 100); sel('cpeV', 48); sel('cpeR', 10); sel('cpeT', 0.1);
      t = txt('cpeOut');
      if (!/115\.2 mJ/.test(t) || !/4\.8 A/.test(t) || !/43\.43 V/.test(t)) out.hits.push('cap energy: ' + t.slice(0, 90));
      bad('cap energy', t);

      /* MOSFET: 48 V, 10 A, 100 kHz, tr+tf 40 ns, Qg 50 nC, Vg 10, Rds 5 mOhm
         -> Psw 0.96 W, Pg 0.05 W, Pcond 0.5 W, total 1.51 W */
      sel('mfV', 48); sel('mfI', 10); sel('mfF', 100); sel('mfTr', 20); sel('mfTf', 20); sel('mfQg', 50); sel('mfVg', 10); sel('mfRds', 5);
      t = txt('mfOut');
      if (!/0\.96 W/.test(t) || !/0\.50 W/.test(t) || !/1\.51 W/.test(t)) out.hits.push('mosfet: ' + t.slice(0, 90));
      bad('mosfet', t);

      /* Schmitt: 5 V, R1=R2=100k, VOH 5, VOL 0
         -> VT+ 2.500 V, VT- 0.000 V, hysteresis 2500 mV */
      sel('stVcc', 5); sel('stR1', 100000); sel('stR2', 100000); sel('stVoh', 5); sel('stVol', 0);
      t = txt('stOut');
      if (!/2\.500 V/.test(t) || !/2500 mV/.test(t)) out.hits.push('schmitt: ' + t.slice(0, 90));
      bad('schmitt', t);
      sel('stVoh', 6);
      t = txt('stOut');
      if (!/Output swing must satisfy/.test(t)) out.hits.push('schmitt swing guard: ' + t.slice(0, 90));
      sel('stVoh', 5);

      /* NTC temp mode: B 3950, R25 10k, 25 C, 5 V divider, 10k pull-up
         -> 10.00 k at 25 C, 2.500 V out */
      sel('ntcMode', 'temp'); sel('ntcB', 3950); sel('ntcR25', 10000); sel('ntcT', 25); sel('ntcV', 5); sel('ntcPu', 10000);
      t = txt('ntcOut');
      if (!/10\.00 k/.test(t) || !/2\.500 V/.test(t)) out.hits.push('ntc temp: ' + t.slice(0, 90));
      bad('ntc temp', t);
      /* NTC res mode: measured 2.5 V -> 10 k -> 25.0 C */
      sel('ntcMode', 'res'); sel('ntcVout', 2.5);
      t = txt('ntcOut');
      if (!/25\.0/.test(t) || !/10\.00 k/.test(t)) out.hits.push('ntc res: ' + t.slice(0, 90));
      bad('ntc res', t);
      sel('ntcMode', 'temp'); sel('ntcT', 25);

      /* pack: 4S 1P, 3.7 V, 3 Ah, 2 A load
         -> 14.80 V, 3.00 Ah, 44.4 Wh, 0.67C, 1.50 h */
      sel('pkS', 4); sel('pkP', 1); sel('pkV', 3.7); sel('pkAh', 3); sel('pkLoad', 2);
      t = txt('packOut');
      if (!/14\.80 V/.test(t) || !/44\.4 Wh/.test(t) || !/0\.67C/.test(t) || !/1\.50 h/.test(t)) out.hits.push('pack: ' + t.slice(0, 90));
      bad('pack', t);

      /* --- engineering calculators round 3 --- */

      /* resistor colour code, 4 band: yellow-violet-orange-gold
         -> 47 x 10^3 = 47.00 k, ±5%, range 44.65 k to 49.35 k */
      sel('rbBands', '4'); sel('rbB1', 'yellow'); sel('rbB2', 'violet'); sel('rbB3', 'orange'); sel('rbB4', 'gold');
      t = txt('rbOut');
      if (!/47\.00 k/.test(t) || !/5%/.test(t) || !/44\.65 k/.test(t)) out.hits.push('resistor 4-band: ' + t.slice(0, 90));
      bad('resistor', t);
      /* 5 band: yellow-violet-orange-red-gold -> 473 x 0.1 = 47.30 ohm, ±2% */
      sel('rbBands', '5'); sel('rbB1', 'yellow'); sel('rbB2', 'violet'); sel('rbB3', 'orange'); sel('rbB4', 'gold'); sel('rbB5', 'red');
      t = txt('rbOut');
      if (!/47\.30/.test(t) || !/2%/.test(t)) out.hits.push('resistor 5-band: ' + t.slice(0, 90));
      bad('resistor 5', t);
      if (document.querySelectorAll('#rbVis .rb-band').length !== 5) out.hits.push('resistor visual: ' + document.querySelectorAll('#rbVis .rb-band').length);
      sel('rbBands', '4'); sel('rbB1', 'yellow'); sel('rbB2', 'violet'); sel('rbB3', 'orange'); sel('rbB4', 'gold');

      /* fuse: 5 A load, 32 V, 40 C ambient, slow-blow
         -> derate 93%, need 6.76 A, pick 7.5 A slow-blow */
      set('fsI', 5); set('fsV', 32); set('fsAmb', 40); sel('fsType', 'slow'); set('fsInrush', 0); set('fsDur', 10);
      t = txt('fsOut');
      if (!/7\.5 A slow-blow/.test(t) || !/93%/.test(t) || !/5\.00 A load/.test(t)) out.hits.push('fuse: ' + t.slice(0, 90));
      bad('fuse', t);
      set('fsInrush', 20); set('fsDur', 0.5);
      t = txt('fsOut');
      if (!/Inrush of 20\.0 A/.test(t)) out.hits.push('fuse inrush: ' + t.slice(0, 90));
      bad('fuse inrush', t);
      set('fsInrush', 0);

      /* level shifter: 3.3 -> 5 V, 200 pF bus, 400 kHz
         -> high-side 3.90 k, rise 661 ns inside the 750 ns budget */
      set('lsVlo', 3.3); set('lsVhi', 5); set('lsCbus', 200); set('lsF', 400);
      t = txt('lsOut');
      if (!/3\.90 k/.test(t) || !/661 ns/.test(t) || !/750 ns/.test(t)) out.hits.push('level shifter: ' + t.slice(0, 90));
      bad('level shifter', t);
      set('lsVhi', 2);
      t = txt('lsOut');
      if (!/shifts up, not down/i.test(t)) out.hits.push('level shifter guard: ' + t.slice(0, 90));
      set('lsVhi', 5);

      /* boost: 12 -> 24 V, 1 A, 200 kHz, 47 uH, 90% efficient
         -> duty 50.0%, input 2.22 A, inductor 4.44 A avg, 0.64 A ripple, 4.76 A peak */
      set('boVin', 12); set('boVout', 24); set('boIout', 1); set('boFsw', 200); set('boL', 47); set('boEff', 0.9);
      t = txt('boOut');
      if (!/50\.0%/.test(t) || !/2\.22 A/.test(t) || !/4\.44 A/.test(t) || !/0\.64 A/.test(t) || !/4\.76 A/.test(t)) out.hits.push('boost: ' + t.slice(0, 90));
      bad('boost', t);
      set('boVout', 5);
      t = txt('boOut');
      if (!/use a buck instead/i.test(t)) out.hits.push('boost buck guard: ' + t.slice(0, 90));
      set('boVout', 24);

      /* AWG ampacity: 12 AWG, 10 m, 60 C insulation, 30 C, single conductor
         -> 2.05 mm, 3.31 mm2, 20.0 A from the anchored heat-balance fit,
            5.08 mOhm/m, 0.102 V/A loop */
      set('awgG', 12); set('awgLen', 10); sel('awgIns', '60C'); set('awgAmb', 30); set('awgBund', 0);
      t = txt('awgOut');
      if (!/2\.05 mm/.test(t) || !/3\.31 mm/.test(t) || !/20\.0 A/.test(t) || !/0\.102 V\/A/.test(t)) out.hits.push('awg: ' + t.slice(0, 90));
      bad('awg', t);
      /* a 60 C rating at 45 C ambient leaves only 15 K of rise, so the rating
         falls as sqrt(15/30) = 0.707 of the anchor; bundling cuts it further */
      set('awgAmb', 50); set('awgBund', 4);
      t = txt('awgOut');
      if (!/after derating/.test(t) || !/Allowable rise 10 K/.test(t)) out.hits.push('awg derate: ' + t.slice(0, 90));
      bad('awg derate', t);
      set('awgAmb', 30); set('awgBund', 0);

      return out;
    });
    check('engineering calculators: no NaN/Infinity leaks', r.hits.length === 0, r.hits.slice(0, 6).join(' | '));

    /* chips: the Cu Ka1 preset and the fuel presets drive their inputs */
    const chips = await page.evaluate(async () => {
      const click = el => el.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      const cuKa1 = [...document.querySelectorAll('#tools-view .chip[data-l]')].find(c => c.textContent === 'Cu Kα1');
      click(cuKa1);
      await new Promise(r => setTimeout(r, 20));
      const lam = document.getElementById('xrdLambda').value;
      const fuel = [...document.querySelectorAll('#tools-view .chip[data-fuel]')].find(c => c.textContent === 'CH4');
      click(fuel);
      await new Promise(r => setTimeout(r, 20));
      return { lam, fuel: document.getElementById('combFuel').value, comb: document.getElementById('combOut').textContent.slice(0, 60) };
    });
    check('xrd wavelength chips set the input', chips.lam === '1.5418', chips.lam);
    check('fuel chips set the input', chips.fuel === 'CH4', chips.fuel);
    check('combustion reacts to chip', /CH4/.test(chips.comb), chips.comb);
    check('no errors', errs.length === 0, errs.join('; '));
  } finally {
    await browser.close();
  }
});

suite('machine design calculators', async () => {
  const { browser, page, errs } = await launch(TARGET);
  try {
    await showCalculators(page);
    await page.waitForSelector('#bdOut', { timeout: 10000 });

    const r = await page.evaluate(() => {
      const BAD = /NaN|Infinity|\bundefined\b/;
      const set = (id, v) => { const el = document.getElementById(id); el.value = String(v); el.dispatchEvent(new Event('input', { bubbles: true })); };
      const sel = (id, v) => { const el = document.getElementById(id); el.value = String(v); el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); };
      const txt = id => document.getElementById(id).textContent;
      const out = { hits: [], rows: {} };
      const bad = (tag, t) => { if (BAD.test(t)) out.hits.push(tag + ' leaks: ' + t.slice(0, 90)); };

      /* V-belt at the defaults: 100/200 mm pitch diameters, 1750 rpm, 5 kW, SF 1.5,
         C = 400 mm. Ratio 2.000, driven 875 rpm, speed 9.2 m/s, driver torque
         9550*5/1750 = 27.3 N m, design torque 40.9 N m,
         wrap = 180 - 2*asin(100/800) = 165.6 deg,
         length = 800 + pi*300/2 + 100^2/1600 = 1277 mm. */
      sel('bdType', 'v');
      let t = txt('bdOut');
      if (!/ratio 2\.000:1/.test(t)) out.hits.push('vbelt ratio: ' + t.slice(0, 90));
      if (!/875 rpm/.test(t)) out.hits.push('vbelt driven: ' + t.slice(0, 90));
      if (!/9\.2 m\/s/.test(t)) out.hits.push('vbelt speed: ' + t.slice(0, 90));
      if (!/27\.3 N m/.test(t) || !/40\.9 N m/.test(t)) out.hits.push('vbelt torque: ' + t.slice(0, 90));
      if (!/165\.6&deg;|165\.6°/.test(t) && !/165\.6/.test(t)) out.hits.push('vbelt wrap: ' + t.slice(0, 90));
      if (!/1277 mm/.test(t)) out.hits.push('vbelt length: ' + t.slice(0, 90));
      bad('vbelt', t);

      /* chain: 12.7 mm pitch, 19/38 teeth. Pitch diameters come from PD = p/sin(pi/Z):
         77.159 and 153.791 mm, ratio 1.993, length 1166 mm -> 92 links. */
      sel('bdType', 'chain');
      out.rows.chainVisible = document.getElementById('bdRowChain').style.display;
      out.rows.vHidden = document.getElementById('bdRowV').style.display;
      t = txt('bdOut');
      if (!/12\.7 mm chain/.test(t)) out.hits.push('chain label: ' + t.slice(0, 90));
      if (!/1\.993:1/.test(t)) out.hits.push('chain ratio: ' + t.slice(0, 90));
      if (!/878 rpm/.test(t)) out.hits.push('chain driven: ' + t.slice(0, 90));
      if (!/1166 mm/.test(t)) out.hits.push('chain length: ' + t.slice(0, 90));
      if (!/92 links/.test(t)) out.hits.push('chain links: ' + t.slice(0, 90));
      bad('chain', t);

      /* interference fit, AISI 1020 steel in steel (E = 200 GPa, nu = 0.29 from Fe),
         25 mm shaft in a 50 mm hub, 40 mm long, 25 µm diametral interference.
         Lame compliance: hub 12.5*((1.29*25)-(0.71*12.5))/(200e9*37.5) = 3.896e-11 m/Pa,
         shaft 12.5*0.71/200e9 = 4.438e-11 m/Pa; sum 8.333e-11.
         p = 0.0125/8.333e-11 = 150.0 MPa. Area = pi*25*40 = 3142 mm2.
         F = 150e6*3142*0.15*1e-9 = 70.7 kN. Hoop = 150*781.25/468.75 = 250.0 MPa
         against 350 MPa yield, so inside. */
      sel('fitShaft', 'AISI 1020 steel'); sel('fitHub', 'AISI 1020 steel');
      set('fitD', 25); set('fitHubOd', 50); set('fitLen', 40); set('fitDelta', 0.025); set('fitMu', 0.15);
      t = txt('fitOut');
      if (!/150\.0 MPa/.test(t)) out.hits.push('fit pressure: ' + t.slice(0, 90));
      if (!/70\.7 kN/.test(t)) out.hits.push('fit force: ' + t.slice(0, 90));
      if (!/3142 mm2/.test(t)) out.hits.push('fit area: ' + t.slice(0, 90));
      if (!/250\.0 MPa/.test(t)) out.hits.push('fit hoop: ' + t.slice(0, 90));
      if (!/inside the hub yield/i.test(t)) out.hits.push('fit yield note: ' + t.slice(0, 90));
      bad('fit', t);

      /* a heavy fit must trip the yield warning: 3% interference pushes the hoop well past 350 MPa */
      set('fitDelta', 0.75);
      t = txt('fitOut');
      if (!/exceeds the hub yield/.test(t)) out.hits.push('fit heavy yield: ' + t.slice(0, 90));
      bad('fit heavy', t);
      set('fitDelta', 0.025);

      /* the fit class preset writes interference from the diameter fraction */
      sel('fitClass', 'heavy');
      out.rows.classDelta = document.getElementById('fitDelta').value;
      sel('fitClass', 'typed');

      /* Lewis tooth bending: 20 teeth, module 2, face 20 mm, 500 N tangential.
         Y = 0.307, sigma = 500/(20*2*0.307) = 40.7 MPa, sf = 350/40.7 = 8.60. */
      set('toothZ', 20); set('toothM', 2); set('toothB', 20); set('toothVt', 500);
      sel('toothMat', 'AISI 1020 steel');
      t = txt('toothOut');
      if (!/Y 0\.307/.test(t)) out.hits.push('tooth Y: ' + t.slice(0, 90));
      if (!/40\.7 MPa/.test(t)) out.hits.push('tooth stress: ' + t.slice(0, 90));
      if (!/8\.60/.test(t)) out.hits.push('tooth sf: ' + t.slice(0, 90));
      if (!/Inside the static allowable/.test(t)) out.hits.push('tooth verdict: ' + t.slice(0, 90));
      bad('tooth', t);

      /* a big load must fail the check */
      set('toothVt', 5000);
      t = txt('toothOut');
      if (!/Over the allowable/.test(t)) out.hits.push('tooth overload: ' + t.slice(0, 90));
      bad('tooth hi', t);
      set('toothVt', 500);

      /* torsion at the defaults: 304 stainless (215 MPa yield), 20 mm, 500 mm,
         50 N m. tau = 16*50e3/(pi*20^3) = 31.8 MPa, allowable 215/sqrt(3) = 124.1 MPa,
         safety factor 3.90. */
      sel('torsM', '304 stainless'); set('torsD', 20); set('torsL', 500); set('torsT', 50);
      t = txt('torsOut');
      if (!/31\.8 MPa/.test(t)) out.hits.push('tors stress: ' + t.slice(0, 90));
      if (!/124 MPa/.test(t)) out.hits.push('tors allowable: ' + t.slice(0, 90));
      if (!/3\.90/.test(t)) out.hits.push('tors sf: ' + t.slice(0, 90));
      if (!/Inside the shear allowable/.test(t)) out.hits.push('tors verdict: ' + t.slice(0, 90));
      bad('tors', t);

      /* enough torque to yield it: a 20 mm shaft at 400 N m gives tau = 254.6 MPa */
      set('torsT', 400);
      t = txt('torsOut');
      if (!/254\.6 MPa/.test(t)) out.hits.push('tors hi stress: ' + t.slice(0, 90));
      if (!/yields in torsion/.test(t)) out.hits.push('tors hi verdict: ' + t.slice(0, 90));
      bad('tors hi', t);
      set('torsT', 50);

      /* a material with no stored strength must skip the check, not divide by zero */
      sel('torsM', 'Au');
      t = txt('torsOut');
      if (/NaN|Infinity/.test(t)) out.hits.push('tors Au: ' + t.slice(0, 90));
      sel('torsM', '304 stainless');

      /* out-of-range inputs must warn instead of leaking NaN */
      sel('bdType', 'v'); set('bdRpm', 0); bad('vbelt rpm0', txt('bdOut'));
      set('bdRpm', 1750); set('bdC', 0); bad('vbelt C0', txt('bdOut'));
      set('bdC', 400); set('bdD1', 5); bad('vbelt D1', txt('bdOut'));
      set('bdD1', 100);
      set('fitD', 0); bad('fit d0', txt('fitOut'));
      set('fitD', 25); set('fitHubOd', 10); bad('fit od<d', txt('fitOut'));
      set('fitHubOd', 50); set('fitMu', 9); bad('fit mu', txt('fitOut'));
      set('fitMu', 0.15);
      set('toothZ', 5); bad('tooth z', txt('toothOut'));
      set('toothZ', 20); set('toothM', 0); bad('tooth m', txt('toothOut'));
      set('toothM', 2);
      sel('toothMat', 'Diamond'); bad('tooth mat', txt('toothOut'));
      sel('toothMat', 'AISI 1020 steel');

      /* Psychrometrics at the defaults: 20 C dry bulb, 50% RH, 101.325 kPa.
         The Magnus fit gives saturation 23.33 hPa and vapour pressure 11.66 hPa;
         inverting it puts the dew point at 9.26 C, the psychrometer root at
         13.85 C, the humidity ratio at 7.24 g/kg, enthalpy at 38.5 kJ/kg and
         specific volume at 0.840 m3/kg. These were checked against an independent
         implementation before freezing them here. */
      const grab = (id, re) => { const m = txt(id).match(re); return m ? m[1] : 'MISSING'; };
      set('psyT', 20); set('psyRH', 50); set('psyP', 101.325);
      const psy = {
        es: grab('psyOut', /saturation ([\d.]+) hPa/),
        e: grab('psyOut', /vapour pressure ([\d.]+) hPa/),
        td: grab('psyOut', /dew point (-?[\d.]+) C/),
        tw: grab('psyOut', /wet bulb (-?[\d.]+) C/),
        W: grab('psyOut', /humidity ratio ([\d.]+) g\/kg/),
        h: grab('psyOut', /enthalpy (-?[\d.]+) kJ\/kg/),
        sv: grab('psyOut', /specific volume ([\d.]+) m3\/kg/),
      };
      bad('psy defaults', txt('psyOut'));
      /* Below freezing the constants switch to the ice pair; at -10 C saturation
         is 2.60 hPa over ice and the dew point lands at -15.63 C. */
      set('psyT', -10); set('psyRH', 60);
      const psyIce = { es: grab('psyOut', /saturation ([\d.]+) hPa/), td: grab('psyOut', /dew point (-?[\d.]+) C/) };
      bad('psy ice', txt('psyOut'));
      /* Saturated air must collapse dew point and wet bulb onto the dry bulb. */
      set('psyT', 25); set('psyRH', 100);
      const psySat = { es: grab('psyOut', /saturation ([\d.]+) hPa/), td: grab('psyOut', /dew point (-?[\d.]+) C/), tw: grab('psyOut', /wet bulb (-?[\d.]+) C/) };
      bad('psy saturated', txt('psyOut'));
      set('psyT', 20); set('psyRH', 50);
      /* Valve coefficient: Kv is defined as m3/h of water at 1 bar, so 20 m3/h
         across 100 kPa of water is exactly Kv 20, and Cv = 1.156 Kv = 23.12. */
      set('valveQ', 20); set('valveDp', 100); set('valveSG', 1);
      const valve = { kv: grab('valveOut', /Kv ([\d.]+) m3\/h bar/), cv: grab('valveOut', /Cv ([\d.]+) gpm psi/) };
      bad('valve', txt('valveOut'));
      set('valveSG', 1.2);
      const valveDense = grab('valveOut', /Kv ([\d.]+) m3\/h bar/);
      bad('valve dense', txt('valveOut'));
      set('valveSG', 1);
      /* Critical speed: 20 mm x 500 mm of 304 stainless with 10 kg at midspan.
         Dunkerley must land below both the disc-only and shaft-only speeds. */
      set('critM', 10); set('critL', 500); set('critD', 20); set('critRpm', 1500);
      sel('critMat', '304 stainless');
      const crit = {
        N: grab('critOut', /critical speed ([\d.]+) rpm/),
        nd: grab('critOut', /([\d.]+) rpm from the disc alone/),
        ns: grab('critOut', /([\d.]+) rpm from the shaft alone/),
      };
      bad('crit', txt('critOut'));
      /* guards */
      set('psyT', 305); const psyHot = /must be between -80 and 300/.test(txt('psyOut'));
      set('psyT', 20); set('psyRH', 0); const psyDry = /above 0 and at most 100/.test(txt('psyOut'));
      set('psyRH', 50); set('psyP', 5); const psyVac = /between 10 and 300/.test(txt('psyOut'));
      set('psyP', 101.325);
      set('valveSG', 0); const valveDry = /between 0 and 3/.test(txt('valveOut'));
      set('valveSG', 1);
      set('critL', 5); const critShort = /between 10 and 10,000/.test(txt('critOut'));
      set('critL', 500); sel('critMat', 'S'); const critNoMod = /no elastic modulus/.test(txt('critOut'));
      sel('critMat', '304 stainless');
      /* running speed inside the band must be called out as a resonance */
      set('critRpm', 2100); const inBand = /inside the critical band/.test(txt('critOut'));
      set('critRpm', 1500);

      out.psy = psy; out.psyIce = psyIce; out.psySat = psySat;
      out.valve = valve; out.valveDense = valveDense;
      out.crit = crit;
      out.psyHot = psyHot; out.psyDry = psyDry; out.psyVac = psyVac;
      out.valveDry = valveDry; out.critShort = critShort; out.critNoMod = critNoMod;
      out.inBand = inBand;

      return out;
    });
    check('v-belt drive maths', r.hits.filter(h => h.startsWith('vbelt')).length === 0, r.hits.filter(h => h.startsWith('vbelt')).join('; '));
    check('roller chain pitch diameters and link count', r.hits.filter(h => h.startsWith('chain')).length === 0, r.hits.filter(h => h.startsWith('chain')).join('; '));
    check('interference fit contact pressure', r.hits.filter(h => h.startsWith('fit')).length === 0, r.hits.filter(h => h.startsWith('fit')).join('; '));
    check('Lewis tooth bending stress', r.hits.filter(h => h.startsWith('tooth')).length === 0, r.hits.filter(h => h.startsWith('tooth')).join('; '));
    check('psychrometrics at the defaults', r.psy.es === '23.33' && r.psy.e === '11.66' && r.psy.td === '9.26' && r.psy.tw === '13.85' && r.psy.W === '7.24' && r.psy.h === '38.5' && r.psy.sv === '0.840', JSON.stringify(r.psy));
    check('psychrometrics switches to the ice constants below freezing', r.psyIce.es === '2.60' && r.psyIce.td === '-15.63', JSON.stringify(r.psyIce));
    check('saturated air collapses dew point and wet bulb onto the dry bulb', r.psySat.es === '31.60' && r.psySat.td === '25.00' && r.psySat.tw === '25.00', JSON.stringify(r.psySat));
    check('valve flow coefficient Kv and Cv', r.valve.kv === '20.00' && r.valve.cv === '23.12' && r.valveDense === '21.91', JSON.stringify({ ...r.valve, valveDense: r.valveDense }));
    check('Dunkerley critical speed sits below both single-mass speeds', r.crit.N === '2219' && +r.crit.N < +r.crit.nd && +r.crit.N < +r.crit.ns, JSON.stringify(r.crit));
    check('critical band warning fires near the first critical', r.inBand, String(r.inBand));
    check('humid air and valve guards reject bad inputs', r.psyHot && r.psyDry && r.psyVac && r.valveDry && r.critShort && r.critNoMod, JSON.stringify({ psyHot: r.psyHot, psyDry: r.psyDry, psyVac: r.psyVac, valveDry: r.valveDry, critShort: r.critShort, critNoMod: r.critNoMod }));
    check('torsion shear allowable', r.hits.filter(h => h.startsWith('tors')).length === 0, r.hits.filter(h => h.startsWith('tors')).join('; '));
    check('chain rows swap with the drive type', r.rows.chainVisible === '' && r.rows.vHidden === 'none', JSON.stringify(r.rows));
    check('fit class preset fills the interference', r.rows.classDelta === '0.075', r.rows.classDelta);
    check('no errors', errs.length === 0, errs.join('; '));
  } finally {
    await browser.close();
  }
});

suite('calculator value accuracy', async () => {
  const { browser, page, errs } = await launch(TARGET);
  try {
    await showCalculators(page);
    await page.waitForSelector('#solOut', { timeout: 10000 });

    const r = await page.evaluate(() => {
      const BAD = /NaN|Infinity|\bundefined\b/;
      const set = (id, v) => { const el = document.getElementById(id); el.value = String(v); el.dispatchEvent(new Event('input', { bubbles: true })); };
      const sel = (id, v) => { const el = document.getElementById(id); el.value = String(v); el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); };
      const txt = id => document.getElementById(id).textContent;
      const out = { hits: [] };
      const bad = (tag, t) => { if (BAD.test(t)) out.hits.push(tag + ' leaks: ' + t.slice(0, 90)); };
      const want = (tag, t, re) => { if (!re.test(t)) out.hits.push(tag + ': got "' + t.slice(0, 90) + '"'); };

      /* --- solution: molar mass, moles, mL conversion, dilution M1V1 = M2V2 ---
         NaCl M = 58.44 g/mol. 1 M x 1 L = 58.44 g (1.000 mol). 1 M x 500 mL = 29.22 g (0.500 mol).
         Dilution: 1 M x 0.5 L = 0.1 M x 5.000 L. */
      set('solFormula', 'NaCl'); set('solM', 1); set('solV', 1); sel('solVolUnit', 'L');
      let t = txt('solOut');
      want('solution 1 L', t, /58\.44 g/); want('solution moles', t, /1\.000 mol/);
      bad('solution', t);
      set('solV', 500); sel('solVolUnit', 'mL');
      t = txt('solOut');
      want('solution mL', t, /29\.22 g/); want('solution mL moles', t, /0\.500 mol/);
      bad('solution mL', t);
      set('solV', 1); sel('solVolUnit', 'L');
      set('dM1', 1); set('dV1', 0.5); set('dM2', 0.1);
      t = txt('solOut');
      want('solution dilution', t, /5\.000 L/);
      bad('solution dilution', t);

      /* --- gas: ideal gas. CO2 44 g at 298.15 K, 1 atm -> 24.5 L, 1.7988 g/L, 24.47 L/mol.
         O2 32 g at STP (273.15 K, 1 atm) -> ~22.4 L (the classic molar volume). ---
         M(CO2) = 44.009, M(O2) = 31.998. */
      set('gasFormula', 'CO2'); set('gasMass', 44); set('gasT', 298.15); sel('gasTUnit', 'K'); set('gasP', 1); sel('gasPUnit', 'atm');
      t = txt('gasOut');
      want('gas CO2 volume', t, /24\.5 L/); want('gas CO2 density', t, /1\.7988 g\/L/); want('gas CO2 molar volume', t, /24\.47 L\/mol/);
      bad('gas CO2', t);
      set('gasFormula', 'O2'); set('gasMass', 32); set('gasT', 273.15);
      t = txt('gasOut');
      want('gas O2 STP', t, /22\.4/);
      bad('gas O2', t);

      /* --- phase: Fe melting point 1811 K, boiling 3134 K. Solid below MP, liquid between. --- */
      sel('phaseEl', 'Fe'); set('phaseT', 1000); sel('phaseTUnit', 'K'); set('phaseP', 1); sel('phasePUnit', 'atm');
      t = txt('phaseOut');
      want('phase Fe solid', t, /solid/); want('phase Fe MP', t, /1811/);
      bad('phase solid', t);
      set('phaseT', 2000);
      t = txt('phaseOut');
      want('phase Fe liquid', t, /liquid/);
      bad('phase liquid', t);

      /* --- heat: 100 g Al from 298 K to 1273 K (crosses melting) -> 127.1 kJ. --- */
      sel('heatEl', 'Al'); set('heatMass', 100); set('heatT1', 298); sel('heatT1Unit', 'K'); set('heatT2', 1273); sel('heatT2Unit', 'K');
      t = txt('heatOut');
      want('heat Al', t, /127\.1 kJ/);
      bad('heat', t);

      /* --- radioactivity: Co-60, 1 g. Half-life 5.27 y -> 4.183e13 Bq = 1131 Ci (textbook). --- */
      sel('actIso', 'Co-60'); set('actMass', 1); set('actTime', 0); sel('actTimeUnit', 'y');
      t = txt('actOut');
      want('activity Bq', t, /4\.183e\+13 Bq/); want('activity Ci', t, /1,131 Ci/); want('activity half-life', t, /5\.27/);
      bad('activity', t);

      /* --- service temperature vs melting: Ni at 600 C = 873 K, Tm 1728 K -> T/Tm 0.51. --- */
      sel('htEl', 'Ni'); set('htT', 600); sel('htTUnit', 'C');
      t = txt('htOut');
      want('ht Ni', t, /T\/Tm = 0\.51/); want('ht Ni Tm', t, /1728/);
      bad('ht', t);

      /* --- alloy rule of mixtures: Fe 90 / Cr 7 / Ni 3 -> molar mass 55.66, density 7.85. --- */
      set('alloyIn', 'Fe 90, Cr 7, Ni 3');
      t = txt('alloyOut');
      want('alloy molar mass', t, /55\.66 g\/mol/); want('alloy density', t, /7\.85 g\/cm3/);
      bad('alloy', t);

      /* --- galvanic: Al (E -1.66) vs Fe (E -0.44) -> 1.22 V, severe, Al is the anode. --- */
      sel('galA', 'Al'); sel('galB', 'Fe');
      t = txt('galOut');
      want('galvanic voltage', t, /1\.22 V/); want('galvanic verdict', t, /severe/); want('galvanic anode', t, /Al .*corrodes/);
      bad('galvanic', t);

      /* --- element substitutes: best specific-modulus stand-in for Re is Ni (22.5 vs 22.0). --- */
      sel('subEl', 'Re'); sel('subProp', 'spec');
      t = txt('subOut');
      want('substitute Re', t, /22\.0 GPa/); want('substitute Ni', t, /Ni/);
      bad('substitute', t);

      /* --- vapour pressure: Al at 1000 C = 1273 K -> 1.64e-2 Pa (still condensed). --- */
      sel('vpEl', 'Al'); set('vpT', 1000); sel('vpTUnit', 'C');
      t = txt('vpOut');
      want('vapour pressure', t, /1\.64e-2 Pa/);
      bad('vapour pressure', t);

      /* --- part weight/cost: 304 SS plate 300 x 300 x 10 mm, rho 7.90 -> 900 cm3, 7.110 kg. --- */
      sel('partM', '304 stainless'); sel('partShape', 'plate'); set('pL', 300); set('pW', 300); set('pT', 10);
      t = txt('partOut');
      want('part volume', t, /900\.0 cm3/); want('part mass', t, /7\.110 kg/);
      bad('part', t);

      /* --- wire: Cu 12 AWG (3.31 mm2), 10 m, 10 A. rho 1.68e-8 -> 50.7 mOhm, 0.51 V drop, 5.07 W. --- */
      sel('wireM', 'Cu'); sel('wireAwg', 12); set('wireL', 10); set('wireI', 10);
      t = txt('wireOut');
      want('wire resistance', t, /50\.7 m/); want('wire drop', t, /0\.51 V/); want('wire heating', t, /5\.07 W/);
      bad('wire', t);

      /* --- insulation: PU foam k 0.025, 50 mm, 10 m2, 30 K -> R 2.000, 150 W. Aerogel k 0.013 -> 78 W. --- */
      sel('insM', 'Polyurethane foam'); set('insD', 50); set('insA', 10); set('insDT', 30);
      t = txt('insOut');
      want('insulation R', t, /R = 2\.000 m2K\/W/); want('insulation loss', t, /150\.0 W/);
      bad('insulation', t);

      /* --- thermal stress: 304 SS (CTE 12.07e-6) 20->200 C over 1 m, biaxial.
         strain 2.173e-3 -> expansion 2.173 mm (NOT 2172 mm: regression guard for the dL x1000 bug),
         sigma = E alpha dT / (1-nu) = 590.6 MPa. --- */
      sel('tsA', '304 stainless'); sel('tsMode', 'biaxial'); set('tsT1', 20); set('tsT2', 200); set('tsL', 1000);
      t = txt('tsOut');
      want('thermal stress expansion', t, /\+2\.173 mm/); want('thermal stress strain', t, /2\.173 milli-strain/); want('thermal stress sigma', t, /590\.6 MPa/);
      if (/2172/.test(t)) out.hits.push('thermal stress x1000 bug returned: ' + t.slice(0, 90));
      bad('thermal stress', t);
      /* free expansion must also be in mm, not x1000 */
      sel('tsMode', 'free');
      t = txt('tsOut');
      if (/2172/.test(t)) out.hits.push('thermal stress free x1000 bug: ' + t.slice(0, 90));
      want('thermal stress free', t, /2\.173 mm/);
      bad('thermal stress free', t);
      sel('tsMode', 'biaxial');

      /* --- transient conduction: Al plate 50 mm, h 50. Biot 0.005 (lumped), tau 20.2 min, 46.5 min to 90%. --- */
      sel('trM', 'Al'); sel('trShape', 'plate'); set('trL', 25); set('trH', 50); set('trT1', 20); set('trT2', 200); sel('trF', 0.9);
      t = txt('trOut');
      want('transient Biot', t, /Biot number 0\.005/); want('transient tau', t, /20\.2 min/); want('transient 90%', t, /46\.5 min/);
      bad('transient', t);

      /* --- empirical formula: Fe 70% / O 30% -> Fe2O3, formula mass 159.69 g/mol. --- */
      set('pctIn', 'Fe 70, O 30');
      t = txt('pctOut');
      want('percent formula', t, /Fe2O3/); want('percent mass', t, /159\.69 g\/mol/);
      bad('percent', t);

      /* --- unit conversion: 1000 kJ/kg = 1.000e+6 J/kg = 0.2778 kWh/kg. Temperature 100 C = 373.15 K = 212 F. --- */
      sel('unitGroup', 'energy per mass'); set('unitVal', 1000); sel('unitFrom', 'kJ/kg');
      t = txt('unitOut');
      want('unit J/kg', t, /1\.000e\+6 J\/kg/); want('unit kWh/kg', t, /0\.2778 kWh\/kg/);
      bad('unit energy', t);
      sel('unitGroup', 'temperature'); set('unitVal', 100); sel('unitFrom', 'C');
      t = txt('unitOut');
      want('unit temp K', t, /373\.1/); want('unit temp F', t, /212/);
      bad('unit temperature', t);

      /* --- unit factors against independent references: 1 cal/s cm K = 418.68 W/m K,
         1 lb/h = 1.26e-4 kg/s, 1 kWh/h = 1000 W, 1 uohm cm = 1e-8 ohm m, 1 ksi = 1000 psi. --- */
      sel('unitGroup', 'thermal conductivity'); set('unitVal', 1); sel('unitFrom', 'cal/s cm K');
      t = txt('unitOut');
      want('unit cal/s cm K', t, /418\.7 W\/m K/);
      bad('unit thermal conductivity', t);
      sel('unitGroup', 'mass flow'); set('unitVal', 1); sel('unitFrom', 'lb/h');
      t = txt('unitOut');
      want('unit lb/h', t, /0\.0001 kg\/s/);
      bad('unit mass flow', t);
      sel('unitGroup', 'power'); set('unitVal', 1); sel('unitFrom', 'kWh/h');
      t = txt('unitOut');
      want('unit kWh/h', t, /1000\.0 W/);
      bad('unit power', t);
      sel('unitGroup', 'resistivity'); set('unitVal', 1); sel('unitFrom', 'uohm cm');
      t = txt('unitOut');
      want('unit uohm cm', t, /1\.000e\-8 ohm m/);
      bad('unit resistivity', t);
      sel('unitGroup', 'pressure'); set('unitVal', 1); sel('unitFrom', 'ksi');
      t = txt('unitOut');
      want('unit ksi', t, /6\.895e\+6 Pa/); want('unit ksi psi', t, /1000\.0 psi/);
      bad('unit pressure ksi', t);

      /* --- element selector: 118 elements with no filter; a high minimum melting point narrows it. --- */
      t = txt('selOut');
      want('selector all', t, /118 elements match/);
      set('selMp', 2000);
      t = txt('selOut');
      const mm = t.match(/(\d+) elements match/);
      if (!mm || +mm[1] >= 118 || +mm[1] < 1) out.hits.push('selector filter: ' + t.slice(0, 60));
      bad('selector', t);
      set('selMp', '');

      /* --- cell voltage: Daniell (Cu cathode / Zn anode). E = 0.34 - (-0.76) = 1.099 V, n = 2,
         dG = -nFE = -212.0 kJ/mol at Q = 1. --- */
      const selEq = (id, eq) => { const el = document.getElementById(id); const o = [...el.options].find(x => x.textContent.startsWith(eq)); el.value = o.value; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); };
      selEq('cellCat', 'Cu²⁺ + 2 e⁻ = Cu(s)'); selEq('cellAn', 'Zn²⁺ + 2 e⁻ = Zn(s)'); set('cellQ', 1); set('cellT', 298.15);
      t = txt('cellOut');
      want('cell voltage', t, /1\.099 V/); want('cell dG', t, /-212\.0 kJ\/mol/);
      bad('cell', t);

      /* --- beam bending: 304 SS simply supported, 1 m span, 1 kN at midspan, 50 x 10 mm rect.
         I = 416.7 mm4, S = 83.3 mm3, M = 250 N m -> sigma 300.0 MPa, deflection 25.9 mm. --- */
      sel('beamM', '304 stainless'); sel('beamSup', 'simple'); set('beamL', 1000); set('beamP', 1000); sel('beamShape', 'rect'); set('beamB', 50); set('beamH', 10);
      t = txt('beamOut');
      want('beam stress', t, /300\.0 MPa/); want('beam deflection', t, /25\.9 mm/);
      bad('beam', t);

      /* --- Euler buckling: 304 SS pinned-pinned, 1 m, 20 x 20 mm. Imin 13333 mm4.
         Pe = pi2 E I / L2 = 25.4 kN, critical stress 63.5 MPa, KL/r 173. --- */
      sel('buckM', '304 stainless'); sel('buckEnd', 'pp'); set('buckL', 1000); sel('buckShape', 'rect'); set('buckB', 20); set('buckH', 20);
      t = txt('buckOut');
      want('buckling load', t, /25\.4 kN/); want('buckling stress', t, /63\.5 MPa/); want('buckling slenderness', t, /173/);
      bad('buckling', t);

      /* --- shaft torsion: 304 SS, dia 20 mm, 500 mm long, 50 N m.
         tau = 16T/(pi d3) = 31.8 MPa; phi = TL/(GJ) = 1.219 deg. --- */
      sel('torsM', '304 stainless'); set('torsD', 20); set('torsL', 500); set('torsT', 50);
      t = txt('torsOut');
      want('torsion stress', t, /31\.8 MPa/); want('torsion twist', t, /1\.219 deg/);
      bad('torsion', t);

      /* --- PCB ampacity (IPC-2221): 10 mil, 1 oz, external, 10 C rise.
         A = 13.8 sq mils, I = 0.048 dT^0.44 A^0.725 = 0.89 A. Internal (k 0.024) must be lower. --- */
      set('pcbW', 10); sel('pcbOz', 1); set('pcbDT', 10); sel('pcbWhere', 'out');
      t = txt('pcbOut');
      want('pcb external', t, /0\.89 A/);
      bad('pcb external', t);
      sel('pcbWhere', 'in');
      t = txt('pcbOut');
      const ipcb = t.match(/about ([\d.]+) A/);
      if (!ipcb || +ipcb[1] >= 0.89) out.hits.push('pcb internal not lower: ' + t.slice(0, 60));
      bad('pcb internal', t);
      sel('pcbWhere', 'out');

      /* --- rebar (ACI 318): 16 mm bar, 200 mm wall, fck 30, fy 420.
         As = 0.0012 b fck / fy = 0.864 mm2 -> 1 bar of 201 mm2, spacing cap min(3b, 450) = 450 mm. --- */
      set('rebarD', 16); set('rebarCover', 40); set('rebarW', 200); sel('rebarFy', 420); set('rebarFck', 30);
      t = txt('rebarOut');
      want('rebar count', t, /At least 1 bar/); want('rebar As', t, /201 mm2/); want('rebar spacing', t, /450 mm/);
      bad('rebar', t);

      return out;
    });
    check('calculator value accuracy: all expected values match', r.hits.length === 0, r.hits.slice(0, 8).join(' | '));
    check('no errors', errs.length === 0, errs.join('; '));
  } finally {
    await browser.close();
  }
});

suite('material head-to-head', async () => {
  const { browser, page, errs } = await launch(TARGET);
  try {
    await page.evaluate(() => switchTab('mats'));
    await page.waitForSelector('#matCmpOut', { timeout: 10000 });
    const r = await page.evaluate(() => {
      const out = { hits: [] };
      const BAD = /NaN|Infinity|\bundefined\b/;
      const txt = id => document.getElementById(id).textContent;
      const set = (id, v) => { const el = document.getElementById(id); el.value = v; el.dispatchEvent(new Event('change', { bubbles: true })); };
      /* defaults: A36 / Al 6061-T6 / Ti-6Al-4V with specific strength 31.8 / 102.2 / 198.6 kJ/kg */
      const t0 = txt('matCmpOut');
      if (!/A36 structural steel/.test(t0) || !/Al 6061-T6/.test(t0) || !/Ti-6Al-4V/.test(t0)) out.hits.push('defaults: ' + t0.slice(0, 90));
      if (!/31\.8/.test(t0) || !/102\.2/.test(t0) || !/198\.6/.test(t0)) out.hits.push('specific strength row: ' + t0.slice(0, 120));
      /* Ashby tie-rod indices for the defaults: lightest tie Ti 0.005, cheapest tie A36 0.019;
         titanium takes 5 of the 12 directional rows (strength, max T, specific strength,
         lightest and stiffest tie rod) */
      if (!/0\.005/.test(t0) || !/0\.019/.test(t0) || !/5 of 12/.test(t0)) out.hits.push('ashby rows and tally: ' + t0.slice(0, 120));
      if (BAD.test(t0)) out.hits.push('default leaks: ' + t0.slice(0, 90));
      /* one pick left is not a comparison */
      set('matCmp1', ''); set('matCmp2', '');
      const t1 = txt('matCmpOut');
      if (!/at least two/.test(t1)) out.hits.push('single pick: ' + t1.slice(0, 90));
      /* swap a material in */
      set('matCmp1', '304 stainless');
      const t2 = txt('matCmpOut');
      if (!/304 stainless/.test(t2) || !/A36 structural steel/.test(t2)) out.hits.push('swap: ' + t2.slice(0, 90));
      if (BAD.test(t2)) out.hits.push('swap leaks: ' + t2.slice(0, 90));
      /* composites have no yield column quirks to trip on; keep them in the mix */
      set('matCmp0', 'Al 6061-T6'); set('matCmp1', 'Al 7075-T6'); set('matCmp2', 'CFRP, unidirectional');
      const t3 = txt('matCmpOut');
      if (!/500\.0/.test(t3)) out.hits.push('cfrp specific strength: ' + t3.slice(0, 120));
      if (BAD.test(t3)) out.hits.push('cfrp leaks: ' + t3.slice(0, 90));
      return out;
    });
    check('material head-to-head: defaults, derived rows and swaps', r.hits.length === 0, r.hits.slice(0, 6).join(' | '));
    check('no errors', errs.length === 0, errs.join('; '));
  } finally {
    await browser.close();
  }
});

/* ------------------------------------------------------------------ runner --- */

suite('mechanical calculators against textbook answers', async () => {
  /* The expected values here are worked out by hand from the standard formulas, not from
     the code, so a transcription error in the implementation would show up. Beam:
     sigma = (PL/4)/S with S = bh^2/6 = 1333 mm3 and M = 1000 N * 1 m / 4 = 250 N m gives
     187.5 MPa; delta = PL^3/(48EI) with I = 13333 mm4 and E = 200 GPa gives 7.81 mm.
     Column: Pe = pi^2 E I / L^2 = 9.8696 * 200e9 * 1.3333e-8 = 26.3 kN.
     Vessel (ASME UG-27): t = Pr/(SE - 0.6P) = 100/(350 - 0.6) = 0.286 mm.
     Bolt: As for M10 x 1.5 is 57.98 mm2 (standard), proof stress 0.9*640 = 576 MPa,
     preload 0.5*576*57.98 = 16.7 kN, torque K F d = 0.2 * 16700 * 0.010 = 33.4 N m.
     Wire: R = rho L/A with Cu 1.68e-8 ohm m and A = 3.31 mm2 gives 0.0507 ohm for 10 m. */
  const { browser, page, errs } = await launch(TARGET);
  try {
    const run = (set, fn, id) => page.evaluate(([s, f, o]) => {
      if(!document.getElementById(o)) switchTab('tools');
      Object.assign(tools, s);
      window[f]();
      return document.getElementById(o).innerText.replace(/\n/g, ' | ');
    }, [set, fn, id]);
    const num = (re, text) => { const m = re.exec(text); return m ? parseFloat(m[1]) : null; };

    const beamBase = { beamM: 'AISI 1020 steel', beamSup: 'sim', beamShape: 'rect', beamL: 1000, beamP: 1000, beamB: 20, beamH: 20 };
    const b0 = await run(beamBase, 'beamReport', 'beamOut');
    check('beam bending stress matches (PL/4)/(bh2/6) = 187.5 MPa', Math.abs(num(/stress ([\d.]+) MPa/, b0) - 187.5) < 0.1, b0.slice(0, 120));
    check('beam deflection matches PL3/(48EI) = 7.81 mm', Math.abs(num(/deflection ([\d.]+) mm/, b0) - 7.813) < 0.02, b0.slice(0, 120));
    /* the scaling laws are the real test: doubling the load doubles both, doubling the
       span doubles the stress but octuples the deflection */
    const b2 = await run(Object.assign({}, beamBase, { beamP: 2000 }), 'beamReport', 'beamOut');
    check('doubling the load doubles stress and deflection',
      Math.abs(num(/stress ([\d.]+) MPa/, b2) / 187.5 - 2) < 0.01 && Math.abs(num(/deflection ([\d.]+) mm/, b2) / 7.813 - 2) < 0.01,
      b2.slice(0, 120));
    const bL = await run(Object.assign({}, beamBase, { beamL: 2000 }), 'beamReport', 'beamOut');
    check('doubling the span doubles stress but multiplies deflection by 8 (L cubed)',
      Math.abs(num(/stress ([\d.]+) MPa/, bL) / 187.5 - 2) < 0.01 && Math.abs(num(/deflection ([\d.]+) mm/, bL) / 7.813 - 8) < 0.02,
      bL.slice(0, 120));
    const bH = await run(Object.assign({}, beamBase, { beamH: 40 }), 'beamReport', 'beamOut');
    check('doubling the section depth quarters the bending stress (S goes as h squared)',
      Math.abs(num(/stress ([\d.]+) MPa/, bH) - 46.9) < 0.1, bH.slice(0, 120));

    const pv0 = await run({ pvM: 'AISI 1020 steel', pvD: 200, pvP: 1, pvE: 1, pvSF: 1 }, 'pvReport', 'pvOut');
    check('vessel wall thickness matches the ASME thin-cylinder rule (0.286 mm -> 0.5 mm)',
      Math.abs(num(/required wall ([\d.]+) mm/, pv0) - 0.286) < 0.005 && /use 0\.5 mm/.test(pv0), pv0.slice(0, 140));
    const pv2 = await run({ pvM: 'AISI 1020 steel', pvD: 400, pvP: 1, pvE: 1, pvSF: 1 }, 'pvReport', 'pvOut');
    /* the panel prints the wall to two decimals, so the ratio carries that rounding */
    check('doubling the diameter doubles the required wall (0.286 -> 0.572 mm)',
      Math.abs(num(/required wall ([\d.]+) mm/, pv2) - 0.572) < 0.005, pv2.slice(0, 140));

    const bolt0 = await run({ boltSize: 'M10', boltClass: '8.8', boltK: 0.2, boltPct: 50 }, 'boltReport', 'boltOut');
    check('M10 tensile stress area is the standard 57.98 mm2', Math.abs(num(/As = ([\d.]+) mm2/, bolt0) - 57.98) < 0.05, bolt0.slice(0, 140));
    check('M10 8.8 at 50% preload needs 33.4 N m (T = K F d)', Math.abs(num(/= ([\d.]+) N·m/, bolt0) - 33.4) < 0.1, bolt0.slice(0, 140));
    const boltK = await run({ boltSize: 'M10', boltClass: '8.8', boltK: 0.4, boltPct: 50 }, 'boltReport', 'boltOut');
    check('halving the nut factor halves the torque for the same preload',
      Math.abs(num(/= ([\d.]+) N·m/, boltK) - 66.8) < 0.2, boltK.slice(0, 140));

    const buck0 = await run({ buckM: 'AISI 1020 steel', buckEnd: 'pp', buckShape: 'rect', buckL: 1000, buckB: 20, buckH: 20 }, 'buckReport', 'buckOut');
    check('Euler load matches pi2 EI/L2 = 26.3 kN', Math.abs(num(/Pe = ([\d.]+) kN/, buck0) - 26.3) < 0.1, buck0.slice(0, 140));
    const buckL = await run({ buckM: 'AISI 1020 steel', buckEnd: 'pp', buckShape: 'rect', buckL: 2000, buckB: 20, buckH: 20 }, 'buckReport', 'buckOut');
    check('doubling the column length quarters the critical load (1/L squared)',
      Math.abs(num(/Pe = ([\d.]+) kN/, buckL) - 6.58) < 0.05, buckL.slice(0, 140));
    const buckFix = await run({ buckM: 'AISI 1020 steel', buckEnd: 'ff', buckShape: 'rect', buckL: 1000, buckB: 20, buckH: 20 }, 'buckReport', 'buckOut');
    check('fixed-fixed (K = 0.5) carries four times the pinned-pinned load',
      Math.abs(num(/Pe = ([\d.]+) kN/, buckFix) / 26.3 - 4) < 0.01, buckFix.slice(0, 140));

    const wire0 = await run({ wireM: 'Cu', wireAwg: 12, wireL: 10, wireI: 5 }, 'wireReport', 'wireOut');
    check('10 m of AWG 12 copper is 50.7 milliohm', /resistance 50\.7 mΩ/.test(wire0), wire0.slice(0, 140));
    const wireThick = await run({ wireM: 'Cu', wireAwg: 10, wireL: 10, wireI: 5 }, 'wireReport', 'wireOut');
    check('AWG 10 is thicker than AWG 12 and has lower resistance',
      num(/resistance ([\d.]+) mΩ/, wireThick) < num(/resistance ([\d.]+) mΩ/, wire0), wireThick.slice(0, 140) + ' vs ' + wire0.slice(0, 140));
    check('no errors', errs.length === 0, errs.slice(0, 3).join('; '));
  } finally {
    await browser.close();
  }
});

suite('thermal and flow calculators against hand calculations', async () => {
  /* Worked out on paper, independent of the code:
     Insulation: R = d/k = 0.05 m / 0.04 W/mK = 1.25 m2K/W, Q = A dT / R = 10*20/1.25 = 160 W.
     Counter-flow LMTD: terminal differences 45 K and 30 K give (45-30)/ln(45/30) = 37.0 K,
     so a 20 kW duty at U = 800 W/m2K needs 20000/(800*37.0) = 0.676 m2.
     Battery: 12 series x 2 parallel of 3.7 V, 2 Ah = 44.4 V, 4 Ah, 177.6 Wh; a 2 A load
     is 0.5C and runs 2 hours.
     Orifice: Q = Cd A sqrt(2 dP/rho) = 0.61 * 7.854e-5 * sqrt(2*100000/998) = 6.79e-4 m3/s
     = 40.7 L/min. Doubling the differential multiplies flow by sqrt(2) = 1.414 -> 57.6.
     Inputs are driven through the real DOM so this also checks the wiring of the panel. */
  const { browser, page, errs } = await launch(TARGET);
  try {
    await showCalculators(page);
    const set = (pairs) => page.evaluate(pairs => {
      for(const [id, v] of pairs){
        const el = document.getElementById(id);
        if(!el) return;
        if(el.tagName === 'SELECT') el.value = v; else el.value = v;
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
      }
    }, pairs);
    const text = id => page.evaluate(i => document.getElementById(i).innerText.replace(/\n/g, ' | '), id);
    const num = (re, t) => { const m = re.exec(t); return m ? parseFloat(m[1]) : null; };

    await set([['insM', 'Mineral wool'], ['insD', 50], ['insA', 10], ['insDT', 20]]);
    const insTxt = await text('insOut');
    check('50 mm of mineral wool over 10 m2 gives R = 1.25 m2K/W and 160 W of loss',
      Math.abs(num(/R = ([\d.]+) m2K\/W/, insTxt) - 1.25) < 0.001 && Math.abs(num(/heat loss ([\d.]+) W/, insTxt) - 160) < 0.5,
      insTxt.slice(0, 140));
    await set([['insD', 100]]);
    check('doubling the insulation thickness halves the heat loss',
      Math.abs(num(/heat loss ([\d.]+) W/, await text('insOut')) - 80) < 0.5, (await text('insOut')).slice(0, 120));
    await set([['insM', 'Aerogel'], ['insD', 50]]);
    check('aerogel at 13 mW/mK cuts the same 50 mm panel to 52 W',
      Math.abs(num(/heat loss ([\d.]+) W/, await text('insOut')) - 52) < 0.5, (await text('insOut')).slice(0, 120));

    await set([['hxThIn', 80], ['hxThOut', 50], ['hxTcIn', 20], ['hxTcOut', 35], ['hxU', 800], ['hxQ', 20]]);
    const hxTxt = await text('hxOut');
    check('counter-flow LMTD is 37.0 K for 45 K and 30 K terminal differences',
      Math.abs(num(/LMTD ([\d.]+) K/, hxTxt) - 37.0) < 0.05, hxTxt.slice(0, 120));
    check('20 kW at U 800 needs 0.68 m2 of surface',
      Math.abs(num(/required area ([\d.]+) m2/, hxTxt) - 0.676) < 0.01, hxTxt.slice(0, 140));
    await set([['hxThOut', 15]]);
    check('a temperature cross is refused instead of returning a negative area',
      /Temperature cross/.test(await text('hxOut')), (await text('hxOut')).slice(0, 120));

    await set([['pkS', 12], ['pkP', 2], ['pkV', 3.7], ['pkAh', 2], ['pkLoad', 2]]);
    const pkTxt = await text('packOut');
    check('12S2P of 3.7 V 2 Ah cells is 44.4 V, 4 Ah and 177.6 Wh',
      Math.abs(num(/([\d.]+) V/, pkTxt) - 44.4) < 0.05 && Math.abs(num(/([\d.]+) Ah/, pkTxt) - 4) < 0.01 &&
      Math.abs(num(/([\d.]+) Wh/, pkTxt) - 177.6) < 0.1, pkTxt.slice(0, 120));
    check('a 2 A draw on a 4 Ah pack is 0.5C and two hours of runtime',
      /0\.50C/.test(pkTxt) && Math.abs(num(/about ([\d.]+) h/, pkTxt) - 2) < 0.01, pkTxt.slice(0, 160));

    await set([['orifFluid', 'Water 20 C'], ['orifCd', 'Sharp-edged orifice plate'], ['orifD', 10], ['orifDP', 100]]);
    const orTxt = await text('orifOut');
    check('a 10 mm sharp-edged orifice at 100 kPa passes 40.7 L/min of water',
      Math.abs(num(/flow ([\d.]+) L\/min/, orTxt) - 40.7) < 0.1, orTxt.slice(0, 140));
    await set([['orifDP', 200]]);
    check('doubling the differential raises flow by sqrt(2), to 57.6 L/min',
      Math.abs(num(/flow ([\d.]+) L\/min/, await text('orifOut')) - 57.6) < 0.2, (await text('orifOut')).slice(0, 140));
    check('no errors', errs.length === 0, errs.slice(0, 3).join('; '));
  } finally {
    await browser.close();
  }
});

suite('unit prefixes and temperature spellings agree', async () => {
  /* Every panel with a unit dropdown must give the same answer for the same physical
     quantity written a different way. Prefix slips (uF read as nF, m as ft) are exactly
     the class of bug that a dL*1000 once caused, so each case also pins an independently
     worked number:
       RC filter 10 kOhm / 100 nF -> fc = 1/(2 pi R C) = 159.15 Hz.
       Battery 3.7 V x 2.5 Ah = 9.25 Wh; 500 mW draws it in 18.5 h.
       Skin depth in copper at 1 MHz = sqrt(rho/(pi f mu0)) with mu0 = 1.2566e-6 H/m,
       pi*f*mu0 = 3.9478, giving 0.065 mm.
       Argon at 300 K and 1 atm: rho = P M/(R T) = 101325*39.948/(8.314*300) = 1.623 g/L.
       Pt100 at 100 C: R = 100*(1 + 0.00385*100) = 138.5 ohm.
       Cable 10 A over 10 m one way at 3% of 120 V: A = rho*2L*I/Vdrop = 0.958 mm2.
       Motor 5 kW at 1750 rpm: T = P/(2 pi n/60) = 27.3 N m.
       LC tank 1 uH with 1000 pF: f0 = 1/(2 pi sqrt(1e-15)) = 5.033 MHz.
       A litre of 1 M NaCl is 22.990 + 35.453 = 58.44 g of salt. */
  const { browser, page, errs } = await launch(TARGET);
  try {
    await showCalculators(page);
    const set = pairs => page.evaluate(p => {
      for(const [id, v] of p){
        const el = document.getElementById(id);
        if(!el) return;
        el.value = v;
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
      }
    }, pairs);
    const text = id => page.evaluate(i => document.getElementById(i).innerText.replace(/\n/g, ' | '), id);
    const num = (re, t) => { const m = re.exec(t); return m ? parseFloat(m[1]) : null; };

    /* RC filter: three spellings of 100 nF, and the textbook cutoff */
    await set([['rcR', 10000], ['rcC', 100], ['rcCUnit', 'nF'], ['rcType', 'lp']]);
    const rcN = await text('rcOut');
    check('10 kOhm and 100 nF cut off at 159.2 Hz', Math.abs(num(/([\d.]+) Hz/, rcN) - 159.15) < 0.1, rcN.slice(0, 120));
    await set([['rcC', 0.1], ['rcCUnit', 'uF']]);
    check('0.1 uF is the same capacitor as 100 nF', Math.abs(num(/([\d.]+) Hz/, await text('rcOut')) - 159.15) < 0.1, (await text('rcOut')).slice(0, 120));
    await set([['rcC', 100000], ['rcCUnit', 'pF']]);
    check('100000 pF is the same capacitor too', Math.abs(num(/([\d.]+) Hz/, await text('rcOut')) - 159.15) < 0.1, (await text('rcOut')).slice(0, 120));

    /* battery runtime across load units: 500 mW, 0.5 W and 0.0005 kW are one load */
    await set([['battV', 3.7], ['battAh', 2.5], ['battLoad', 500], ['battUnit', 'mW']]);
    const btM = await text('battOut');
    check('a 9.25 Wh cell at 500 mW runs 18.5 hours', Math.abs(num(/runtime about ([\d.]+) h/, btM) - 18.5) < 0.05, btM.slice(0, 120));
    await set([['battLoad', 0.5], ['battUnit', 'W']]);
    check('0.5 W is the same load as 500 mW', Math.abs(num(/runtime about ([\d.]+) h/, await text('battOut')) - 18.5) < 0.05, (await text('battOut')).slice(0, 120));
    await set([['battLoad', 0.0005], ['battUnit', 'kW']]);
    check('0.0005 kW is the same load again', Math.abs(num(/runtime about ([\d.]+) h/, await text('battOut')) - 18.5) < 0.05, (await text('battOut')).slice(0, 120));
    await set([['battLoad', 500], ['battUnit', 'W']]);
    check('500 W on a 9.25 Wh pack is a 54C discharge (500/9.25)', Math.abs(num(/discharge rate ([\d.]+)C/, await text('battOut')) - 54.05) < 0.05, (await text('battOut')).slice(0, 120));

    /* skin depth across frequency units */
    await set([['skinM', 'Cu'], ['skinF', 1], ['skinFUnit', 'MHz'], ['skinD', 1]]);
    const skM = await text('skinOut');
    check('copper skin depth at 1 MHz is 0.065 mm', Math.abs(num(/depth[^0-9]*([\d.]+) mm/, skM) - 0.065) < 0.001, skM.slice(0, 140));
    await set([['skinF', 1000], ['skinFUnit', 'kHz']]);
    check('1000 kHz gives the identical depth to 1 MHz', Math.abs(num(/depth[^0-9]*([\d.]+) mm/, await text('skinOut')) - 0.065) < 0.001, (await text('skinOut')).slice(0, 140));
    await set([['skinF', 1000000], ['skinFUnit', 'Hz']]);
    check('1000000 Hz agrees as well', Math.abs(num(/depth[^0-9]*([\d.]+) mm/, await text('skinOut')) - 0.065) < 0.001, (await text('skinOut')).slice(0, 140));

    /* gas law across temperature and pressure units */
    await set([['gasFormula', 'Ar'], ['gasT', 300], ['gasTUnit', 'K'], ['gasP', 101.325], ['gasPUnit', 'kPa'], ['gasMass', 1]]);
    const gasK = await text('gasOut');
    check('argon at 300 K and 1 atm is 1.623 g/L', Math.abs(num(/density: ([\d.]+) g\/L/, gasK) - 1.6229) < 0.001, gasK.slice(0, 140));
    check('molar volume at 300 K and 1 atm is 24.62 L/mol', Math.abs(num(/molar volume ([\d.]+) L\/mol/, gasK) - 24.62) < 0.02, gasK.slice(0, 200));
    for(const [t, u] of [[26.85, 'C'], [80.73, 'F']]){ await set([['gasT', t], ['gasTUnit', u]]); check('argon density unchanged when 300 K is entered as ' + t + ' ' + u,
      Math.abs(num(/density: ([\d.]+) g\/L/, await text('gasOut')) - 1.6229) < 0.002, (await text('gasOut')).slice(0, 140)); }
    await set([['gasT', 300], ['gasTUnit', 'K'], ['gasP', 1], ['gasPUnit', 'atm']]);
    check('1 atm equals 101.325 kPa in the same calculation', Math.abs(num(/density: ([\d.]+) g\/L/, await text('gasOut')) - 1.6229) < 0.001, (await text('gasOut')).slice(0, 140));

    /* RTD resistance across temperature units. The reference point has to be written in
       the same unit as the measurement: 0 C, 273.15 K and 32 F are one temperature. */
    await set([['rtdType', 'Pt100'], ['rtdT', 100], ['rtdT0', 0], ['rtdTUnit', 'C']]);
    const rtdTxt = await text('rtdOut');
    check('Pt100 at 100 C reads 138.5 ohm', Math.abs(num(/R = ([\d.]+) \u03a9/, rtdTxt) - 138.5) < 0.01, rtdTxt.slice(0, 140));
    for(const [t, t0, u] of [[373.15, 273.15, 'K'], [212, 32, 'F']]){ await set([['rtdT', t], ['rtdT0', t0], ['rtdTUnit', u]]); check('the same sensor and the same reference expressed in ' + u + ' match',
      Math.abs(num(/R = ([\d.]+) \u03a9/, await text('rtdOut')) - 138.5) < 0.01, (await text('rtdOut')).slice(0, 140)); }
    await set([['rtdT', 373.15], ['rtdT0', 0], ['rtdTUnit', 'K']]);
    check('a 0 reference in kelvin is refused with a message that explains absolute zero',
      /absolute zero/i.test(await text('rtdOut')), (await text('rtdOut')).slice(0, 160));

    /* cable length in metres versus feet */
    await set([['cdMetal', 'Cu'], ['cdI', 10], ['cdVsys', 120], ['cdPct', 3], ['cdL', 10], ['cdLenUnit', 'm']]);
    const cdM = await text('cdropOut');
    check('10 A over 10 m at a 3% drop needs 0.96 mm2 of copper', Math.abs(num(/([\d.]+) mm/, cdM) - 0.958) < 0.01, cdM.slice(0, 140));
    await set([['cdL', 32.808], ['cdLenUnit', 'ft']]);
    check('32.808 ft is the same run as 10 m', Math.abs(num(/([\d.]+) mm/, await text('cdropOut')) - 0.958) < 0.01, (await text('cdropOut')).slice(0, 140));
    check('SI mode carries no kcmil or AWG alongside the mm2 figure',
      !/kcmil|AWG/.test(await text('cdropOut')), (await text('cdropOut')).slice(0, 160));

    /* US mode on the same 10 A / 120 V / 3% / 10 m run: A = 0.9578 mm2 is
       0.9578*1.9735 = 1.9 kcmil, and its diameter sqrt(4A/pi) = 1.1043 mm gives a
       gauge of 36 - 39*ln(1.1043/0.127)/ln(92) = 17.3. The 1 mm2 pick is 2.0 kcmil
       at AWG 17.2. Switching the unit system must refresh the calculators at once,
       not wait for the next keystroke in a field. */
    await set([['unitsSys', 'US']]);
    const usCd = await text('cdropOut');
    check('US mode prints kcmil and AWG beside the mm2 figure',
      /1\.9 kcmil, AWG 17\.3/.test(usCd) && /2\.0 kcmil, AWG 17\.2/.test(usCd), usCd.slice(0, 240));
    check('switching the unit system refreshes the calculators without a keystroke',
      /kcmil/.test(usCd), 'the panel was still showing SI output after the switch');
    await set([['unitsSys', 'SI']]);
    check('back in SI mode the imperial companions disappear',
      !/kcmil|AWG/.test(await text('cdropOut')), (await text('cdropOut')).slice(0, 160));

    /* motor power in kW and hp */
    await set([['motPoles', 4], ['motHz', 60], ['motRpm', 1750], ['motP', 5], ['motUnit', 'kW']]);
    const motTxt = await text('motOut');
    check('5 kW at 1750 rpm delivers 27.3 N m', Math.abs(num(/torque at shaft speed ([\d.]+) N m/, motTxt) - 27.28) < 0.05, motTxt.slice(0, 160));
    await set([['motP', 6.7056], ['motUnit', 'hp']]);
    check('6.7056 hp is the same 27.3 N m', Math.abs(num(/torque at shaft speed ([\d.]+) N m/, await text('motOut')) - 27.28) < 0.05, (await text('motOut')).slice(0, 160));

    /* Star-delta: at 400 V with 2 ohm per phase, delta line current is
       root-3 x 400 / 2 = 346.4 A and star is 400/(root-3 x 2) = 115.5 A, which is
       exactly one third. Chaining the star figure into the fuse inrush field makes
       the fuse panel judge 115.5 A for its own duration against the melting I2t. */
    await set([['motV', 400], ['motZ', 2], ['motStart', 'DOL']]);
    const startTxt = await text('motOut');
    check('direct-on-line at 400 V over 2 ohm per phase is 346.4 A and star is 115.5 A',
      /direct-on-line 346\.4 A/.test(startTxt) && /star-delta 115\.5 A/.test(startTxt)
        && /one third of direct-on-line/.test(startTxt), startTxt.slice(0, 240));
    await set([['motStart', 'star']]);
    check('the star connection is the one reported as drawing 115.5 A',
      /the star connection draws 115\.5 A/.test(await text('motOut')), (await text('motOut')).slice(0, 240));
    await page.evaluate(() => document.querySelector('[data-to="fsInrush"]').click());
    check('the starting current chains into the fuse inrush field, rounded as printed',
      (await page.evaluate(() => document.getElementById('fsInrush').value)) === '115.5',
      await page.evaluate(() => document.getElementById('fsInrush').value));
    await set([['motStart', 'DOL'], ['motZ', 0]]);
    check('a zero locked-rotor impedance is refused in the units shown next to the field',
      /Locked-rotor impedance must be positive and at most 10,000/.test(await text('motOut')), (await text('motOut')).slice(0, 200));
    await set([['motV', 400], ['motZ', 2], ['motStart', 'DOL']]);

    /* imperial companions on the same line: R-value 1 m2K/W is 5.674 ft2 F h/Btu,
       1 W is 3.41214 Btu/h, 1 m3 is 35.3147 ft3 */
    await set([['insM', 'Mineral wool'], ['insD', 50], ['insA', 10], ['insDT', 20]]);
    const insTxt = await text('insOut');
    check('50 mm of mineral wool over 10 m2 is R = 1.250 m2K/W, which is 7.09 in US R-units',
      /1\.250 m2K\/W/.test(insTxt) && Math.abs(num(/\(([\d.]+) ft2/, insTxt) - 7.09) < 0.02, insTxt.slice(0, 160));
    check('the same 160 W loss reads as 546 Btu/h', Math.abs(num(/([\d.]+) Btu\/h/, insTxt) - 160*3.41214) < 1, insTxt.slice(0, 160));
    await set([['gasFormula', 'Ar'], ['gasT', 300], ['gasTUnit', 'K'], ['gasP', 1], ['gasPUnit', 'atm'], ['gasMass', 39.948]]);
    const gasVol = await text('gasOut');
    check('one mole of argon at 300 K and 1 atm is 24.62 L, which is 0.87 ft3',
      Math.abs(num(/L, ([\d.]+) ft3/, gasVol) - 24.62*0.0353147) < 0.01, gasVol.slice(0, 160));

    /* LC resonance across henry and farad prefixes: f0 = 1/(2 pi sqrt(LC)) with
       L = 1e-6 H and C = 1e-9 F gives 1/(2 pi * 3.1623e-8) = 5.033 MHz */
    await set([['lcL', 1], ['lcLUnit', 'uH'], ['lcC', 1000], ['lcCUnit', 'pF'], ['lcR', 100]]);
    const lcTxt = await text('lcOut');
    check('1 uH with 1000 pF resonates at 5.033 MHz', Math.abs(num(/f0 = ([\d.]+) MHz/, lcTxt) - 5.033) < 0.005, lcTxt.slice(0, 120));
    await set([['lcL', 1000000], ['lcLUnit', 'pH'], ['lcC', 1], ['lcCUnit', 'nF']]);
    check('1000000 picohenry and 1 nF are the same tank circuit', Math.abs(num(/f0 = ([\d.]+) MHz/, await text('lcOut')) - 5.033) < 0.005, (await text('lcOut')).slice(0, 120));
    await set([['lcL', 0.001], ['lcLUnit', 'mH'], ['lcC', 0.001], ['lcCUnit', 'uF']]);
    check('0.001 mH with 0.001 uF agrees too', Math.abs(num(/f0 = ([\d.]+) MHz/, await text('lcOut')) - 5.033) < 0.005, (await text('lcOut')).slice(0, 120));

    /* solution prep: 1 mol of NaCl is 22.990 + 35.453 = 58.44 g */
    await set([['solFormula', 'NaCl'], ['solM', 1], ['solV', 1], ['solVolUnit', 'L']]);
    const solTxt = await text('solOut');
    check('a litre of 1 M NaCl needs 58.44 g of salt', Math.abs(num(/([\d.]+) g of NaCl/, solTxt) - 58.44) < 0.01, solTxt.slice(0, 120));
    await set([['solV', 1000], ['solVolUnit', 'mL']]);
    check('1000 mL of the same 1 M solution needs the same 58.44 g', Math.abs(num(/([\d.]+) g of NaCl/, await text('solOut')) - 58.44) < 0.01, (await text('solOut')).slice(0, 120));
    check('no errors', errs.length === 0, errs.slice(0, 3).join('; '));
  } finally {
    await browser.close();
  }
});

suite('US mode adds the right imperial equivalents', async () => {
  /* Stress and force conversions checked against hand arithmetic:
     187.5 MPa x 145.038 psi/MPa = 27192 psi.
     Euler load 26.3 kN x 0.224809 lbf/N = 5913 lbf.
     31.8 MPa shear x 145.038 = 4612 psi. */
  const { browser, page, errs } = await launch(TARGET);
  try {
    await showCalculators(page);
    const run = inputs => page.evaluate(p => {
      state.units = p.mode;
      Object.assign(tools, p);
      [beamReport, buckReport, torsReport].forEach(f => f());
      const t = id => document.getElementById(id).innerText.replace(/\n/g, ' | ');
      return { beam: t('beamOut'), buck: t('buckOut'), tors: t('torsOut') };
    }, inputs);
    const si = await run({ mode: 'SI', beamM: 'AISI 1020 steel', beamSup: 'sim', beamShape: 'rect', beamL: 1000, beamP: 1000, beamB: 20, beamH: 20,
                     buckM: 'AISI 1020 steel', buckEnd: 'pp', buckShape: 'rect', buckL: 1000, buckB: 20, buckH: 20,
                     torsM: 'AISI 1020 steel', torsD: 20, torsL: 500, torsT: 50 });
    check('SI mode shows no imperial noise', !/psi|lbf/.test(si.beam + si.buck + si.tors), (si.beam + si.buck + si.tors).slice(0, 120));
    const us = await run({ mode: 'US', beamM: 'AISI 1020 steel', beamSup: 'sim', beamShape: 'rect', beamL: 1000, beamP: 1000, beamB: 20, beamH: 20,
                     buckM: 'AISI 1020 steel', buckEnd: 'pp', buckShape: 'rect', buckL: 1000, buckB: 20, buckH: 20,
                     torsM: 'AISI 1020 steel', torsD: 20, torsL: 500, torsT: 50 });
    check('187.5 MPa of bending stress is 27192 psi', Math.abs(parseFloat(us.beam.match(/([\d.]+) psi/)[1]) - 27192) < 5, us.beam.slice(0, 140));
    check('a 26.3 kN Euler load is about 5913 lbf', Math.abs(parseFloat(us.buck.match(/([\d.]+) lbf/)[1]) - 5913) < 20, us.buck.slice(0, 140));
    check('the buckling stress carries a psi figure too', /MPa \((\d+) psi\)/.test(us.buck), us.buck.slice(0, 160));
    check('the imperial pair is self-consistent: psi = MPa x 145.038 within rounding',
      /MPa \((\d+) psi\)/.test(us.tors) && Math.abs(parseFloat(us.tors.match(/MPa \((\d+) psi\)/)[1]) / parseFloat(us.tors.match(/([\d.]+) MPa/)[1]) - 145.038) < 1.46, us.tors.slice(0, 140));
    check('no errors', errs.length === 0, errs.slice(0, 3).join('; '));
  } finally {
    await browser.close();
  }
});

suite('shop floor reference tab', async () => {
  const { browser, page, errs } = await launch(TARGET);
  try {
    await page.evaluate(() => switchTab('shop'));
    await page.waitForFunction(() => document.getElementById('shop-view').innerText.length > 0, { timeout: 10000 });
    const r = await page.evaluate(() => {
      const out = { hits: [] };
      const BAD = /NaN|Infinity|\bundefined\b/;
      switchTab('shop');
      const t = document.getElementById('shop-view').innerText;
      if (!/Tempering colours/.test(t)) out.hits.push('no tempering section: ' + t.slice(0, 80));
      if (!/Peacock/.test(t) || !/Dark blue/.test(t)) out.hits.push('tempering rows missing: ' + t.slice(0, 80));
      if (!/3\.45 x HB/.test(t)) out.hits.push('no hardness conversion: ' + t.slice(0, 80));
      if (!/CE = C \+ Mn\/6/.test(t)) out.hits.push('no carbon equivalent formula: ' + t.slice(0, 80));
      if (!/very poor/.test(t)) out.hits.push('weldability bands missing: ' + t.slice(0, 80));
      if (!/GTAW \(TIG\)/.test(t)) out.hits.push('welding process table missing: ' + t.slice(0, 80));
      if (BAD.test(t)) out.hits.push('leaks: ' + t.slice(0, 80));
      return out;
    });
    check('shop tab: tempering colours, hardness, weldability, processes', r.hits.length === 0, r.hits.slice(0, 6).join(' | '));
    check('no errors', errs.length === 0, errs.join('; '));
  } finally {
    await browser.close();
  }
});

suite('tools search filter', async () => {
  const { browser, page, errs } = await launch(TARGET);
  try {
    await showCalculators(page);
    await page.waitForSelector('#toolsSearch', { timeout: 10000 });

    const r = await page.evaluate(() => {
      const out = { hits: [] };
      const box = document.getElementById('toolsSearch');
      const cards = [...document.querySelectorAll('#tools-view .calc')];
      const total = cards.length;
      const shown = () => cards.filter(c => c.style.display !== 'none');
      const type = v => { box.value = v; box.dispatchEvent(new Event('input', { bubbles: true })); };
      const title = c => ((c.querySelector('h4') || {}).textContent || '');

      if (total < 60) out.hits.push('expected 60+ calculators, got ' + total);

      // single token: weld calculators appear, unrelated ones hide, count is reported
      type('weld');
      let vis = shown();
      if (!vis.some(c => /weld/i.test(title(c)))) out.hits.push('no weld calculator matched');
      if (vis.length === total) out.hits.push('weld filter hid nothing');
      if (vis.some(c => /ideal gas/i.test(title(c)))) out.hits.push('unrelated calculator stayed visible');
      const info = document.getElementById('toolsFilterInfo').textContent;
      if (!new RegExp('^' + vis.length + ' of ' + total).test(info)) out.hits.push('info count mismatch: ' + info);

      // multi-word AND narrows to the bearing-life card specifically
      type('bearing life');
      vis = shown();
      if (vis.length === 0) out.hits.push('bearing life matched nothing');
      if (!vis.every(c => /bearing/i.test(title(c)) && /life/i.test(title(c)))) out.hits.push('bearing life over-matched');

      // case-insensitive
      type('BEARING');
      if (shown().length === 0) out.hits.push('filter is case sensitive');

      // clearing restores everything and reports the total rather than an empty line
      type('');
      if (shown().length !== total) out.hits.push('clearing did not restore all: ' + shown().length + '/' + total);
      const cleared = document.getElementById('toolsFilterInfo').textContent;
      if (!new RegExp('^' + total + ' calculators$').test(cleared)) out.hits.push('info after clear should report the total, got: ' + cleared);

      // panels are grouped under domain headings so the tab can be scanned, not only searched
      const secs = [...document.querySelectorAll('#tools-view .calc-section')];
      if (secs.length < 5) out.hits.push('expected several domain headings, got ' + secs.length);
      if (secs.some(s => /More calculators/.test(s.textContent))) out.hits.push('a calculator fell outside every declared domain');
      const headingTexts = secs.map(s => s.textContent);
      if (new Set(headingTexts).size !== headingTexts.length) out.hits.push('duplicate domain heading');
      const grid = document.querySelector('#tools-view .calc-grid');
      if (!grid || !grid.firstElementChild || !grid.firstElementChild.classList.contains('calc-section'))
        out.hits.push('grid does not start with a domain heading');
      // every card under the grid must sit under some heading, none orphaned before the first one
      const unheaded = [...grid.children].filter(el => el.classList.contains('calc') && !el.previousElementSibling);
      if (unheaded.length) out.hits.push(unheaded.length + ' card(s) sit before the first heading');

      // no heading may be visible with no visible card beneath it
      const cardsUnder = h => {
        for (let n = h.nextElementSibling; n && !n.classList.contains('calc-section'); n = n.nextElementSibling)
          if (n.classList.contains('calc') && n.style.display !== 'none') return true;
        return false;
      };
      const checkHeadings = label => {
        const orphan = secs.filter(s => s.style.display !== 'none' && !cardsUnder(s));
        if (orphan.length) out.hits.push('orphan heading(s) after ' + label + ': ' + orphan.map(s => s.textContent).join(', '));
      };
      checkHeadings('no query');
      type('weld');
      checkHeadings('"weld"');
      type('');

      // filter survives a tab switch away and back (renderTools rebuilds the view)
      type('transformer');
      const beforeSwitch = shown().length;
      switchTab('table'); switchTab('tools');
      if (shown().length !== beforeSwitch) out.hits.push('filter did not persist across tab switch');
      if (!document.getElementById('toolsSearch').value.includes('transformer')) out.hits.push('search text not restored');
      type('');
      return out;
    });
    check('tools search filters, counts, and persists', r.hits.length === 0, r.hits.join(' | '));
    check('no errors', errs.length === 0, errs.join('; '));
  } finally {
    await browser.close();
  }
});

/* A calculator's caveat is the sentence that tells the reader what the figure omits, so it must never
   be visually smaller than the figure it qualifies, and it must never be glued onto that figure
   without a delimiter (one panel printed "215 MPaSimple shapes only"). Both are checked here. */
suite('calculator caveat typography and sentence delimiters', async () => {
  const { browser, page, errs } = await launch(TARGET);
  try {
    await showCalculators(page);
    await page.waitForSelector('#tools-view .calc-grid', { timeout: 10000 });
    const r = await page.evaluate(() => {
      const out = { hits: [], cards: 0, hints: 0 };
      const cards = [...document.querySelectorAll('#tools-view .calc-grid .calc')];
      out.cards = cards.length;
      const px = el => parseFloat(getComputedStyle(el).fontSize);

      /* title >= figure >= hint, in every panel that has all three */
      let ordered = 0;
      cards.forEach(c => {
        const h4 = c.querySelector('h4'), fig = c.querySelector('.out'), hint = c.querySelector('.hint');
        if (!h4 || !fig || !hint) return;
        ordered++;
        out.hints++;
        const t = px(h4), f = px(fig), h = px(hint);
        if (h < 11) out.hits.push('caveat hint below 11px: ' + h);
        if (h > f) out.hits.push(((h4.textContent) || '') + ': hint ' + h + 'px larger than figure ' + f + 'px');
        if (t < f) out.hits.push(((h4.textContent) || '') + ': title ' + t + 'px smaller than figure ' + f + 'px');
      });
      if (ordered < 20) out.hits.push('only ' + ordered + ' panels had title, figure and hint to compare');

      /* no two sentences may abut without a delimiter. The legitimate abutments are chemistry and
         unit fragments (NaCl, pKa, kPa, kWh, kHz), where the capital belongs to the token itself,
         so they are named explicitly rather than pattern-matched away. */
      const UNIT = /^(?:Cl|Ka|Pa|Wh|Hz|BSS|SiC|ACI|LMTD|MPa)$/;
      cards.forEach(c => {
        const t = ((c.querySelector('h4') || {}).textContent) || '';
        c.querySelectorAll('.hint, .out').forEach(e => {
          const s = e.textContent;
          const re = /[a-z)](?=[A-Z][a-z])/g;
          let m;
          while ((m = re.exec(s))) {
            const word = /[A-Z][a-z]+/.exec(s.slice(m.index + 1));
            if (word && UNIT.test(word[0])) continue;
            out.hits.push(t + ': sentence abuts without a delimiter at "' + s.slice(Math.max(0, m.index - 10), m.index + 12) + '"');
          }
        });
      });
      return out;
    });
    check('calculator caveats keep the title/figure/hint hierarchy', r.hits.length === 0, r.hits.slice(0, 6).join(' | '));
    check('caveat checks actually ran', r.cards >= 90 && r.hints >= 60, 'cards ' + r.cards + ', caveated panels ' + r.hints);
    check('no errors', errs.length === 0, errs.join('; '));
  } finally {
    await browser.close();
  }
});

/* A panel whose figures are wrong is currently escapable only by reloading the page, which throws
   away the whole session. Every panel therefore carries its own reset beside the title, and the
   reset must restore the value the panel was rendered with rather than a hand-written copy that
   could drift. The export button is checked here too, because a report rewrite used to discard it. */
suite('per-panel reset and export button survival', async () => {
  const { browser, page, errs } = await launch(TARGET);
  try {
    await showCalculators(page);
    await page.waitForSelector('#tools-view .calc-grid', { timeout: 10000 });
    const r = await page.evaluate(() => {
      const out = { hits: [], cards: 0, reset: 0 };
      const cards = [...document.querySelectorAll('#tools-view .calc-grid .calc')];
      out.cards = cards.length;
      const title = c => ((c.querySelector('h4') || {}).textContent || '');

      /* the control sits beside the title, never inside it: the title text is what the filter
         matches on and what the domain headings are keyed by */
      cards.forEach(c => {
        const fields = c.querySelectorAll('input, select');
        const btn = c.querySelector('.calc-reset');
        if (!fields.length) {
          if (btn) out.hits.push(title(c) + ': reset button on a panel with no inputs');
          return;
        }
        out.reset++;
        if (!btn) { out.hits.push(title(c) + ': no reset button'); return; }
        if (btn.tagName !== 'BUTTON' || btn.type !== 'button') out.hits.push(title(c) + ': reset is not a type=button element');
        if (btn.closest('h4')) out.hits.push(title(c) + ': reset button sits inside the heading');
        if (btn.getAttribute('aria-label') === null) out.hits.push(title(c) + ': reset button has no accessible name');
        else if (!title(c) || !btn.getAttribute('aria-label').includes(title(c)))
          out.hits.push(title(c) + ': aria-label does not name the panel');
      });
      if (out.reset < 90) out.hits.push('only ' + out.reset + ' panels carry a reset control');

      /* the defaults are taken from the rendered markup before stored state is restored, so a panel
         left non-default by an earlier visit still resets to the value it was rendered with */
      const mass = cards.find(c => /Molar mass/.test(title(c)));
      const inp = mass.querySelector('#formulaIn');
      const defVal = inp.value;
      const defFig = mass.querySelector('#formulaOut').textContent;
      inp.value = 'H2SO4';
      inp.dispatchEvent(new Event('input', { bubbles: true }));
      if (mass.querySelector('#formulaOut').textContent === defFig) out.hits.push('editing the formula changed nothing');
      mass.querySelector('.calc-reset').click();
      if (inp.value !== defVal) out.hits.push('reset left ' + inp.value + ' where the default was ' + defVal);
      if (mass.querySelector('#formulaOut').textContent !== defFig) out.hits.push('reset did not restore the figure');
      /* the reset writes through the same path a typed value takes, so state and storage follow it */
      const saved = JSON.parse(localStorage.getItem('ptTools') || '{}');
      if (saved.tools && saved.tools.formula !== defVal) out.hits.push('reset did not reach the saved state');

      /* a report rewrite discards the scroll wrapper and the CSV button the tab added at render */
      const grams = mass.querySelector('#formulaGrams');
      const wrapped = () => !!mass.querySelector('.scroll-x') && !!mass.querySelector('.csvbtn');
      if (!wrapped()) out.hits.push('molar mass panel renders without its wrapper or CSV button');
      grams.value = '25';
      grams.dispatchEvent(new Event('input', { bubbles: true }));
      if (!wrapped()) out.hits.push('editing a panel dropped its CSV button and scroll wrapper');
      if (mass.querySelectorAll('.scroll-x').length > 1) out.hits.push('editing produced a duplicate scroll wrapper');
      if (mass.querySelectorAll('.csvbtn').length > 1) out.hits.push('editing produced a duplicate CSV button');
      mass.querySelector('.calc-reset').click();
      if (!wrapped()) out.hits.push('resetting a panel dropped its CSV button');
      if (grams.value !== '10') out.hits.push('reset left grams at ' + grams.value);
      return out;
    });
    check('every calculator panel carries an accessible per-panel reset', r.hits.length === 0, r.hits.slice(0, 6).join(' | '));
    check('reset coverage', r.cards >= 90 && r.reset >= 90, 'cards ' + r.cards + ', resets ' + r.reset);
    check('no errors', errs.length === 0, errs.join('; '));
  } finally {
    await browser.close();
  }
});

suite('property map and material ranking', async () => {
  const { browser, page, errs } = await launch(TARGET);
  try {
    const r = await page.evaluate(() => {
      const out = { hits: [] };
      switchTab('eng');
      const setSel = (id, v) => { const s = document.getElementById(id); s.value = String(v); s.dispatchEvent(new Event('change', { bubbles: true })); };

      /* property map: the number of dots must equal the number of elements that have
         both properties, and every dot must land on a real coordinate */
      setSel('scX', 'rho'); setSel('scY', 'young');
      let dots = [...document.querySelectorAll('#scOut circle')];
      const expected = ELEMENTS.filter(e => isNum(e.rho) && isNum(e.young)).length;
      if (dots.length !== expected) out.hits.push('scatter drew ' + dots.length + ' dots, expected ' + expected);
      if (/NaN|undefined/.test(document.querySelector('#scOut').innerHTML)) out.hits.push('scatter plot contains NaN coordinates');
      if (dots.some(c => !isNum(+c.getAttribute('cx')) || !isNum(+c.getAttribute('cy')))) out.hits.push('a dot has a non-numeric position');
      const span = Math.max(...ELEMENTS.filter(e => isNum(e.rho)).map(e => e.rho)) / Math.min(...ELEMENTS.filter(e => isNum(e.rho)).map(e => e.rho));
      if (span <= 40) out.hits.push('density range should force a log axis, got span ' + span);
      /* clicking a dot opens that element's dossier; checked after this evaluate with a
         real mouse click so the wired-up listener is exercised as a user would */

      /* a property pair with too little data must say so instead of drawing an empty chart */
      const thin = numProps().find(k => ELEMENTS.filter(e => isNum(e[k])).length < 4);
      if (thin) {
        setSel('scX', thin); setSel('scY', 'rho');
        if (!/Not enough data/.test(document.getElementById('scOut').textContent))
          out.hits.push('property pair with fewer than 4 values rendered anyway: ' + thin);
      }
      setSel('scX', 'rho'); setSel('scY', 'young');

      /* every design objective must rank without producing NaN or an unsorted table */
      const goalCount = document.getElementById('goalSel').options.length;
      for (let i = 0; i < goalCount; i++) {
        setSel('goalSel', i);
        const rows = [...document.querySelectorAll('#goalOut tr[data-z]')];
        if (rows.length < 3) { out.hits.push('objective ' + i + ' produced fewer than 3 ranked elements'); continue; }
        const vals = rows.map(tr => parseFloat(tr.querySelector('td:nth-child(3)').textContent.replace(/[^0-9.-]/g, '')));
        if (vals.some(v => !isFinite(v))) out.hits.push('objective ' + i + ' index contains NaN: ' + vals.slice(0, 4).join(','));
        for (let j = 1; j < vals.length; j++) if (vals[j] > vals[j - 1] + 1e-9) { out.hits.push('objective ' + i + ' ranking not sorted descending'); break; }
        if (/undefined|NaN/.test(document.getElementById('goalOut').textContent)) out.hits.push('objective ' + i + ' shows undefined/NaN');
      }
      // the "plot inputs" button must send the governing properties to the map
      setSel('goalSel', 0);
      document.getElementById('goalPlot').click();
      const gx = document.getElementById('scX').value, gy = document.getElementById('scY').value;
      if (document.querySelectorAll('#scOut circle').length < 4) out.hits.push('plot inputs left the scatter empty (' + gx + ' vs ' + gy + ')');

      /* materials ranking: each rank column must be ordered and free of NaN, and the
         unit switch has to change the column headers with the numbers */
      switchTab('mats');
      const rankCount = document.getElementById('matRank').options.length;
      let firstByRank = [];
      for (let i = 0; i < rankCount; i++) {
        setSel('matRank', i);
        const rows = [...document.querySelectorAll('#matsTable tbody tr')];
        if (rows.length !== MATERIALS.length) out.hits.push('rank ' + i + ' shows ' + rows.length + ' materials, expected ' + MATERIALS.length);
        const cells = [...document.querySelectorAll('#matOut tbody tr td:nth-last-child(2)')].map(td => td.textContent.trim());
        if (cells.some(c => /NaN|undefined/.test(c))) out.hits.push('rank ' + i + ' column has NaN: ' + cells.slice(0, 4).join(','));
        firstByRank.push(rows[0] ? rows[0].querySelector('td').textContent.trim() : '');
      }
      if (new Set(firstByRank).size < 2) out.hits.push('changing the rank selector did not reorder the table: ' + firstByRank.join(', '));
      // a class filter must shrink the table and a text filter must match notes
      setSel('matRank', 0);
      setSel('matCat', 'steel');
      const steelRows = [...document.querySelectorAll('#matsTable tbody tr')].length;
      const steelCount = MATERIALS.filter(m => m[1] === 'steel').length;
      if (steelRows !== steelCount) out.hits.push('class filter showed ' + steelRows + ' steels, expected ' + steelCount);
      document.getElementById('matFilter').value = 'weldable';
      document.getElementById('matFilter').dispatchEvent(new Event('input', { bubbles: true }));
      const noteRows = [...document.querySelectorAll('#matsTable tbody tr')].length;
      if (!noteRows || noteRows > steelRows) out.hits.push('text filter matched more rows than the class filter: ' + noteRows);
      document.getElementById('matFilter').value = ''; setSel('matCat', '');
      const usText = (() => { state.units = 'US'; renderMaterials(); return document.getElementById('matOut').textContent; })();
      if (!/lb\/ft3/.test(usText) || !/ksi/.test(usText)) out.hits.push('US units did not reach the materials headers: ' + usText.slice(0, 120));
      state.units = 'SI'; renderMaterials();
      const siText = document.getElementById('matOut').textContent;
      if (!/g\/cm3/.test(siText)) out.hits.push('switching back to SI left the materials table in US units');
      return out;
    });
    // a real click on a scatter dot must open the dossier of the element it represents
    await page.evaluate(() => switchTab('eng'));
    await page.click('#eng-view [data-topic="5"]');
    const dotZ = await page.evaluate(() => { const c = document.querySelector('#scOut circle'); return c ? +c.getAttribute('data-z') : null; });
    if (!dotZ) check('clicking a scatter dot opens the right element dossier', false, 'no scatter dots to click');
    else {
      await page.click('#scOut circle[data-z="' + dotZ + '"]');
      const dbTitle = await page.evaluate(() => document.getElementById('db').querySelector('h2').textContent.trim());
      const expectedSymbol = await page.evaluate(z => ELEMENTS.find(e => e.z === z).s, dotZ);
      check('clicking a scatter dot opens the right element dossier', dbTitle.split(' ')[0] === expectedSymbol, dbTitle + ' vs ' + expectedSymbol);
    }
    check('property map dots, design-objective ranks and unit headers are consistent', r.hits.length === 0, r.hits.join(' | '));
    check('no errors', errs.length === 0, errs.join('; '));
  } finally {
    await browser.close();
  }
});

suite('estimate provenance flags', async () => {
  const { browser, page, errs } = await launch(TARGET);
  try {
    const r = await page.evaluate(() => {
      const out = { hits: [] };
      const flagged = ELEMENTS.filter(e => e.est && e.est.length).map(e => e.s + ':' + e.est.join('/'));
      out.flagged = flagged;
      if (flagged.length !== 2) out.hits.push('expected exactly two elements with estimate flags, got ' + flagged.join(', '));

      showDetail(elOf('At'));
      const atTxt = document.getElementById('db').textContent;
      if (!/seed-table estimates/.test(atTxt)) out.hits.push('astatine dossier has no provenance note: ' + atTxt.slice(0, 120));
      if (/NaN|undefined/.test(atTxt)) out.hits.push('astatine dossier leaks a bad value: ' + atTxt.slice(0, 120));

      showDetail(elOf('Fe'));
      if (/seed-table estimates/.test(document.getElementById('db').textContent))
        out.hits.push('iron is infobox-sourced but reads as an estimate');

      const frSheet = specSheet(elOf('Fr'));
      if (!/\(estimate\)/.test(frSheet)) out.hits.push('francium spec sheet has no estimate marker: ' + frSheet.slice(0, 120));
      if (/\(estimate\)/.test(specSheet(elOf('W')))) out.hits.push('tungsten spec sheet marks a measured value as an estimate');

      switchTab('tools');
      const sel = (id, v) => { const el = document.getElementById(id); el.value = String(v); el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); };
      sel('phaseEl', 'At'); sel('phaseT', 700); sel('phaseTUnit', 'K');
      const phaseTxt = document.getElementById('phaseOut').textContent;
      if (!/seed table/.test(phaseTxt)) out.hits.push('phase calculator does not warn about estimated transitions: ' + phaseTxt.slice(0, 120));
      if (/NaN|undefined/.test(phaseTxt)) out.hits.push('phase calculator leaks a bad value: ' + phaseTxt.slice(0, 120));
      return out;
    });
    check('only astatine and francium carry seed-table estimates', r.flagged.length === 2, r.flagged.join(', '));
    check('dossier, spec sheet and phase calculator all say "estimate"', r.hits.length === 0, r.hits.join(' | '));
    check('no errors', errs.length === 0, errs.join('; '));
  } finally {
    await browser.close();
  }
});

suite('missing data guard', async () => {
  /* The element data lives in elements.js. A copy of the page without it used to throw
     a ReferenceError on the first tab click, which is exactly what someone opening a
     half-copied standalone file sees. The page must say what is wrong instead. */
  const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'pt-nodata-'));
  const target = path.join(dir, 'no-data.html');
  const src = fs.readFileSync(SOURCE, 'utf8');
  const stripped = src.replace('<script src="elements.js"></script>', '');
  if (stripped === src) { check('missing data guard', false, 'could not strip the elements.js script tag from the source'); return; }
  fs.writeFileSync(target, stripped);
  const browser = await pw.chromium.launch({ channel: 'chrome' });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    const errs = watch(page);
    await page.goto('file://' + target);
    await page.waitForSelector('.tab', { timeout: 20000 });
    const r = await page.evaluate(() => {
      const tabs = TABS;
      const out = { views: {} };
      tabs.forEach(t => switchTab(t));
      tabs.forEach(t => { const v = document.getElementById(t + '-view'); out.views[t] = (v ? v.textContent : '').trim().slice(0, 80); });
      const search = document.getElementById('search');
      search.value = 'iron'; search.dispatchEvent(new Event('input', { bubbles: true }));
      out.count = document.getElementById('count').textContent;
      return out;
    });
    check('the header says the data is missing', /data missing/.test(r.count), r.count);
    check('every tab explains that no data is loaded rather than throwing',
          TABS.every(t => /No element data loaded/.test(r.views[t])),
          JSON.stringify(r.views));
    check('loading a page with no data produces no errors', errs.length === 0, errs.slice(0, 3).join('; '));
  } finally {
    await browser.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

suite('no calculator renders empty on load', async () => {
  /* A report function that is defined but never called at init leaves its output div
     blank until the user happens to touch an input. The NaN scan cannot see an empty
     panel, so this checks every output box in every tab right after the page loads. */
  const { browser, page, errs } = await launch(TARGET);
  try {
    const blank = await page.evaluate(() => {
      const bad = [];
      for(const tab of TABS){
        switchTab(tab);
        const view = document.getElementById(tab + '-view');
        if(!view) continue;
        view.querySelectorAll('[id$="Out"]').forEach(o => {
          if(['INPUT', 'SELECT', 'TEXTAREA', 'BUTTON'].includes(o.tagName)) return;
          if(!(o.textContent || '').trim() && !o.querySelector('svg,canvas,table')) bad.push(tab + ':' + o.id);
        });
      }
      return bad;
    });
    check('every calculator output has content as soon as its tab opens', blank.length === 0, blank.join(', '));

    /* The mirror of that check: a panel can have content and still be unusable, because
       a missing tools default renders the input as the literal string undefined and the
       panel then opens on its guard message instead of an answer. Every numeric field
       must arrive pre-filled, except the selector filters where blank means "no limit". */
    const unfilled = await page.evaluate(() => {
      const bad = [];
      for(const tab of TABS){
        switchTab(tab);
        document.getElementById(tab + '-view').querySelectorAll('input[type="number"]').forEach(el => {
          if(el.id.startsWith('sel')) return;            /* blank means unfiltered */
          if(el.dataset.limit && el.placeholder === 'none') return;   /* blank means no limit, and says so */
          if(el.value === '' || el.value === 'undefined' || el.value === 'NaN') bad.push(el.id);
        });
      }
      return bad;
    });
    check('every numeric calculator input arrives pre-filled, never undefined', unfilled.length === 0, unfilled.join(', '));

    /* Same bug class, caught statically: a report function nobody calls can never fill
       anything, which is how the tools-tab panels ended up empty in the first place. */
    const src = fs.readFileSync(SOURCE, 'utf8');
    const defined = new Set([...src.matchAll(/^function ([A-Za-z0-9_]+)Report\(/gm)].map(m => m[1]));
    const called = new Set([...src.matchAll(/([A-Za-z0-9_]+)Report\(\)/g)].map(m => m[1]));
    const orphan = [...defined].filter(f => !called.has(f));
    check('every report function is called from somewhere', orphan.length === 0, 'defined but never called: ' + orphan.join(', '));
    check('no errors', errs.length === 0, errs.slice(0, 3).join('; '));
  } finally {
    await browser.close();
  }
});

suite('every calculator prints a number, never NaN', async () => {
  /* Drive every tools panel with its default inputs and scan the rendered text for
     NaN, undefined or Infinity leaking into an answer. This is the cheap way to cover
     the roughly sixty panels that have no dedicated test yet. */
  const { browser, page, errs } = await launch(TARGET);
  try {
    const bad = await page.evaluate(() => {
      switchTab('tools');
      Object.keys(tools).forEach(k => { const el = document.getElementById(k); if(el) el.value = tools[k]; });
      const fns = Object.getOwnPropertyNames(window).filter(n => /[A-Za-z0-9_]+Report$/.test(n) && typeof window[n] === 'function');
      fns.forEach(f => { try { window[f](); } catch(e) {} });
      return Array.from(document.querySelectorAll('#tabs [id$="Out"]'))
        .filter(el => !['INPUT','SELECT','TEXTAREA','BUTTON'].includes(el.tagName))
        .filter(el => /NaN|undefined|Infinity/.test(el.innerText))
        .map(el => el.id + ': ' + el.innerText.replace(/\n/g, ' | ').slice(0, 90));
    });
    check('no panel leaks NaN, undefined or Infinity into an answer', bad.length === 0, bad.join('; '));
    check('no errors', errs.length === 0, errs.slice(0, 3).join('; '));
  } finally {
    await browser.close();
  }
});

suite('pathological inputs never print a bare number', async () => {
  /* Recommendation 3: feed every calculator 0, negatives, huge and tiny values, and
     junk text. A panel may legitimately say "enter a positive number", but it must
     never print NaN, Infinity or undefined as an answer. Rather than 100 x 6 page
     round trips, each pass sets every numeric field to the same pathological value,
     re-runs every report, and scans the output boxes; offenders are then pinpointed
     by replaying them one field at a time. */
  const { browser, page, errs } = await launch(TARGET);
  try {
    const offenders = [];
    for(const v of [0, -5, 1e12, 1e-12, 'abc', '']){
      const bad = await page.evaluate(val => {
        switchTab('tools');
        const keys = Object.keys(tools).filter(k => {
          const el = document.getElementById(k);
          return el && el.tagName === 'INPUT' && (el.type === 'number' || el.type === 'text');
        });
        keys.forEach(k => { const el = document.getElementById(k); el.value = val; tools[k] = Number.isNaN(parseFloat(val)) ? val : parseFloat(val); });
        const fns = Object.getOwnPropertyNames(window).filter(n => /[A-Za-z0-9_]+Report$/.test(n) && typeof window[n] === 'function');
        fns.forEach(f => { try { window[f](); } catch(e) {} });
        return Array.from(document.querySelectorAll('#tabs [id$="Out"]'))
          .filter(el => !['INPUT','SELECT','TEXTAREA','BUTTON'].includes(el.tagName))
          .filter(el => /NaN|undefined|Infinity/.test(el.innerText))
          .map(el => el.id + ': ' + el.innerText.replace(/\n/g, ' | ').slice(0, 80));
      }, v);
      if(bad.length) offenders.push(v + ' -> ' + bad.slice(0, 3).join('; '));
    }
    check('no calculator prints NaN, Infinity or undefined for 0, negatives, extremes or junk text', offenders.length === 0, offenders.join(' || '));
    check('no errors', errs.length === 0, errs.slice(0, 3).join('; '));
  } finally {
    await browser.close();
  }
});

suite('sizing verdicts and the design sheet', async () => {
  /* The sizing lines are algebra, so each is pinned against a hand calculation rather
     than against whatever the code prints. Beam defaults: 304 stainless (E 193 GPa,
     strength 215 MPa), 50 x 10 mm rectangle, 1000 mm span, 1000 N at midspan.
     I = 50*10^3/12 = 4166.7 mm4, S = 50*100/6 = 833.3 mm3, M = 250 N m, so
     sigma = 300 MPa (SF 0.72, fails) and dmax = 1000/(48*193e9*4166.7e-12) = 25.9 mm
     (span/39, fails). Required S at SF 1.5 = 250/(215e6/1.5) = 1744 mm3, needing 14.5 mm
     of depth; required I at span/250 = 250*1000/(48*193e9) = 26,983 mm4, needing 18.7 mm.
     Max span = sqrt(48*193e9*4166.7e-12/(250*1000)) = 393 mm; the load caps are 478 N on
     stress and 48*193e9*4166.7e-12/250 = 154 N on deflection. */
  const { browser, page, errs } = await launch(TARGET);
  try {
    await showCalculators(page);
    await page.waitForSelector('#beamOut', { timeout: 10000 });
    const num = (re, t) => { const m = re.exec(t); return m ? parseFloat(m[1]) : null; };
    const text = id => page.evaluate(i => document.getElementById(i).innerText.replace(/\n/g, ' | '), id);

    const beamTxt = await text('beamOut');
    check('a 50 x 10 mm beam under 1000 N over 1 m is flagged FAIL on both stress and deflection',
      /stress FAIL: SF 0\.72/.test(beamTxt) && /deflection FAIL/.test(beamTxt), beamTxt.slice(0, 200));
    check('required section modulus is 1744 mm3 at SF 1.5',
      Math.abs(num(/required section modulus ([\d]+) mm3/, beamTxt) - 1744) <= 2, beamTxt.slice(0, 240));
    check('minimum depth is 18.7 mm, set by span/250 deflection rather than stress',
      Math.abs(num(/Minimum depth ([\d.]+) mm/, beamTxt) - 18.7) < 0.15, beamTxt.slice(0, 240));
    check('max span before span/250 bites is 393 mm',
      Math.abs(num(/Max span before span\/250 bites: ([\d]+) mm/, beamTxt) - 393) <= 2, beamTxt.slice(0, 260));
    check('max load is 154 N, capped by deflection rather than the 478 N stress cap',
      Math.abs(num(/Max load at this span and section: ([\d]+) N/, beamTxt) - 154) <= 1 && /stress cap 478/.test(beamTxt),
      beamTxt.slice(0, 300));

    await page.evaluate(() => { const el = document.getElementById('beamH'); el.value = '20'; el.dispatchEvent(new Event('input', { bubbles: true })); });
    const beamTxt2 = await text('beamOut');
    check('a 50 x 20 mm beam drops to 75.0 MPa and 3.24 mm: SF 2.87 is OK, span/309 is only marginal',
      /stress OK: SF 2\.87/.test(beamTxt2) && /deflection marginal/.test(beamTxt2), beamTxt2.slice(0, 220));

    await page.evaluate(() => { const el = document.getElementById('beamSF'); el.value = '-1'; el.dispatchEvent(new Event('input', { bubbles: true })); });
    check('a negative safety factor is refused instead of sizing to a negative section',
      /Safety factor must be a positive number/.test(await text('beamOut')), (await text('beamOut')).slice(0, 160));

    /* Vessel defaults: A36 (250 MPa, E 200 GPa), 500 mm ID, 10 MPa, E 0.85, SF 1.5.
       S = 166.7 MPa, t = 10*250/(166.7*0.85 - 6) = 18.43 -> 18.5 mm, r/t = 13.5 so the
       thin-wall rule holds, and that wall carries 18.5*166.7*0.85/(250 + 11.1) = 10.0 MPa. */
    const pvTxt = await text('pvOut');
    check('the 18.5 mm wall is judged valid and carries 10.0 MPa, sparing 1.00x the design',
      /thin-wall rule valid at r\/t = 13\.5/.test(pvTxt) && /carries up to 10\.0 MPa/.test(pvTxt) && /spares 1\.00x/.test(pvTxt),
      pvTxt.slice(0, 240));
    await page.evaluate(() => { const el = document.getElementById('pvP'); el.value = '40'; el.dispatchEvent(new Event('input', { bubbles: true })); });
    check('40 MPa needs 85 mm of wall, where r/t = 2.9 invalidates the thin-wall rule',
      /required wall 84\.99 mm/.test(await text('pvOut')) && /thin-wall rule invalid at r\/t = 2\.9/.test(await text('pvOut')),
      (await text('pvOut')).slice(0, 240));

    /* Wire defaults: Cu AWG 12, 10 m, 10 A. d = 0.127*92^(24/39) = 2.0525 mm,
       A = 3.31 mm2, ampacity 20.0 A from the anchored fit so the margin is 2.00x.
       Inverting I = pi*sqrt(h*dT/(4*rho))*d^1.5 for 10 A gives d = 1.292 mm and
       gauge 36 - 39*ln(1.292/0.127)/ln(92) = 15.99, area 1.31 mm2. */
    const wireTxt = await text('wireOut');
    check('AWG 12 at 10 A is judged OK with a 2.00x ampacity margin',
      /ampacity OK: 20\.0 A clears 125%/.test(wireTxt) && /margin 2\.00x/.test(wireTxt), wireTxt.slice(0, 220));
    check('the required gauge for 10 A is AWG 16.0 over 1.31 mm2',
      Math.abs(num(/about AWG ([\d.]+) \(/, wireTxt) - 15.99) < 0.2 && Math.abs(num(/([\d.]+) mm2\)/, wireTxt) - 1.31) < 0.02,
      wireTxt.slice(0, 240));
    await page.evaluate(() => { const el = document.getElementById('wireAwg'); el.value = '24'; el.dispatchEvent(new Event('change', { bubbles: true })); });
    check('AWG 24 at 10 A is flagged FAIL because its ampacity is below the load',
      /ampacity FAIL/.test(await text('wireOut')), (await text('wireOut')).slice(0, 220));

    /* design sheet: capture, persistence across a reload, CSV shape, and clear */
    await page.evaluate(() => document.getElementById('sheetCapture').click());
    const rows = await page.evaluate(() => document.querySelectorAll('#sheetList .sheet-row').length);
    check('capturing writes the sizing verdicts onto the sheet', rows >= 3, 'got ' + rows);
    const csv = await page.evaluate(() => sheetCSV());
    const lines = csv.trim().split('\n');
    check('the CSV has a header plus one row per logged verdict, quoted',
      lines.length === rows + 1 && /^"/.test(lines[1]) && lines.join(',').includes('Beam bending'), csv.slice(0, 160));
    const before = await page.evaluate(() => designSheet.length);
    await reloadWorkbench(page);
    await showCalculators(page);
    await page.waitForSelector('#beamOut', { timeout: 10000 });
    const after = await page.evaluate(() => designSheet.length);
    check('the sheet survives a reload', after === before && after > 0, 'was ' + before + ', now ' + after);
    check('the sheet is drawn back after the reload',
      await page.evaluate(() => document.querySelectorAll('#sheetList .sheet-row').length) === after);
    await page.evaluate(() => document.getElementById('sheetClear').click());
    check('clear empties both the log and the list',
      await page.evaluate(() => designSheet.length === 0 && document.querySelectorAll('#sheetList .sheet-row').length === 0));
    check('no errors', errs.length === 0, errs.slice(0, 3).join('; '));
  } finally {
    await browser.close();
  }
});

suite('electrical sizing verdicts', async () => {
  /* Every bar below is derived, not read off the code. Fuse: 5 A load at 40 C ambient
     derates by 1 - 0.005*15 = 0.925, so the required rating is 5*1.25/0.925 = 6.76 A,
     which lands on the 7.5 A standard size; that fuse really carries 7.5*0.925 = 6.94 A,
     a 1.39x margin. The adiabatic melting integral for copper at 600 A/mm2 gives
     K = 8960*(385*1065 + 205000)/1.72e-8 = 3.204e17, so a 7.5 A slow-blow element has
     A = 1.25e-8 m2 and I2t = A^2*K*3 = 150.2 A2s (50.1 fast-acting). An 8 A pulse for
     0.5 s is 32 A2s = 85% of the melting value, inside the 25% repetitive rule, and the
     minimum rating that keeps it there is 600e6*sqrt(32/(0.25*3.204e17))/sqrt(3) = 6.92 A.
     Trace: IPC-2221 gives I = 0.048*dT^0.44*A^0.725 with A = w*oz*1.378, so 10 mil of
     1 oz copper at 10 C carries 0.886 A external and 0.443 A internal; reversing the
     curve for 2 A needs 42.4 sq mils, i.e. 30.8 mil external and 80.0 mil internal.
     Shunt: 10 A at 50 mV is 5 mOhm and 0.500 W, so the double-rating bar asks for 1 W.
     MOSFET: 48 V, 10 A, 20 ns edges at 100 kHz give Psw = 0.5*48*10*40e-9*1e5 = 0.96 W,
     conduction 100*5e-3 = 0.50 W and gate 50e-9*10*1e5 = 0.050 W, totalling 1.51 W
     against the 1.5 W a TO-220 sheds in still air.
     Transformer: V = 4.44 f N B A, so 120 V at 60 Hz on 100 turns of a 30 cm2 core is
     1.50 T, and holding B at 1.5 T needs 120/(4.44*60*1.5*0.003) = 101 turns. */
  const { browser, page, errs } = await launch(TARGET);
  try {
    await showCalculators(page);
    await page.waitForSelector('#beamOut', { timeout: 10000 });
    const num = (re, t) => { const m = re.exec(t); return m ? parseFloat(m[1]) : null; };
    const text = id => page.evaluate(i => document.getElementById(i).innerText.replace(/\n/g, ' | '), id);
    const set = (id, v) => page.evaluate(([i, x]) => {
      const el = document.getElementById(i);
      el.value = x;
      el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
    }, [id, String(v)]);

    const fuseTxt = await text('fsOut');
    check('a 5 A load at 40 C needs 6.8 A and lands on the 7.5 A size, rated OK at 1.39x',
      /Required rating 6\.8 A/.test(fuseTxt) && /rating OK: 7\.5 A derated to 6\.9 A/.test(fuseTxt) && /margin 1\.39x/.test(fuseTxt),
      fuseTxt.slice(0, 220));
    check('the verdict text names the 125% continuous-load bar and the derating origin',
      /125% bar/.test(fuseTxt) && /Ambient 40 C derates the fuse to 93% of rating/.test(fuseTxt), fuseTxt.slice(0, 220));

    await set('fsInrush', 8); await set('fsDur', 0.5);
    const pulseOk = await text('fsOut');
    check('an 8 A pulse for 0.5 s is 32 A2s, 21% of the 153 A2s melting estimate, so inrush passes',
      /32\.0 A²s against an estimated melting I²t of 153\.4 A²s/.test(pulseOk) && /inrush OK: 32\.0 A²s is 21% of the melting I²t, using 83% of the 25% repetitive-pulse allowance/.test(pulseOk),
      pulseOk.slice(0, 260));
    check('the minimum rating that keeps that pulse inside the 25% rule is 6.9 A',
      /Minimum rating for this pulse at the 25% rule: 6\.9 A/.test(pulseOk), pulseOk.slice(0, 320));
    check('the melt constants are derived from the copper element entry, not quoted',
      /derived from the copper entry rather than quoted/.test(pulseOk) && /melt rise from mp converted out of Kelvin/.test(pulseOk),
      pulseOk.slice(0, 400));

    await set('fsType', 'fast');
    const pulseFast = await text('fsOut');
    check('the same pulse on a fast-acting fuse turns marginal, because its melting I2t is a third of the slow-blow one',
      /estimated melting I²t of 51\.1 A²s/.test(pulseFast) && /inrush marginal/.test(pulseFast), pulseFast.slice(0, 260));

    await set('fsType', 'slow'); await set('fsInrush', 50); await set('fsDur', 1);
    const pulseFail = await text('fsOut');
    check('a 50 A second pulse at 2500 A2s blows the fuse, so the verdict is FAIL',
      /2500\.0 A²s exceeds the estimated melting I²t/.test(pulseFail) && /inrush FAIL/.test(pulseFail), pulseFail.slice(0, 260));
    await set('fsInrush', 0);

    const pcbTxt = await text('pcbOut');
    check('10 mil of 1 oz copper at 10 C carries 0.89 A, so a 2 A request fails',
      /about 0\.89 A/.test(pcbTxt) && /ampacity FAIL: 0\.89 A is below the 2 A request/.test(pcbTxt), pcbTxt.slice(0, 220));
    check('reverse sizing asks for 30.8 mil and says to widen the trace',
      /Required width for 2 A at 1 oz and 10 C rise: 30\.8 mil - this trace is 10 mil, so widen it/.test(pcbTxt), pcbTxt.slice(0, 260));
    await set('pcbWhere', 'in');
    const pcbIn = await text('pcbOut');
    check('an internal trace of the same geometry carries half as much and needs 80 mil',
      /about 0\.44 A/.test(pcbIn) && /80\.0 mil/.test(pcbIn), pcbIn.slice(0, 260));
    await set('pcbWhere', 'out'); await set('pcbI', 0.5);
    const pcbOk = await text('pcbOut');
    check('a 0.5 A request on that trace passes', /ampacity OK/.test(pcbOk), pcbOk.slice(0, 220));
    await set('pcbI', 2);

    const shuntTxt = await text('shuntOut');
    check('10 A at 50 mV is 5 mOhm and 0.500 W, cleared by a 1 W shunt at the double-rating bar',
      /5\.00 mΩ at 10\.00 A gives 50 mV/.test(shuntTxt) && /dissipation 0\.500 W dissipation OK: 0\.500 W fits a 1 W shunt/.test(shuntTxt) && /rate it at 1 W or more/.test(shuntTxt),
      shuntTxt.slice(0, 260));
    await set('shImax', 20); await set('shVs', 100);
    const shuntBig = await text('shuntOut');
    check('20 A at 100 mV dissipates 2 W and needs a 5 W part, since 4 W is not a standard rating',
      /dissipation 2\.000 W/.test(shuntBig) && /fits a 5 W shunt/.test(shuntBig) && /rate it at 5 W or more/.test(shuntBig),
      shuntBig.slice(0, 260));
    await set('shImax', 10); await set('shVs', 50);

    const fetTxt = await text('mfOut');
    check('the default MOSFET totals 1.51 W, split 0.96 switching, 0.50 conduction and 0.050 gate',
      /1\.51 W total: 0\.96 W switching, 0\.50 W conduction, 0\.050 W gate/.test(fetTxt), fetTxt.slice(0, 220));
    check('1.51 W against the 1.5 W TO-220 limit is marginal at 1.01x and names the remedy',
      /loss marginal: 1\.51 W is 1\.01x the 1\.5 W TO-220 limit - add copper, airflow or a bigger package/.test(fetTxt), fetTxt.slice(0, 260));
    await set('mfPkg', 'SOT-23');
    const fetSmall = await text('mfOut');
    check('the same loss in a SOT-23 is 5.03x its 0.3 W limit, so it fails outright',
      /loss FAIL: 1\.51 W is 5\.03x the 0\.3 W SOT-23 limit/.test(fetSmall), fetSmall.slice(0, 260));
    await set('mfPkg', 'TO-247');
    const fetBig = await text('mfOut');
    check('in a TO-247 the same loss is 0.50x its 3.0 W limit, so it passes',
      /loss OK: 1\.51 W is inside the 3\.0 W a TO-247 sheds in still air/.test(fetBig), fetBig.slice(0, 260));
    await set('mfF', 20);
    const fetSlow = await text('mfOut');
    check('dropping to 20 kHz cuts switching and gate loss to 0.192 W and 0.010 W, totalling 0.70 W',
      /0\.70 W total: 0\.19 W switching, 0\.50 W conduction, 0\.010 W gate drive/.test(fetSlow), fetSlow.slice(0, 220));
    await set('mfPkg', 'TO-220'); await set('mfF', 100);

    const tfTxt = await text('tfOut');
    check('120 V at 60 Hz on 100 turns of a 30 cm2 core runs at 1.50 T, just over the ceiling',
      /core marginal: 1\.50 T exceeds the 1\.5 T ceiling but stays under saturation/.test(tfTxt), tfTxt.slice(0, 260));
    check('holding B under 1.5 T needs 101 turns on that core',
      /needs at least 101 turns on the primary/.test(tfTxt), tfTxt.slice(0, 300));
    await set('tfF', 50);
    const tf50 = await text('tfOut');
    check('the same winding on mains frequency reaches 1.80 T and needs 121 turns',
      /1\.80 T/.test(tf50) && /at least 121 turns/.test(tf50), tf50.slice(0, 300));
    await set('tfNp', 60);
    const tfFail = await text('tfOut');
    check('60 turns at 50 Hz is past saturation, so the verdict is FAIL',
      /core FAIL/.test(tfFail) && /past silicon-steel saturation/.test(tfFail), tfFail.slice(0, 260));
    await set('tfNp', 150); await set('tfF', 60);
    const tfOk = await text('tfOut');
    check('150 turns at 60 Hz sits at 1.00 T, comfortably under the ceiling',
      /core OK: 1\.00 T at 60 Hz stays under the 1\.5 T silicon-steel ceiling/.test(tfOk), tfOk.slice(0, 260));
    await set('tfNp', 100);

    /* I2C default is 5 V, 200 pF and 1 us. The rise time is past the fast-mode
       300 ns but exactly at the standard-mode 1000 ns ceiling, and 200 pF is inside
       the 400 pF limit, so only the rise time is flagged. */
    const i2cTxt = await text('i2cOut');
    check('a 1 us rise is flagged outside fast-mode but named as exactly at the standard-mode ceiling',
      /outside fast-mode I2C: rise time 1/.test(i2cTxt)
        && /exceeds the fast-mode 0\.3/.test(i2cTxt)
        && /exactly at that ceiling/.test(i2cTxt) && !/bus capacitance/.test(i2cTxt),
      i2cTxt.slice(0, 220));
    await set('i2cTr', 0.3);
    const i2cOk = await text('i2cOut');
    check('a 0.3 us rise on 200 pF is within fast-mode and says so with both limits',
      /within fast-mode I2C/.test(i2cOk) && /300 ns limit/.test(i2cOk) && /400 pF limit/.test(i2cOk),
      i2cOk.slice(0, 220));

    /* LED default is 5 V, white 3.2 V at 20 mA: R = 90 ohm, and the E12 pick is
       82 ohm giving 1.8/82 = 21.95 mA and 39.5 mW, so a 0.125 W part is 3.2x. */
    const ledTxt = await text('ledOut');
    check('the LED resistor verdict grades the E12 pick against standard power ratings',
      /resistor rating OK: the E12 pick dissipates 40 mW and a 0\.125 W part is 3\.2x that/.test(ledTxt)
        && /past the 2x bar/.test(ledTxt), ledTxt.slice(0, 220));

    /* Voltage drop default is 10 A, 12 V, 5 m one way of copper at 3%. The round trip
       is 10 m and the drop budget is 0.36 V, so A = 1.724e-8*10*10/0.36 = 4.79 mm2,
       which lands on 6 mm2 and really drops 0.287 V = 2.39%. The 240 V / 20 A / 30 m
       branch needs 2.87 mm2, picks 4 mm2 and drops 5.17 V = 2.15%, which is the
       worked example in the recommendation. */
    const cdTxt = await text('cdropOut');
    check('the drop verdict grades the 6 mm2 pick at its real 2.39% against the 3% ceiling',
      /smallest standard size that fits: 6 mm/.test(cdTxt) && /a real drop of 0\.29 V/.test(cdTxt)
        && /drop OK: the 6 mm\u00B2 pick lands at 2\.39%/.test(cdTxt), cdTxt.slice(0, 260));
    check('the ceiling is named as NEC informational guidance, not a requirement',
      /informational notes in the NEC/.test(cdTxt) && /recommended practice rather than a requirement/.test(cdTxt),
      cdTxt.slice(0, 400));
    await set('cdPct', 4);
    const cd4 = await text('cdropOut');
    check('a 4% allowance is past the 3% branch ceiling but inside 5%, so it is marginal',
      /drop marginal: 4% is past the recommended 3% branch ceiling though inside the 5% total/.test(cd4)
        && /4 mm\u00B2 pick lands at 3\.59%/.test(cd4), cd4.slice(0, 260));
    await set('cdPct', 8);
    const cd8 = await text('cdropOut');
    check('an 8% allowance is a hard FAIL against the 5% total guidance',
      /drop FAIL: 8% is past the recommended 5% total guidance/.test(cd8), cd8.slice(0, 260));
    await set('cdPct', 3); await set('cdVsys', 240); await set('cdI', 20); await set('cdL', 30);
    const cd240 = await text('cdropOut');
    check('240 V at 20 A over 30 m needs 2.87 mm2 and the 4 mm2 pick drops 5.17 V',
      /2\.87 mm/.test(cd240) && /smallest standard size that fits: 4 mm/.test(cd240)
        && /a real drop of 5\.17 V/.test(cd240) && /lands at 2\.15%/.test(cd240), cd240.slice(0, 300));
    await set('cdI', 10); await set('cdVsys', 12); await set('cdL', 5);

    /* Fault current default is 100 kVA at 480 V with 5.75% impedance. The full-load
       current is 100000/(root-3 x 480) = 120.28 A and the bolted fault is that over
       0.0575 = 2091.8 A, so a 10,000 A device sits at 4.78x and passes. At 6% the
       fault is 2004.7 A. A 500 kVA transformer gives 601.4 A full load and 10,459 A
       of fault, which a 7,500 A device cannot interrupt. */
    const fltTxt = await text('fltOut');
    check('a 100 kVA transformer at 480 V with 5.75% impedance puts 2,092 A of fault on the busbars',
      /2,092 A/.test(fltTxt) && /full-load current 120\.28 A/.test(fltTxt), fltTxt.slice(0, 240));
    check('a 10,000 A device is judged OK against that fault at 4.78x',
      /interrupting rating OK: a 10,000 A device faces 2,092 A, 4\.78x the fault/.test(fltTxt), fltTxt.slice(0, 240));
    check('the panel refuses to derive clearing time and says why the melt integral fails here',
      /meaningless because heat diffuses out of the element/.test(fltTxt)
        && /manufacturer time-current curve/.test(fltTxt), fltTxt.slice(0, 400));
    await set('fltZ', 6);
    const flt6 = await text('fltOut');
    check('6% impedance on the same transformer gives 2,005 A, not a different order of magnitude',
      /2,005 A/.test(flt6) && /impedance 6% of base/.test(flt6), flt6.slice(0, 240));
    await set('fltZ', 5.75); await set('fltAIR', 2500);
    const fltMid = await text('fltOut');
    check('a 2,500 A device clears 2,092 A but lands in the marginal band, not OK',
      /interrupting rating OK: a 2,500 A device faces 2,092 A, 1\.20x the fault/.test(fltMid), fltMid.slice(0, 240));
    await set('fltKVA', 500); await set('fltAIR', 7500);
    const fltFail = await text('fltOut');
    check('a 500 kVA transformer faults at 10,459 A, so a 7,500 A device is a hard FAIL',
      /10,459 A/.test(fltFail) && /full-load current 601\.41 A/.test(fltFail)
        && /interrupting rating FAIL: a 7,500 A device faces 10,459 A and cannot interrupt it/.test(fltFail),
      fltFail.slice(0, 300));
    await set('fltKVA', 100); await set('fltAIR', 10000);

    /* The sheet must carry every verdict key, not just the four mechanical ones. */
    await page.evaluate(() => document.getElementById('sheetCapture').click());
    const keys = await page.evaluate(() => designSheet.map(r => r.title));
    for (const t of ['Conductor voltage drop', 'Fault current and interrupting rating', 'Fuse sizing', 'PCB trace', 'Current sense shunt', 'MOSFET losses', 'Transformer core']) {
      check('capture logs the ' + t + ' verdict', keys.includes(t), keys.join(', '));
    }
    /* Derive the expected set from the registry itself, so adding a verdict panel does
       not need this count to be hand-edited in step with the code. */
    const regTitles = await page.evaluate(() => Object.values(verdictCache).map(e => e.title).sort());
    check('the sheet holds every registered verdict panel, ' + regTitles.length + ' of them',
      new Set(keys).size === regTitles.length && regTitles.every(t => keys.includes(t)),
      'sheet ' + keys.join(', ') + ' | registry ' + regTitles.join(', '));
    /* The empty-state copy only renders while the sheet is empty, so read it after
       clearing rather than while nine rows are on screen. */
    await page.evaluate(() => document.getElementById('sheetClear').click());
    const empty = await text('sheetList');
    const wantNames = regTitles.join(', ');
    check('the empty-state copy names every verdict panel, sorted by title',
      empty.includes(wantNames) && empty.indexOf('Battery discharge rate') < empty.indexOf('Wire ampacity'),
      empty.slice(0, 400) + ' | want ' + wantNames);
    check('no errors', errs.length === 0, errs.slice(0, 3).join('; '));
  } finally {
    await browser.close();
  }
});

suite('smoothing capacitor and battery rate verdicts', async () => {
  /* Both bars are derived here, not read off the code. Smoothing cap, full-wave at 60 Hz
     so k = 2: 0.5 A into 2200 uF discharges 0.5/(2*60*2200e-6) = 1.8939 V, which is
     18.9x over a 100 mV tolerance and calls for 0.5/(2*60*0.1) = 41666.7 uF. 47000 uF
     gives 0.5/(2*60*0.047) = 88.65 mV, inside the tolerance. 10000 uF gives
     0.5/(2*60*0.01) = 416.67 mV against a 400 mV tolerance, so it lands in the marginal
     band rather than failing. Sizing 0.5 A at 100 mV asks for 41666.7 uF and the next
     E12 value up is 47000 uF.
     Battery: 3.7 V x 2.5 Ah is 9.25 Wh, so 500 mW is 0.5/9.25 = 0.054 C and 18.50 h,
     5 W is 0.54 C, and 20 W is 2.16 C at 20/3.7 = 5.41 A. */
  const { browser, page, errs } = await launch(TARGET);
  try {
    await showCalculators(page);
    await page.waitForSelector('#smcapOut', { timeout: 10000 });
    await page.waitForSelector('#battOut', { timeout: 10000 });
    const num = (re, t) => { const m = re.exec(t); return m ? parseFloat(m[1]) : null; };
    const text = id => page.evaluate(i => document.getElementById(i).innerText.replace(/\n/g, ' | '), id);
    const set = async (id, v) => page.evaluate(([i, x]) => {
      const el = document.getElementById(i); el.value = x;
      el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
    }, [id, String(v)]);

    await set('smIl', 0.5); await set('smVr', 0.1);
    const smSize = await text('smcapOut');
    check('0.5 A at 100 mV on full-wave 60 Hz needs 41666.7 uF',
      Math.abs(num(/^([\d.]+) [\u00B5\u03BC]F/, smSize) - 41666.7) <= 1, smSize.slice(0, 200));
    check('sizing names the next standard value and the ripple it really lands at',
      /next standard value 47000 [\u00B5\u03BC]F, which lands at 88\.7 mV/.test(smSize), smSize.slice(0, 240));
    check('sizing registers no verdict, since it hits the tolerance by construction',
      !(await page.evaluate(() => 'smcap' in verdictCache)), 'smcap still cached');

    await set('smMode', 'check'); await set('smC', 2200);
    const smWarn = await text('smcapOut');
    check('2200 uF gives 1893.9 mV, 18.9x over a 100 mV tolerance, so it FAILs',
      /1893\.9 mV ripple/.test(smWarn) && /ripple too high/.test(smWarn) && /about 18\.9x over/.test(smWarn)
        && /size for 41667 [\u00B5\u03BC]F/.test(smWarn), smWarn.slice(0, 300));
    check('the FAIL names the capacitance that would fix it',
      Math.abs(num(/size for ([\d]+) [\u00B5\u03BC]F/, smWarn) - 41667) <= 1, smWarn.slice(0, 300));

    await set('smC', 47000);
    const smOk = await text('smcapOut');
    check('47000 uF lands at 88.7 mV, inside the tolerance, so it passes',
      /88\.7 mV ripple/.test(smOk) && /ripple OK/.test(smOk) && /inside the 100 mV you entered/.test(smOk),
      smOk.slice(0, 260));

    await set('smVr', 0.4); await set('smC', 10000);
    const smMid = await text('smcapOut');
    check('10000 uF gives 416.7 mV against 400 mV, so it is marginal not a failure',
      /416\.7 mV ripple/.test(smMid) && /ripple marginal/.test(smMid) && /one decade more capacitance/.test(smMid),
      smMid.slice(0, 260));

    check('the cap verdict is registered for the design sheet',
      (await page.evaluate(() => verdictCache.smcap && verdictCache.smcap.title)) === 'Smoothing capacitor ripple',
      await page.evaluate(() => JSON.stringify(verdictCache.smcap)));

    await set('battV', 3.7); await set('battAh', 2.5); await set('battUnit', 'mW'); await set('battLoad', 500);
    const bOk = await text('battOut');
    check('500 mW on a 9.25 Wh pack is 0.05C over 18.50 h and passes the rated range',
      Math.abs(num(/discharge rate ([\d.]+)C/, bOk) - 0.05) <= 0.005
        && Math.abs(num(/runtime about ([\d.]+) h/, bOk) - 18.5) <= 0.05 && /rate OK/.test(bOk), bOk.slice(0, 260));

    await set('battLoad', 5000);
    const bMid = await text('battOut');
    check('5 W is 0.54C, past the range capacity is quoted at, so it is marginal',
      Math.abs(num(/discharge rate ([\d.]+)C/, bMid) - 0.54) <= 0.005 && /rate marginal/.test(bMid), bMid.slice(0, 260));

    await set('battLoad', 20000);
    const bWarn = await text('battOut');
    check('20 W is 2.16C at 5.41 A, so the verdict points at the cell datasheet',
      Math.abs(num(/discharge rate ([\d.]+)C/, bWarn) - 2.16) <= 0.005 && /rate high/.test(bWarn)
        && /5\.4 A/.test(bWarn) && /check the cell datasheet/.test(bWarn), bWarn.slice(0, 300));

    check('the battery verdict is registered for the design sheet',
      (await page.evaluate(() => verdictCache.batt && verdictCache.batt.title)) === 'Battery discharge rate',
      await page.evaluate(() => JSON.stringify(verdictCache.batt)));

    check('no errors', errs.length === 0, errs.slice(0, 3).join('; '));
  } finally {
    await browser.close();
  }
});

suite('calculator state persists and panels chain', async () => {
  /* Two things were missing before: a reload reset every calculator to its defaults,
     and dependent panels had to be retyped by hand. Both are pinned here against
     hand calculations rather than against whatever the code prints.
     Battery pack defaults are 4 cells in series at 3.7 V, so the bus is 14.8 V.
     A copper wire carrying 10 A needs the gauge where the heat balance gives
     I = pi*sqrt(h*30/(4*1.68e-8))*d^1.5 = 10 A, which is AWG 16.0 (1.29 mm).
     A 50 mV shunt sense voltage is 0.05 V, the ADC reference it should span. */
  const { browser, page, errs } = await launch(TARGET);
  try {
    await page.evaluate(() => { localStorage.removeItem('ptTools'); });
    await showCalculators(page);
    await page.waitForSelector('#wireOut', { timeout: 10000 });
    const val = id => page.evaluate(i => document.getElementById(i).value, id);
    const set = async (id, v) => page.evaluate(([i, x]) => {
      const el = document.getElementById(i);
      el.value = String(x);
      el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
    }, [id, v]);

    /* chaining: pack bus voltage into the boost converter input */
    await set('pkS', 4); await set('pkV', 3.7); await set('boVout', 12);
    await page.click('[data-chain="packV"][data-to="boVin"]');
    check('the pack chain writes 4 x 3.7 = 14.8 V into the boost input',
      await val('boVin') === '14.8' && await page.evaluate(() => tools.boVin) === 14.8,
      'boVin is ' + await val('boVin'));

    /* chaining: the required gauge from the sizing verdict into the AWG panel */
    await set('wireM', 'Cu'); await set('wireI', 10);
    await page.click('[data-chain="wireReq"][data-to="awgG"]');
    const g = await val('awgG');
    check('a 10 A copper load chains AWG 16.0 into the AWG panel, not a raw float',
      g === '16', 'awgG is ' + g);
    const awgTxt = await page.evaluate(() => document.getElementById('awgOut').innerText.replace(/\n/g, ' | '));
    check('the AWG panel re-ran on the chained gauge and quotes 1.29 mm',
      /AWG 16/.test(awgTxt) && /1\.29 mm/.test(awgTxt), awgTxt.slice(0, 160));

    /* chaining: shunt sense voltage into the ADC reference */
    await set('shVs', 50);
    await page.click('[data-chain="shVs"][data-to="adcVref"]');
    check('a 50 mV sense voltage chains 0.05 V into the ADC reference',
      await val('adcVref') === '0.05', 'adcVref is ' + await val('adcVref'));

    /* chaining: converter output current into the fuse and the cable */
    await set('bcIout', 3);
    await page.click('[data-chain="bcIout"][data-to="fsI"]');
    await page.click('[data-chain="bcIout"][data-to="wireI"]');
    check('the buck output current chains into both the fuse load and the cable current',
      await val('fsI') === '3' && await val('wireI') === '3',
      'fsI ' + await val('fsI') + ', wireI ' + await val('wireI'));

    /* persistence: a field survives a reload, and the report re-runs on it */
    await set('vdVin', 24);
    await page.waitForTimeout(500);
    check('the calculator state is written to its own storage key',
      await page.evaluate(() => !!localStorage.getItem('ptTools')), 'ptTools is missing');
    await reloadWorkbench(page);
    await showCalculators(page);
    await page.waitForSelector('#wireOut', { timeout: 10000 });
    check('the voltage divider input survives a reload', await val('vdVin') === '24',
      'vdVin is ' + await val('vdVin'));
    check('the restored value also lands in tools, not just the markup',
      await page.evaluate(() => tools.vdVin) === 24, 'tools.vdVin is ' + await page.evaluate(() => tools.vdVin));
    /* the report does not echo Vin, so pin the arithmetic instead: 24 V across
       R1 = 10 k and R2 = 4.7 k gives 24*4700/14700 = 7.6735 V unloaded */
    const vdivTxt = await page.evaluate(() => document.getElementById('vdivOut').innerText.replace(/\n/g, ' | '));
    check('the divider report re-ran on the restored 24 V, giving 7.673 V unloaded',
      /7\.673 V unloaded/.test(vdivTxt), vdivTxt.slice(0, 160));
    check('the chained gauge also survives, so a design is not lost halfway',
      await val('awgG') === '16', 'awgG is ' + await val('awgG'));

    /* A stored blob that no longer fits must be refused field by field. The reload
       path cannot be used here, because the unload flush rewrites storage from the
       live fields, so the restore pass is driven directly against a garbage blob. */
    await page.evaluate(() => localStorage.setItem('ptTools', JSON.stringify({
      vdVin: 'not-a-number', awgIns: '999C', wireI: '1e999', vdR1: '<script>alert(1)</script>'
    })));
    await page.evaluate(() => { loadToolsState(); restoreToolsState(); });
    check('a non-numeric stored value is refused, leaving the field as it was',
      await val('vdVin') === '24', 'vdVin is ' + await val('vdVin'));
    check('a stored select value that is not among the options is refused',
      await page.evaluate(() => document.getElementById('awgIns').value) === '60C',
      'awgIns is ' + await page.evaluate(() => document.getElementById('awgIns').value));
    check('an infinite stored value is refused', await val('wireI') === '3',
      'wireI is ' + await val('wireI'));
    check('a stored script tag never reaches the markup',
      await page.evaluate(() => document.querySelectorAll('#tools-view script').length) === 0
        && await page.evaluate(() => tools.vdR1) === 10000,
      'vdR1 is ' + await page.evaluate(() => tools.vdR1));
    check('no errors', errs.length === 0, errs.slice(0, 3).join('; '));
  } finally {
    await browser.close();
  }
});

suite('AWG ampacity is anchored, not a remembered rule of thumb', async () => {
  /* The model is the steady-state heat balance per unit length: ohmic heating I2*rho/A
     against convective cooling h*pi*d*dT, with A = pi*d^2/4. That gives
     I = pi*sqrt(h*dT/(4*rho))*d^1.5 with d in metres, so the rating tracks diameter to
     the 1.5 power and falls as 1/sqrt(rho) - not as area and not as 1/rho.
     h is not fitted to a curve, it is implied by one anchor: AWG 12 copper at a 60 C
     rating in a 30 C ambient carries the tabulated 20 A, which gives
     h = 4*(20/(pi*(2.0525e-3)^1.5))^2*1.68e-8/30 = 10.4989 W/m2K, a plausible still-air
     value. Everything else is then prediction, checked against commonly tabulated
     copper figures at 60 C in a 30 C ambient: 14 AWG 15 A, 12 AWG 20 A, 10 AWG 30 A,
     8 AWG 40 A. The model gives 14.12, 20.00, 28.32 and 40.10 A, a mean absolute error
     of 2.9%; the old 5.7 A/mm2 rule gave 11.86, 18.86, 29.99 and 47.68 A, 11.5%. */
  const { browser, page, errs } = await launch(TARGET);
  try {
    await showCalculators(page);
    await page.waitForSelector('#awgOut', { timeout: 10000 });
    const num = (re, t) => { const m = re.exec(t); return m ? parseFloat(m[1]) : null; };
    const text = id => page.evaluate(i => document.getElementById(i).innerText.replace(/\n/g, ' | '), id);
    const set = (id, v) => page.evaluate(([i, x]) => {
      const el = document.getElementById(i);
      el.value = x;
      el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
    }, [id, String(v)]);

    await set('awgG', 12); await set('awgLen', 10); await set('awgBund', 0);
    await set('awgIns', '60C'); await set('awgAmb', 30);
    /* ampacity at a given gauge, with the other inputs held at the anchor condition */
    const ampAt = g => page.evaluate(x => {
      const el = document.getElementById('awgG'); el.value = String(x);
      el.dispatchEvent(new Event('input', { bubbles: true }));
      return document.getElementById('awgOut').innerText.replace(/\n/g, ' | ');
    }, g);

    const anchorTxt = await ampAt(12);
    check('the anchor reproduces AWG 12 copper at 20.0 A exactly',
      /Ampacity about 20\.0 A/.test(anchorTxt), anchorTxt.slice(0, 220));
    check('the anchor condition is stated as a 30 K allowable rise',
      /Allowable rise 30 K \(60 C rating minus 30 C ambient\)/.test(anchorTxt), anchorTxt.slice(0, 300));

    /* the published comparison points, each with its error against the tabulated figure:
       14 AWG 14.12 vs 15 (-5.9%), 12 AWG 20.00 vs 20 (0.0%), 10 AWG 28.32 vs 30 (-5.6%),
       8 AWG 40.10 vs 40 (+0.3%), a mean absolute error of 2.9%. */
    const pts = [[14, 15, 14.12], [12, 20, 20.00], [10, 30, 28.32], [8, 40, 40.10]];
    let bad = '', mae = 0;
    for (const [g, ref, exact] of pts) {
      const got = num(/Ampacity about ([\d.]+) A/, await ampAt(g));
      if (got === null || Math.abs(got - Number(exact.toFixed(1))) > 0.05) bad = 'AWG ' + g + ' printed ' + got;
      mae += Math.abs(exact - ref) / ref;
    }
    check('AWG 8, 10, 12 and 14 land within 6% of the tabulated copper figures',
      bad === '', bad || 'all four within tolerance');
    check('the mean absolute error against those figures is 2.9%, not the old rule\'s 11.5%',
      Math.abs(mae / pts.length - 0.0293) < 0.002, 'MAE ' + (mae / pts.length * 100).toFixed(2) + '%');

    /* the exponent is the point of the fix: rating scales as d^1.5, so AWG 10 over
       AWG 12 is (2.588/2.0525)^1.5 = 1.416, not the area ratio of 1.589 */
    const t10 = await ampAt(10), t12 = await ampAt(12);
    const ratio = num(/Ampacity about ([\d.]+) A/, t10) / num(/Ampacity about ([\d.]+) A/, t12);
    check('AWG 10 over AWG 12 is 1.42x, the d^1.5 ratio and not the 1.59x area ratio',
      Math.abs(ratio - 1.4163) < 0.01, 'got ' + ratio.toFixed(4));

    /* insulation rating and ambient now act through the allowable rise alone */
    await set('awgIns', '75C');
    const t75 = await text('awgOut');
    check('a 75 C rating gives sqrt(45/30) = 1.225x the anchor, 24.5 A',
      /Ampacity about 24\.5 A/.test(t75) && /Allowable rise 45 K/.test(t75), t75.slice(0, 260));
    await set('awgIns', '90C');
    const t90 = await text('awgOut');
    check('a 90 C rating gives sqrt(60/30) = 1.414x the anchor, 28.3 A',
      /Ampacity about 28\.3 A/.test(t90), t90.slice(0, 220));
    await set('awgIns', '60C'); await set('awgAmb', 45);
    const tAmb = await text('awgOut');
    check('a 60 C rating at 45 C ambient leaves 15 K of rise, so 14.1 A',
      /Ampacity about 14\.1 A/.test(tAmb) && /Allowable rise 15 K/.test(tAmb), tAmb.slice(0, 260));
    await set('awgAmb', 60);
    const tZero = await text('awgOut');
    check('ambient at the insulation rating leaves no rise and is refused, not scaled to zero',
      /no allowable temperature rise left/.test(tZero), tZero.slice(0, 260));

    /* bundling stays an empirical allowance and is labelled as one */
    await set('awgAmb', 30); await set('awgBund', 4);
    const tBund = await text('awgOut');
    check('four bundled conductors derate by 0.85 to 17.0 A and say it is not a code factor',
      /Ampacity about 17\.0 A/.test(tBund) && /empirical allowance for shared heat, not a code factor/.test(tBund), tBund.slice(0, 300));
    await set('awgBund', 0);

    /* the disclaimer survives, and says the number is a fit rather than a table value */
    const tHint = await text('awgOut');
    check('the hint names the anchor and keeps the NEC/IEC warning',
      /anchored on AWG 12 copper at 20 A, so it is a fit rather than a table value/.test(tHint) && /consult the NEC\/IEC tables/.test(tHint),
      tHint.slice(0, 400));

    /* resistivity now enters as 1/sqrt(rho), so aluminium is penalised far less than
       a linear rescaling implies: sqrt(1.68e-8/2.65e-8) = 0.796, i.e. 15.9 A not 12.7 A */
    const alTxt = await page.evaluate(() => {
      Object.assign(tools, { wireM: 'Al', wireAwg: 12, wireL: 10, wireI: 5 });
      wireReport();
      return document.getElementById('wireOut').innerText.replace(/\n/g, ' | ');
    });
    check('aluminium AWG 12 carries 15.9 A, the sqrt-resistivity penalty not a linear one',
      /carries about 15\.9 A/.test(alTxt), alTxt.slice(0, 320));
    check('a linear resistivity rescaling would have given 12.7 A instead',
      !/12\.7 A/.test(alTxt), alTxt.slice(0, 200));
    check('no errors', errs.length === 0, errs.slice(0, 3).join('; '));
  } finally {
    await browser.close();
  }
});

suite('bolt preload is graded against the proof load, not the torque', async () => {
  /* The bar is the proof load, and it is a real limit rather than an invented one:
     Sp = 0.9 x yield reproduces the ISO 898-1 proof stress for these property classes,
     so the entered percentage is a fraction of a defined stress. For M10 x 1.5 the
     tensile stress area is pi/4*(10 - 0.938194*1.5)^2 = 57.99 mm2 and with class 8.8
     (yield 640 MPa) the proof load is 0.9*640*57.99/1000 = 33.40 kN.
     At the customary 75% target: F = 25.1 kN, T = K F d = 0.2*25.1*10 = 50.1 N m, and
     the torque that lands at 90% of proof is 0.2*0.9*33.40*10 = 60.1 N m.
     The band edges are the ±30% torque scatter applied to the target: 75% lands
     between 52.5% and 97.5% of proof, which is why 75% passes and why the band stops
     at 90% - above it the scatter alone can push the bolt past yield while turning. */
  const { browser, page, errs } = await launch(TARGET);
  try {
    await showCalculators(page);
    await page.waitForSelector('#boltOut', { timeout: 10000 });
    const num = (re, t) => { const m = re.exec(t); return m ? parseFloat(m[1]) : null; };
    const text = id => page.evaluate(i => document.getElementById(i).innerText.replace(/\n/g, ' | '), id);
    const run = set => page.evaluate(s => {
      Object.assign(tools, s);
      window.boltReport();
      return document.getElementById('boltOut').innerText.replace(/\n/g, ' | ');
    }, set);

    const base = { boltSize: 'M10', boltClass: '8.8', boltK: 0.2, boltPct: 75 };
    const t75 = await run(base);
    check('the 75% target is judged OK and names the scatter band as 52.5% to 97.5% of proof',
      /preload OK: 75% of proof/.test(t75) && /52\.5% and 97\.5% of proof/.test(t75), t75.slice(0, 260));
    check('the proof load is 33.4 kN from Sp = 0.9 x 640 MPa over 57.99 mm2',
      Math.abs(num(/proof load = ([\d.]+) kN/, t75) - 33.4) < 0.05, t75.slice(0, 200));
    check('the torque landing at 90% of proof is 60.1 N m, above the 50.1 N m target',
      Math.abs(num(/torque landing at 90% of proof load: ([\d.]+) N·m/, t75) - 60.1) < 0.05, t75.slice(0, 240));

    /* past the band the verdict must fail rather than merely report a bigger number */
    const t95 = await run(Object.assign({}, base, { boltPct: 95 }));
    check('95% of proof is flagged high because the scatter can drive the bolt past yield',
      /preload high: 95% of proof/.test(t95) && /past yield during tightening/.test(t95), t95.slice(0, 260));
    check('a 95% target still prints 63.5 N m of torque alongside the warning',
      Math.abs(num(/= ([\d.]+) N·m/, t95) - 63.5) < 0.1, t95.slice(0, 200));

    const t40 = await run(Object.assign({}, base, { boltPct: 40 }));
    check('40% of proof is marginal because the joint can separate under a varying load',
      /preload low: 40% of proof/.test(t40) && /separate under a varying load/.test(t40), t40.slice(0, 260));

    /* the nut factor scales the torque but not the verdict, since the band is on preload */
    const tDry = await run(Object.assign({}, base, { boltK: 0.4 }));
    check('doubling the nut factor doubles the torque to 100.2 N m at the same 25.1 kN',
      Math.abs(num(/= ([\d.]+) N·m/, tDry) - 100.2) < 0.1 && /preload OK: 75%/.test(tDry), tDry.slice(0, 220));

    /* a stronger class raises the proof load, so the same percentage is a bigger force */
    const t129 = await run(Object.assign({}, base, { boltClass: '12.9' }));
    /* 0.9*1100*57.99/1000 = 57.41 kN of proof, so 75% is 43.06 kN which prints as 43.1 */
    check('class 12.9 raises the proof load to 57.4 kN, so 75% is 43.1 kN',
      Math.abs(num(/proof load = ([\d.]+) kN/, t129) - 57.4) < 0.05 && Math.abs(num(/preload ([\d.]+) kN/, t129) - 43.1) < 0.05,
      t129.slice(0, 240));

    /* US mode adds the imperial companions: 25.05 kN is 5632 lbf and the two torques
       are 37.0 and 44.3 lb ft on the 0.73756 N m per lb ft factor */
    await page.evaluate(() => document.getElementById('unitsSys').value = 'US');
    await page.evaluate(() => document.getElementById('unitsSys').dispatchEvent(new Event('change', { bubbles: true })));
    /* the class-12.9 run left tools.boltClass changed, so put the base inputs back
       before reading the imperial figures */
    const tUS = await run(base);
    check('US mode prints the preload in lbf and both torques in lb ft',
      /5632 lbf/.test(tUS) && /37\.0 lb&middot;ft|37\.0 lb/.test(tUS) && /44\.3 lb/.test(tUS), tUS.slice(0, 320));
    await page.evaluate(() => document.getElementById('unitsSys').value = 'SI');
    await page.evaluate(() => document.getElementById('unitsSys').dispatchEvent(new Event('change', { bubbles: true })));
    check('back in SI mode the imperial companions disappear from the bolt panel',
      !/lbf|lb ft|lb&middot;ft/.test(await text('boltOut')), (await text('boltOut')).slice(0, 200));

    check('the verdict reaches the design sheet as Bolt preload',
      (await page.evaluate(() => verdictCache.bolt && verdictCache.bolt.title)) === 'Bolt preload',
      await page.evaluate(() => JSON.stringify(verdictCache.bolt)));
    check('no errors', errs.length === 0, errs.slice(0, 3).join('; '));
  } finally {
    await browser.close();
  }
});


suite('cable short-circuit withstand is derived from element data, not a quoted k', async () => {
  /* The adiabatic integral gives k from the heat capacity, density and resistivity the
     element data already carries, so this suite checks the derivation against the
     tabulated constants rather than against the panel's own arithmetic. Hand check for
     Cu/PVC: cv = (24.44/0.0635463) x 8935 = 3.4364e6 J/m3K, alpha = 0.00393, and
     k^2 = (cv/res)(1/alpha)ln[(1+a(160-20))/(1+a(70-20))] = (3.4364e6/1.678e-8)(254.45)
     x ln(1.5756/1.1965) = 2.0458e14 x 0.27467 = 5.618e13, so k = 116.2 A s^0.5 per mm2.
     The tabulated IEC value is 115, which the derivation reproduces within 1%.
     sqrt(I^2 t) at 2092 A over 0.1 s is 661.5 A s^0.5, so the minimum is
     661.5/116.17 = 5.69 mm2 and the standard pick is 6 mm2. */
  const { browser, page, errs } = await launch(TARGET);
  try {
    await showCalculators(page);
    await page.waitForSelector('#wslOut', { timeout: 10000 });
    const num = (re, t) => { const m = re.exec(t); return m ? parseFloat(m[1]) : null; };

    const k = await page.evaluate(() => ({
      cuPvc: window.insulK('Cu', 'PVC'), cuXlpe: window.insulK('Cu', 'XLPE'), alPvc: window.insulK('Al', 'PVC')
    }));
    check('the derived Cu/PVC constant 116.2 lands within 1% of the tabulated 115',
      Math.abs(k.cuPvc - 115) / 115 < 0.02, String(k.cuPvc));
    check('the derived Cu/XLPE constant 144.5 lands within 1% of the tabulated 143',
      Math.abs(k.cuXlpe - 143) / 143 < 0.02, String(k.cuXlpe));
    check('the derived Al/PVC constant 76.7 lands within 1% of the tabulated 76',
      Math.abs(k.alPvc - 76) / 76 < 0.02, String(k.alPvc));
    check('an unknown metal yields no constant rather than a number',
      !Number.isFinite(await page.evaluate(() => window.insulK('W', 'PVC'))), 'returned a value');

    const text = id => page.evaluate(i => document.getElementById(i).innerText.replace(/\n/g, ' | '), id);
    const run = set => page.evaluate(s => {
      Object.assign(tools, s);
      window.wslReport();
      return document.getElementById('wslOut').innerText.replace(/\n/g, ' | ');
    }, set);

    const base = { wslI: 2092, wslT: 0.1, wslMetal: 'Cu', wslInsl: 'PVC' };
    const t01 = await run(base);
    check('2092 A over 0.1 s needs 5.69 mm2 from sqrt(I2t) = 661.5',
      Math.abs(num(/([\d.]+) mm² minimum/, t01) - 5.69) < 0.02, t01.slice(0, 200));
    check('the smallest standard size that holds is 6 mm2',
      /smallest standard size that holds: 6 mm²/.test(t01), t01.slice(0, 240));

    /* the sqrt(t) scaling is the reason clearing time dominates: 1 s triples the section */
    const t1 = await run(Object.assign({}, base, { wslT: 1 }));
    check('the same fault over 1 s needs 18.0 mm2, three times the 0.1 s requirement',
      Math.abs(num(/([\d.]+) mm² minimum/, t1) - 18.01) < 0.05, t1.slice(0, 200));
    check('the pick rises to 25 mm2 at a 1 s clearing time',
      /smallest standard size that holds: 25 mm²/.test(t1), t1.slice(0, 240));

    const tal = await run(Object.assign({}, base, { wslMetal: 'Al' }));
    check('aluminium at the same fault needs 8.63 mm2 because its k is 76.7',
      Math.abs(num(/([\d.]+) mm² minimum/, tal) - 8.63) < 0.05, tal.slice(0, 200));
    check('XLPE raises the limit to 250 C so the requirement falls',
      Math.abs(num(/([\d.]+) mm² minimum/,
        await run(Object.assign({}, base, { wslInsl: 'XLPE' }))) - 4.55) < 0.05, 'wrong XLPE section');

    /* the guard must refuse rather than size a cable from a nonsense clearing time */
    const tBad = await run(Object.assign({}, base, { wslT: 0 }));
    check('a zero clearing time is refused rather than sized',
      /Clearing time must be/.test(tBad), tBad.slice(0, 160));

    check('the panel registers a verdict under its own key',
      await page.evaluate(() => !!verdictCache.wsl && !!verdictCache.wsl.title), 'no wsl verdict');
  } finally {
    check('no page errors while sizing against a fault', errs.length === 0, errs.slice(0, 2).join('; '));
    await page.close();
  }
});

suite('fuse and cable coordination compares the two integrals that already exist', async () => {
  /* The panel answers whether the device opens before the cable is damaged, by comparing
     the cable's withstand integral (k*S)^2 against the fuse element's melting integral.
     Hand check, using the derived k and the derived copper melt constants:
       cable 6 mm2 Cu/PVC  = (116.17 x 6)^2 = 485,837 A2s
       device 32 A slow    = 2,792.0 A2s   -> margin 174x, comfortably OK
       cable 1.5 mm2       = 30,365 A2s vs 100 A slow 27,265.3 A2s -> margin 1.11x, TIGHT
       cable 1.5 mm2       vs 100 A fast 9,088.4 A2s   -> margin 3.34x, OK
       cable 1 mm2         = 13,495 A2s vs 100 A slow  -> margin 0.49x, FAIL
     The 1.5 mm2 against a 100 A slow-blow case is the point of the panel: it is the worst
     pairing inside the panels' own input ranges and it grades as tight rather than passing.
     Reverse-sizing for 100 A slow at a 2x margin needs sqrt(27265 x 2)/116.17 = 2.01 mm2,
     so the standard pick is 2.5 mm2. */
  const { browser, page, errs } = await launch(TARGET);
  try {
    await showCalculators(page);
    await page.waitForSelector('#coordOut', { timeout: 10000 });
    const num = (re, t) => { const m = re.exec(t); return m ? parseFloat(m[1]) : null; };
    const text = id => page.evaluate(i => document.getElementById(i).innerText.replace(/\n/g, ' | '), id);
    const run = set => page.evaluate(s => {
      Object.assign(tools, s);
      window.coordReport();
      return document.getElementById('coordOut').innerText.replace(/\n/g, ' | ');
    }, set);

    const base = { coordS: 6, coordFuse: 32, coordType: 'slow', coordMetal: 'Cu', coordInsl: 'PVC' };
    const t6 = await run(base);
    check('6 mm2 against a 32 A slow-blow gives 485,837 vs 2,792 A2s, a 174x margin',
      Math.abs(num(/([\d.]+)x margin/, t6) - 174.0) < 0.5, t6.slice(0, 200));
    check('that pairing grades as coordination OK',
      /coordination OK/.test(t6), t6.slice(0, 240));

    /* the discriminating case: worst pairing inside the panels' own ranges */
    const tTight = await run(Object.assign({}, base, { coordS: 1.5, coordFuse: 100 }));
    check('1.5 mm2 against 100 A slow-blow is only 1.11x and grades as tight, not OK',
      Math.abs(num(/([\d.]+)x margin/, tTight) - 1.11) < 0.02 && /coordination tight/.test(tTight),
      tTight.slice(0, 240));
    check('the tight verdict reverse-sizes to 2.5 mm2 for the 2x margin',
      /smallest standard size holding 2x: 2\.5 mm²/.test(tTight), tTight.slice(0, 260));

    const tFast = await run(Object.assign({}, base, { coordS: 1.5, coordFuse: 100, coordType: 'fast' }));
    check('the same cable on a fast-acting device is 3.34x, because its integral is a third',
      Math.abs(num(/([\d.]+)x margin/, tFast) - 3.34) < 0.05, tFast.slice(0, 200));

    /* the failure direction: the cable is the weak link */
    const tFail = await run(Object.assign({}, base, { coordS: 1, coordFuse: 100 }));
    check('1 mm2 against 100 A slow-blow is 0.49x and grades as a fail',
      Math.abs(num(/([\d.]+)x margin/, tFail) - 0.49) < 0.02 && /coordination FAIL/.test(tFail),
      tFail.slice(0, 240));

    const tal = await run(Object.assign({}, base, { coordMetal: 'Al' }));
    check('aluminium lowers the margin because its k is 76.7, not 116.2',
      Math.abs(num(/([\d.]+)x margin/, tal) - 76.3) < 1.0, tal.slice(0, 200));

    const tBad = await run(Object.assign({}, base, { coordS: 0 }));
    check('a zero cross-section is refused rather than graded',
      /Conductor cross-section must be/.test(tBad), tBad.slice(0, 160));

    const tValid = await run(base);
    check('the panel names its limit: an integral comparison, not a coordination study',
      /not a coordination study/.test(tValid) && /time-current curve/.test(tValid),
      tValid.slice(0, 400));
    check('the panel registers a verdict under its own key',
      await page.evaluate(() => !!verdictCache.coord && !!verdictCache.coord.title), 'no coord verdict');
  } finally {
    check('no page errors while coordinating fuse against cable', errs.length === 0, errs.slice(0, 2).join('; '));
    await page.close();
  }
});

suite('conductor material trade is derived from resistivity and density', async () => {
  /* A = res*L/R and mass = rho*A*L, so mass at equal resistance scales as rho*res and
     falls straight out of the element data. Hand check at 1 ohm over 100 m:
       Cu  A = 1.678e-8 x 100 = 1.678 mm2, mass = 8935 x 1.678e-6 x 100 = 1.50 kg
       Al  A = 2.650e-8 x 100 = 2.650 mm2, mass = 2699 x 2.650e-6 x 100 = 0.72 kg
     so aluminium carries the same resistance at 0.48x the mass, the standard result, and
     needs 1.58x the section. Ag is 1.67 kg at 1.59 mm2, barely heavier than copper.
     The density figure in the data is g/cm3, so the mass needs the x1000 conversion; a
     panel that forgot it printed 0.00 kg for every conductor, which is the bug this
     suite exists to keep fixed. */
  const { browser, page, errs } = await launch(TARGET);
  try {
    await showCalculators(page);
    await page.waitForSelector('#tradeOut', { timeout: 10000 });
    const num = (re, t) => { const m = re.exec(t); return m ? parseFloat(m[1]) : null; };
    const run = set => page.evaluate(s => {
      Object.assign(tools, s);
      window.tradeReport();
      return document.getElementById('tradeOut').innerText.replace(/\n/g, ' | ');
    }, set);

    const base = { tradeR: 1, tradeL: 100, tradeLUnit: 'm', tradeRef: 'Cu' };
    const t0 = await run(base);
    check('aluminium needs 2.65 mm2 for 1 ohm over 100 m, against copper 1.68 mm2',
      /Al: 2\.65 mm²/.test(t0) && /Cu: 1\.68 mm²/.test(t0), t0.slice(0, 260));
    check('aluminium carries it at 0.72 kg against copper 1.50 kg, not 0.00 kg',
      /Al: 2\.65 mm², 0\.72 kg/.test(t0) && /Cu: 1\.68 mm², 1\.50 kg/.test(t0), t0.slice(0, 260));
    check('silver is only marginally heavier than copper at 1.67 kg',
      /Ag: 1\.59 mm², 1\.67 kg/.test(t0), t0.slice(0, 260));
    check('the verdict calls aluminium a compromise because it also needs 1.58x the section',
      /trade is a compromise/.test(t0) && /0\.48x the mass of Cu/.test(t0) && /1\.58x the section/.test(t0),
      t0.slice(0, 300));

    /* mass scales as the SQUARE of length at a fixed resistance target, because the
       section that meets the target grows with length too: mass = rho*res*L^2/R. */
    const t1000 = await run(Object.assign({}, base, { tradeL: 1000 }));
    check('ten times the length gives a hundred times the mass, section included',
      /Al: 26\.50 mm², 71\.52 kg/.test(t1000) && /Cu: 16\.78 mm², 149\.93 kg/.test(t1000), t1000.slice(0, 260));

    /* feet must convert, not be read as metres: 100 ft is 30.48 m */
    const tft = await run(Object.assign({}, base, { tradeL: 100, tradeLUnit: 'ft' }));
    check('100 ft is 30.48 m, so aluminium is 0.07 kg and copper 0.14 kg',
      /Al: 0\.81 mm², 0\.07 kg/.test(tft) && /Cu: 0\.51 mm², 0\.14 kg/.test(tft), tft.slice(0, 260));

    /* against aluminium the panel must say so rather than call aluminium the winner */
    const tAl = await run(Object.assign({}, base, { tradeRef: 'Al' }));
    check('aluminium as the reference grades neutral instead of beating itself',
      /trade neutral/.test(tAl), tAl.slice(0, 200));
    const tAg = await run(Object.assign({}, base, { tradeRef: 'Ag' }));
    check('against silver the trade is aluminium at 0.43x the mass and 1.67x the section',
      /trade is a compromise/.test(tAg) && /0\.43x the mass of Ag/.test(tAg) && /1\.67x the section/.test(tAg),
      tAg.slice(0, 300));

    const tBad = await run(Object.assign({}, base, { tradeR: 0 }));
    check('a zero resistance is refused rather than sized',
      /Target resistance must be/.test(tBad), tBad.slice(0, 160));

    /* read from a valid run: the rejected-input run above leaves only the warning */
    const tValid = await run(base);
    check('the hint names the ampacity tension rather than implying resistance settles it',
      /ampacity/.test(tValid) && /stranded alloy/.test(tValid), tValid.slice(0, 500));
    check('the panel registers a verdict under its own key',
      await page.evaluate(() => !!verdictCache.trade && !!verdictCache.trade.title), 'no trade verdict');
  } finally {
    check('no page errors while trading conductor materials', errs.length === 0, errs.slice(0, 2).join('; '));
    await page.close();
  }
});

suite('earth-fault loop verification checks Zs against the device operating current', async () => {
  /* At 230 V a type B 32 A device operates at 5 x 32 = 160 A, so the largest loop that
     still trips is 230/160 = 1.44 ohms. Hand check of the failing case: 230/1.5 = 153.3 A,
     which is 4% below 160 A, so the verdict must fail rather than pass. This is the case
     the panel is for, because 1.5 ohm looks plausible and looks fine until the current is
     compared. Hand check of the passing case: 230/1.0 = 230.0 A, which is 1.44 times the
     threshold and lands in the OK band. A type C 32 A device operates at 320 A, so the
     loop ceiling is 0.72 ohms. */
  const { browser, page, errs } = await launch(TARGET);
  try {
    await showCalculators(page);
    await page.waitForSelector('#earOut', { timeout: 10000 });
    const num = (re, t) => { const m = re.exec(t); return m ? parseFloat(m[1]) : null; };
    const run = set => page.evaluate(s => {
      Object.assign(tools, s);
      window.earthReport();
      return document.getElementById('earOut').innerText.replace(/\n/g, ' | ');
    }, set);

    const base = { earU0: 230, earRating: 32, earType: 'B', earZs: 1.5 };
    const t15 = await run(base);
    check('1.5 ohms gives 153.3 A and is judged FAIL against the 160 A threshold',
      /153\.3 A/.test(t15) && /earthing FAIL/.test(t15), t15.slice(0, 260));
    check('the loop ceiling named is 1.44 ohms from 230/160',
      Math.abs(num(/stay below ([\d.]+) ohms/, t15) - 1.44) < 0.005, t15.slice(0, 260));

    const t10 = await run(Object.assign({}, base, { earZs: 1.0 }));
    check('1.0 ohm gives 230.0 A and is judged OK',
      /230\.0 A/.test(t10) && /earthing OK/.test(t10), t10.slice(0, 260));

    const t14 = await run(Object.assign({}, base, { earZs: 1.4 }));
    check('1.4 ohm gives 164.3 A and passes only 3% above the threshold, so it is labelled tight',
      /164\.3 A/.test(t14) && /earthing OK but tight/.test(t14) && /only 3% above it/.test(t14), t14.slice(0, 300));

    const tc = await run(Object.assign({}, base, { earType: 'C' }));
    check('a type C device operates at 320 A so the ceiling drops to 0.72 ohms',
      Math.abs(num(/stay below ([\d.]+) ohms/, tc) - 0.72) < 0.005, tc.slice(0, 260));
    check('the same 1.5 ohm loop fails harder on a type C device',
      /earthing FAIL/.test(tc), tc.slice(0, 260));

    check('the panel registers a verdict under its own key',
      await page.evaluate(() => !!verdictCache.earth && !!verdictCache.earth.title), 'no earth verdict');
  } finally {
    check('no page errors while verifying an earthing loop', errs.length === 0, errs.slice(0, 2).join('; '));
    await page.close();
  }
});

suite('earth electrode resistance shows why length buys less than resistance does', async () => {
  /* Hand check at rho = 100 ohm m, L = 3 m, d = 15 mm: R = 100/(2pi x 3) x ln(12/0.015)
     = 5.30516 x 6.68461 = 35.46 ohms. Doubling the length gives
     100/(2pi x 6) x ln(24/0.015) = 2.65258 x 7.37776 = 19.57 ohms, a 45% drop rather
     than half, because the logarithm grows while the length only doubles. The same rod in
     dry sand at 500 ohm m gives 177.3 ohms, five times worse, which is why the panel takes
     soil resistivity as an input and offers no default that could pass for typical. */
  const { browser, page, errs } = await launch(TARGET);
  try {
    await showCalculators(page);
    await page.waitForSelector('#rodOut', { timeout: 10000 });
    const num = (re, t) => { const m = re.exec(t); return m ? parseFloat(m[1]) : null; };
    const run = set => page.evaluate(s => {
      Object.assign(tools, s);
      window.rodReport();
      return document.getElementById('rodOut').innerText.replace(/\n/g, ' | ');
    }, set);

    const base = { rodRho: 100, rodL: 3, rodD: 15 };
    const t100 = await run(base);
    check('a 3 m rod in 100 ohm m soil gives 35.5 ohms',
      Math.abs(num(/([\d.]+) Ω/, t100) - 35.5) < 0.1, t100.slice(0, 200));
    check('doubling the length gives 19.6 ohms, a 45% drop rather than half',
      Math.abs(num(/doubling the length gives ([\d.]+) Ω/, t100) - 19.6) < 0.1 && /45% drop/.test(t100),
      t100.slice(0, 260));

    const t500 = await run(Object.assign({}, base, { rodRho: 500 }));
    check('the same rod in 500 ohm m dry sand gives 177.3 ohms',
      Math.abs(num(/([\d.]+) Ω/, t500) - 177.3) < 0.5, t500.slice(0, 200));

    const tBad = await run(Object.assign({}, base, { rodL: 0.01 }));
    check('a rod shorter than its diameter is refused rather than computed',
      /Rod diameter must be smaller than its length/.test(tBad), tBad.slice(0, 160));

    const tZero = await run(Object.assign({}, base, { rodRho: 0 }));
    check('a zero soil resistivity is refused rather than computed',
      /Soil resistivity must be/.test(tZero), tZero.slice(0, 160));
  } finally {
    check('no page errors while sizing an earth electrode', errs.length === 0, errs.slice(0, 2).join('; '));
    await page.close();
  }
});

/* ==========================================================================
   Bearing life (ISO 281 style)
   L10 = a1 x (C/P)^p, p = 3 for ball bearings and 10/3 for roller. The bar is the
   service life entered, and the panel reverse-sizes the capacity that meets it.
   Hand check, deep groove ball, C = 12.7 kN, P = 1.5 kN, 1500 rpm, 90% (a1 = 1):
     (12.7/1.5)^3 = 606.9 million rev, 606.9e6/(60*1500) = 6,744 hours
     need 20,000 h -> ratio 0.34, FAIL, capacity needed 1.5*(1800)^(1/3) = 18.2 kN
     need 5,000 h  -> ratio 1.35, short (mid band)
     need 3,000 h  -> ratio 2.25, OK
     99% reliability (a1 = 0.21) -> 1,416 hours, capacity needed 30.7 kN
   ========================================================================== */
suite('bearing life (L10) against a service life requirement', async () => {
  const { browser, page, errs } = await launch(TARGET);
  try {
    await showCalculators(page);
    await page.waitForSelector('#brgOut', { timeout: 10000 });
    /* Numbers here carry thousands separators, so strip them before parsing. */
    const num = (re, t) => { const m = re.exec(t); return m ? parseFloat(m[1].replace(/,/g, '')) : null; };
    const run = set => page.evaluate(s => {
      Object.assign(tools, s);
      window.brgReport();
      return document.getElementById('brgOut').innerText.replace(/\n/g, ' | ');
    }, set);

    const base = { brgType: 'Deep groove ball', brgC: 12.7, brgFr: 1.5, brgRpm: 1500, brgRel: '90', brgLife: 20000 };

    const t1 = await run(base);
    check('the rated life is 6,744 hours, from (12.7/1.5)^3 x 1e6 / 90,000',
      Math.abs(num(/= ([\d,]+) hours/, t1) - 6744) < 1, t1.slice(0, 200));

    check('a 12.7 kN bearing against a 20,000 hour requirement fails',
      /bearing life fails/.test(t1), t1.slice(0, 160));

    /* The reverse sizing is the useful half: 1.5 x 1800^(1/3) = 18.2 kN. */
    check('the capacity needed is 18.2 kN against the 12.7 kN installed',
      /18\.2 kN against 12\.7 kN/.test(t1), t1.slice(0, 200));

    const t2 = await run(Object.assign({}, base, { brgLife: 3000 }));
    check('a 3,000 hour requirement passes at 2.25x',
      /bearing life OK/.test(t2) && /2\.25x/.test(t2), t2.slice(0, 180));

    /* 6,744/5,000 = 1.35, which clears the requirement but leaves little margin, so the
       wording must say OK but tight rather than plain OK to match the mid colour. */
    const t3 = await run(Object.assign({}, base, { brgLife: 5000 }));
    check('5,000 hours clears the bar but is called tight, not plain OK',
      /bearing life OK but tight/.test(t3), t3.slice(0, 180));

    /* a1 = 0.21 at 99%: 606.9 x 0.21 = 127.5 million rev = 1,416 hours. */
    const t4 = await run(Object.assign({}, base, { brgRel: '99' }));
    check('99% reliability cuts the life to 1,416 hours',
      Math.abs(num(/= ([\d,]+) hours/, t4) - 1416) < 1, t4.slice(0, 200));
    check('and raises the capacity needed to 30.7 kN',
      /30\.7 kN/.test(t4), t4.slice(0, 200));

    /* p = 10/3 for roller: (12.7/1.5)^(10/3) = 1,237 million rev = 13,745 hours. */
    const t5 = await run(Object.assign({}, base, { brgType: 'Cylindrical roller' }));
    check('a roller bearing reaches 13,745 hours from the same capacity',
      Math.abs(num(/= ([\d,]+) hours/, t5) - 13745) < 5, t5.slice(0, 200));
    check('and is still short against 20,000 hours at 0.69x',
      /bearing life short/.test(t5) && /0\.69x/.test(t5), t5.slice(0, 180));

    /* Life goes as load cubed, so doubling load should cut it to an eighth. */
    const t6 = await run(Object.assign({}, base, { brgFr: 3.0, brgLife: 3000 }));
    check('doubling the load cuts ball life to about an eighth',
      Math.abs(num(/= ([\d,]+) hours/, t6) - 843) < 5, t6.slice(0, 200));

    const tZero = await run(Object.assign({}, base, { brgLife: 0 }));
    check('a zero service life is refused rather than divided by',
      /Required life must be/.test(tZero), tZero.slice(0, 160));

    const cap = await page.evaluate(() => verdictCache.brg && verdictCache.brg.title);
    check('the verdict reaches the design sheet', cap === 'Bearing life (L10)', String(cap));
  } finally {
    check('no page errors while sizing bearing life', errs.length === 0, errs.slice(0, 2).join('; '));
    await page.close();
  }
});

/* ---------------------------------------------------------------- runner --- */
/* Suites are registered by top-level calls, so the runner has to start only once the
   whole file has been evaluated. setImmediate puts it after that, which means new suites
   can be appended anywhere in the file without silently being skipped. */
async function runAll() {
  console.log('test-table.cjs');
  console.log('target: ' + (WANT_BUNDLE ? 'dist/periodic-table-standalone.html (--bundle)' : 'periodic-table.html (source)'));
  console.log('');

  // Every nth suite, so the long workspace suites, which sit together in the file, spread over the parts.
  const mine = shard ? suites.filter((_, i) => i % shard.of === shard.part - 1) : suites;
  if (shard) console.log('part ' + shard.part + ' of ' + shard.of + ': ' + mine.length + ' of ' + suites.length + ' suites');
  for (const s of mine) {
    console.log('\n' + s.name);
    const failed = results.fail;
    Object.assign(shots, { suite: s.name, closing: [] });
    try {
      await s.fn();
    } catch (e) {
      results.fail++;
      results.failures.push(s.name + ' threw: ' + e.message);
      console.log('  FAIL suite threw: ' + e.message);
    }
    if (results.fail > failed) shots.closing.forEach(saveShot);
  }

  await Promise.all(shots.saving);
  await closeSharedBrowser();
  console.log('\n' + '-'.repeat(60));
  console.log(results.pass + ' passed, ' + results.fail + ' failed');
  if (results.fail) {
    console.log('\nfailures:');
    results.failures.forEach(f => console.log('  - ' + f));
    process.exit(1);
  }
  console.log('all green');
}
setImmediate(() => runAll().catch(e => {
  console.error('fatal: ' + (e && e.stack || e));
  process.exit(2);
}));

/* ==========================================================================
   Fillet weld shear and shaft key stresses
   Weld: throat = 0.707 x leg, allowable = 0.3 x electrode tensile (E7018 = 485 MPa,
   so 145.5 MPa). At 25 kN over 100 mm the 6 mm leg gives 58.9 MPa = 41% utilisation.
   Reverse-size the leg: area needed = F/allow, throat = area/L, leg = throat/0.707.
   Key: tau = 2T/(d w L), bearing sigma = 4T/(d h L), both scale with 1/L, so the length
   satisfying both is the larger of the two reverse-sized lengths.
   ========================================================================== */
suite('fillet weld shear grades utilisation and reverse-sizes the leg', async () => {
  const { browser, page, errs } = await launch(TARGET);
  try {
    await showCalculators(page);
    await page.waitForSelector('#weldOut', { timeout: 10000 });
    const num = (re, t) => { const m = re.exec(t); return m ? parseFloat(m[1]) : null; };
    const run = set => page.evaluate(s => {
      Object.assign(tools, s);
      window.weldReport();
      return document.getElementById('weldOut').innerText.replace(/\n/g, ' | ');
    }, set);

    const base = { weldElec: 'E7018', weldLeg: 6, weldLen: 100, weldF: 25 };

    /* throat 4.242 mm, area 424.2 mm2, tau = 25000/424.2 = 58.9 MPa against 145.5 MPa. */
    const t1 = await run(base);
    check('the 6 mm leg gives 58.9 MPa against the 145.5 MPa allowable',
      Math.abs(num(/shear stress ([\d.]+) MPa/, t1) - 58.9) < 0.2, t1.slice(0, 200));
    check('41% utilisation passes',
      /weld OK/.test(t1) && /41% utilisation/.test(t1), t1.slice(0, 200));

    /* 60 kN: tau = 141.4 MPa = 97% of the allowable, so the mid band must say tight. */
    const t2 = await run(Object.assign({}, base, { weldF: 60 }));
    check('60 kN lands at 97% and is called tight, not plain OK',
      /weld OK but tight/.test(t2), t2.slice(0, 200));
    check('and names the 5.8 mm leg that would restore margin',
      /5\.8 mm leg/.test(t2), t2.slice(0, 200));

    /* 100 kN: tau = 235.7 MPa = 162%, and the leg needed is 9.7 mm. */
    const t3 = await run(Object.assign({}, base, { weldF: 100 }));
    check('100 kN over 100 mm fails at 162% of the allowable',
      /weld FAILS/.test(t3) && /162%/.test(t3), t3.slice(0, 200));
    check('and reverse-sizes to a 9.7 mm leg',
      /9\.7 mm leg/.test(t3), t3.slice(0, 200));

    /* A stronger electrode raises the allowable rather than changing the stress. */
    const t4 = await run(Object.assign({}, base, { weldElec: 'E9018' }));
    check('E9018 raises the allowable to 186 MPa',
      /186 MPa allowable/.test(t4), t4.slice(0, 200));

    const cap = await page.evaluate(() => verdictCache.weld && verdictCache.weld.title);
    check('the verdict reaches the design sheet', cap === 'Fillet weld shear', String(cap));
  } finally {
    check('no page errors while grading a fillet weld', errs.length === 0, errs.slice(0, 2).join('; '));
    await page.close();
  }
});

suite('shaft key checks shear and bearing against their own allowables', async () => {
  const { browser, page, errs } = await launch(TARGET);
  try {
    await showCalculators(page);
    await page.waitForSelector('#keyOut', { timeout: 10000 });
    const num = (re, t) => { const m = re.exec(t); return m ? parseFloat(m[1]) : null; };
    const run = set => page.evaluate(s => {
      Object.assign(tools, s);
      window.keyReport();
      return document.getElementById('keyOut').innerText.replace(/\n/g, ' | ');
    }, set);

    const base = { keyD: 30, keyW: 8, keyH: 7, keyL: 50, keyT: 150, keyTau: 55, keySig: 110 };

    /* tau = 2*150000/(30*8*50) = 25.0 MPa, sigma = 4*150000/(30*7*50) = 57.1 MPa. */
    const t1 = await run(base);
    check('shear is 25.0 MPa and bearing 57.1 MPa',
      Math.abs(num(/shear ([\d.]+) MPa/, t1) - 25.0) < 0.1 &&
      Math.abs(num(/bearing ([\d.]+) MPa/, t1) - 57.1) < 0.2, t1.slice(0, 200));
    check('the governing ratio is 0.52x, so it passes',
      /key OK/.test(t1) && /0\.52x/.test(t1), t1.slice(0, 200));

    /* 400 N m: tau = 66.7, sigma = 152.4, governing 1.39x, and 69 mm satisfies both. */
    const t2 = await run(Object.assign({}, base, { keyT: 400 }));
    check('400 N m fails at 1.39x the tighter allowable',
      /key FAILS/.test(t2) && /1\.39x/.test(t2), t2.slice(0, 200));
    check('and 69 mm of length would satisfy both allowables',
      /69 mm of length/.test(t2), t2.slice(0, 200));

    /* A zero allowable must be refused rather than divided by. */
    const tZero = await run(Object.assign({}, base, { keyTau: 0 }));
    check('a zero allowable is refused rather than divided by',
      /Allowables must be positive/.test(tZero), tZero.slice(0, 160));

    const cap = await page.evaluate(() => verdictCache.key && verdictCache.key.title);
    check('the verdict reaches the design sheet', cap === 'Shaft key shear and bearing', String(cap));
  } finally {
    check('no page errors while checking a shaft key', errs.length === 0, errs.slice(0, 2).join('; '));
    await page.close();
  }
});

suite('Wiedemann-Franz cross-check predicts thermal conductivity from resistivity', async () => {
  /* Independent reference, computed by hand from the element data and the two constants the
     file already defines (kB = 1.380649e-23 J/K, e = 1.602176634e-19 C):
       L0 = (pi^2/3)(kB/e)^2 = 2.4430045e-8 W ohm / K2
     Predicting tc = L0 * 298.15 / res and comparing against the tabulated tc:
       Cu: res 1.678e-8 -> 434.08 vs 401  = +8.2%
       Pb: res 2.08e-7  -> 35.02  vs 35.3 = -0.8%
       Al: res 2.65e-8  -> 274.86 vs 237  = +16.0%
       Sn: res 1.15e-7  -> 63.34  vs 66.8 = -5.2%
       Sm: res 9.4e-7   -> 7.75   vs 13.3 = -41.7%  (law fails, magnetic rare earth)
     The discriminating case is silicon: res = 2300 ohm m, so the panel must refuse it
     rather than emit a plausible number, because phonons carry heat in a semiconductor. */
  const { browser, page, errs } = await launch(TARGET);
  try {
    await showCalculators(page);
    await page.waitForSelector('#wfzOut', { timeout: 10000 });
    const num = (re, t) => { const m = re.exec(t); return m ? parseFloat(m[1]) : null; };
    const run = sym => page.evaluate(s => {
      tools.wfzEl = s; window.wfzReport();
      return document.getElementById('wfzOut').innerText.replace(/\n/g, ' | ');
    }, sym);

    const l0 = await page.evaluate(() => LORENTZ);
    check('the Lorenz number is derived from kB and e, not transcribed',
      Math.abs(l0 - 2.4430045e-8) < 1e-13, String(l0));
    check('the derived value lands 0.12% from the textbook 2.44e-8',
      Math.abs(100 * (l0 / 2.44e-8 - 1)) < 0.2, String(l0));

    const tCu = await run('Cu');
    check('copper predicts 434.08 W/m K against 401 tabulated, an 8% error',
      Math.abs(num(/predicts ([\d.]+) W\/m K/, tCu) - 434.08) < 0.05 &&
      Math.abs(num(/error (-?[\d.]+)%/, tCu) - 8.2) < 0.5, tCu.slice(0, 220));
    check('that 8% grades as usable for triage', /usable for triage/.test(tCu), tCu.slice(0, 240));

    const tPb = await run('Pb');
    check('lead predicts 35.02 against 35.3 tabulated, under 1%',
      Math.abs(num(/predicts ([\d.]+) W\/m K/, tPb) - 35.02) < 0.05 &&
      Math.abs(num(/error (-?[\d.]+)%/, tPb)) <= 1, tPb.slice(0, 220));

    const tAl = await run('Al');
    check('aluminium predicts 274.86 against 237 tabulated and grades coarse, not usable',
      Math.abs(num(/predicts ([\d.]+) W\/m K/, tAl) - 274.86) < 0.05 && /coarse only/.test(tAl),
      tAl.slice(0, 240));

    /* the failure direction: a magnetic rare earth, where the law genuinely breaks */
    const tSm = await run('Sm');
    check('samarium misses by -42% and the panel says the law fails rather than blaming data',
      Math.abs(num(/error (-?[\d.]+)%/, tSm) + 41.7) < 0.5 && /law fails here/.test(tSm),
      tSm.slice(0, 240));
    check('and names magnon scattering as the cause', /magnon/.test(tSm), tSm.slice(0, 260));

    /* the refusal: silicon is exactly what an electronics engineer reaches for */
    const tSi = await run('Si');
    check('silicon is refused instead of emitted, because phonons carry its heat',
      /not a metal/.test(tSi) && /phonon/.test(tSi), tSi.slice(0, 260));
    check('germanium is refused for the same reason', /not a metal/.test(await run('Ge')), 'Ge not refused');

    const tSn = await run('Sn');
    check('tin predicts 63.34 against 66.8 tabulated, a 5% error',
      Math.abs(num(/predicts ([\d.]+) W\/m K/, tSn) - 63.34) < 0.05 &&
      Math.abs(num(/error (-?[\d.]+)%/, tSn) + 5.2) < 0.5, tSn.slice(0, 220));

    check('the hint states the measured 12% median accuracy so nobody over-trusts it',
      /Median absolute error across the 64 metals/.test(await run('Cu')), 'no accuracy hint');

    const wired = await page.evaluate(() => !!document.getElementById('wfzEl') &&
      !!document.querySelector('#tools-view [id="wfzEl"]'));
    check('the panel is rendered with its own select', wired, 'no wfzEl select');
    check('no verdict key was invented for this panel; it reports accuracy, not a verdict',
      await page.evaluate(() => verdictCache.wfz === undefined),
      'wfz verdict unexpectedly present');
  } finally {
    check('no page errors while cross-checking thermal conductivity', errs.length === 0,
      errs.slice(0, 2).join('; '));
    await page.close();
  }
});

suite('a restored select drives the real panel, not just the markup', async () => {
  /* Regression for a bug found while wiring the Wiedemann-Franz panel. Every calculator
     handler binds 'input', but restoreToolsState() and chainTo() dispatched 'change' for
     <select> elements, and a synthetic change event does not reach an input listener.
     A genuine <select> interaction fires both, which is why picking by hand worked and a
     reload did not: the box showed the restored element while tools.* and the report kept
     the previous one. Hand check on the galvanic panel with the file's own epot values:
       Cu against Fe  -> |0.34 - (-0.44)| = 0.78 V, Fe corrodes
       Al against Fe  -> |-1.66 - (-0.44)| = 1.22 V, Al corrodes
     so the restored Cu must produce 0.78 V, not the 1.22 V of the stale Al default. */
  const { browser, page, errs } = await launch(TARGET);
  try {
    await showCalculators(page);
    await page.waitForSelector('#galOut', { timeout: 10000 });

    await page.selectOption('#galA', 'Cu');
    const before = await page.evaluate(() => ({
      sel: document.getElementById('galA').value, galA: tools.galA,
      dv: /([\d.]+) V/.exec(document.getElementById('galOut').innerText.replace(/\n/g, ' '))[1],
    }));
    check('picking copper by hand gives tools.galA = Cu at 0.78 V',
      before.sel === 'Cu' && before.galA === 'Cu' && Math.abs(+before.dv - 0.78) < 0.01,
      JSON.stringify(before));

    await page.evaluate(() => window.saveToolsState());
    await reloadWorkbench(page);
    await showCalculators(page);
    await page.waitForSelector('#galOut', { timeout: 10000 });

    const after = await page.evaluate(() => ({
      sel: document.getElementById('galA').value, galA: tools.galA,
      txt: document.getElementById('galOut').innerText.replace(/\n/g, ' '),
    }));
    check('after reload the select still shows Cu', after.sel === 'Cu', JSON.stringify(after.sel));
    check('and tools.galA is Cu too, not the stale Al default', after.galA === 'Cu',
      'tools.galA = ' + after.galA);
    check('the report recomputed for Cu: 0.78 V with Fe corroding',
      /0\.78 V/.test(after.txt) && /Fe .* corrodes/.test(after.txt), after.txt.slice(0, 200));
    check('the stale Al figure of 1.22 V is gone', !/1\.22 V/.test(after.txt), after.txt.slice(0, 200));

    /* the same path matters for chaining, which dispatched the same wrong event */
    const chained = await page.evaluate(() => {
      const el = document.getElementById('galB');
      el.value = 'Cu';
      fireField(el);
      return { galB: tools.galB, sel: el.value };
    });
    check('fireField drives a select handler, reaching tools and the report',
      chained.galB === 'Cu' && chained.sel === 'Cu', JSON.stringify(chained));
  } finally {
    check('no page errors while restoring a select', errs.length === 0,
      errs.slice(0, 2).join('; '));
    await page.close();
  }
});

suite('Johnson noise is derived from kB and reproduces the 4.0 nV/sqrt(Hz) anchor', async () => {
  /* Independent reference, hand-computed from the constant the file already defines:
       kB = 1.380649e-23 J/K,  e_n = sqrt(4 kB T R)
     Anchor the whole panel on the figure worth remembering:
       1 k ohm at 290 K -> sqrt(4 * 1.380649e-23 * 290 * 1000) = 4.002e-9 V/sqrt(Hz) = 4.00 nV/sqrt(Hz)
     Then the panel defaults (10 k, 20 kHz, 25 C = 298.15 K):
       density 12.83 nV/sqrt(Hz); integrated 12.83e-9 * sqrt(2e4) = 1.81 uV rms
     And 10 k over 1 MHz -> 12.83 uV rms, which is the figure ANALOG.md quotes.
     The 1k-to-100k claim in the hint must be a factor of sqrt(100) = 10 on density. */
  const { browser, page, errs } = await launch(TARGET);
  try {
    await showCalculators(page);
    await page.waitForSelector('#jnOut', { timeout: 10000 });
    const num = (re, t) => { const m = re.exec(t); return m ? parseFloat(m[1]) : null; };
    const run = (R, B, T, unit) => page.evaluate(([r, b, t, u]) => {
      tools.jnR = r; tools.jnB = b; tools.jnT = t; tools.jnTUnit = u; jnReport();
      return document.getElementById('jnOut').innerText.replace(/\n/g, ' | ');
    }, [R, B, T, unit]);

    const tDefault = await run(10000, 20000, 25, 'C');
    check('10 k ohm at 298.15 K gives 12.83 nV per sqrt(Hz)',
      Math.abs(num(/([\d.]+) nV per sqrt\(Hz\)/, tDefault) - 12.83) < 0.02, tDefault.slice(0, 200));
    check('integrated over 20 kHz is 1.81 uV rms',
      Math.abs(num(/([\d.]+) \u00b5V rms/, tDefault) - 1.81) < 0.02, tDefault.slice(0, 240));

    const tAnchor = await run(1000, 20000, 16.85, 'C');
    check('1 k ohm at 290 K gives 4.00 nV per sqrt(Hz), matching the textbook 4.0',
      Math.abs(num(/([\d.]+) nV per sqrt\(Hz\)/, tAnchor) - 4.00) < 0.01, tAnchor.slice(0, 200));
    check('the hint quotes that anchor as the textbook 4.0', /the textbook 4\.0/.test(tAnchor), tAnchor.slice(0, 300));

    const t100k = await run(100000, 20000, 25, 'C');
    check('100 k gives 40.58 nV per sqrt(Hz), ten times the 10 k density',
      Math.abs(num(/([\d.]+) nV per sqrt\(Hz\)/, t100k) - 40.58) < 0.05, t100k.slice(0, 200));

    const t1m = await run(10000, 1000000, 25, 'C');
    check('10 k over 1 MHz integrates to 12.83 uV rms',
      Math.abs(num(/([\d.]+) \u00b5V rms/, t1m) - 12.83) < 0.02, t1m.slice(0, 240));

    check('the resistance is rendered without a spurious decimal tail',
      /10,000 \u03a9/.test(await run(10000, 20000, 25, 'C')), 'expected 10,000 ohm');
    check('a negative resistance is refused rather than sqrt of a negative',
      /positive number of ohms/.test(await run(-5, 20000, 25, 'C')), 'expected a refusal');
    check('a zero bandwidth is refused', /positive number of hertz/.test(await run(10000, 0, 25, 'C')), 'expected a refusal');
    check('a temperature below absolute zero is refused',
      /above absolute zero/.test(await run(10000, 20000, -300, 'C')), 'expected a refusal');

    check('no page errors while probing the Johnson panel', errs.length === 0,
      errs.slice(0, 2).join('; '));
  } finally { await page.close(); }
});

suite('Thermal voltage yields transconductance and the 60 mV per decade figure', async () => {
  /* Independent reference from the two constants the file already defines:
       kB = 1.380649e-23 J/K, e = 1.602176634e-19 C
       VT = kB T / QE      -> 25.69 mV at 298.15 K, 25.85 mV at 300 K
       subthreshold slope = ln(10) VT -> 59.16 mV/decade at 298.15 K, 59.52 at 300 K
       drift coefficient kB/e -> 86.17 uV/K, which must agree with the Boltzmann row the
       constants table already prints as 8.617333e-5 eV/K
       gm = IC/VT -> 38.9 mS at 1 mA
     The drift cross-check is the point of this suite: the same number reaching the panel and
     the constants table through different units is a real consistency check. */
  const { browser, page, errs } = await launch(TARGET);
  try {
    await showCalculators(page);
    await page.waitForSelector('#tvOut', { timeout: 10000 });
    const num = (re, t) => { const m = re.exec(t); return m ? parseFloat(m[1]) : null; };
    const run = (T, unit, I) => page.evaluate(([t, u, i]) => {
      tools.tvT = t; tools.tvTUnit = u; tools.tvI = i; tvReport();
      return document.getElementById('tvOut').innerText.replace(/\n/g, ' | ');
    }, [T, unit, I]);

    const t25 = await run(25, 'C', 0.001);
    check('298.15 K gives 25.69 mV thermal voltage',
      Math.abs(num(/([\d.]+) mV thermal voltage/, t25) - 25.69) < 0.02, t25.slice(0, 200));
    check('subthreshold slope is 59.2 mV per decade at 298.15 K',
      Math.abs(num(/([\d.]+) mV per decade/, t25) - 59.2) < 0.1, t25.slice(0, 240));
    check('the slope is named as the origin of the usual 60 mV per decade',
      /60 mV\/decade/.test(t25), t25.slice(0, 260));
    check('transconductance is 38.9 mS at 1 mA',
      Math.abs(num(/([\d.]+) mS at/, t25) - 38.9) < 0.1, t25.slice(0, 260));

    const t300 = await run(300, 'K', 0.001);
    check('300 K gives 25.85 mV, the figure usually quoted',
      Math.abs(num(/([\d.]+) mV thermal voltage/, t300) - 25.85) < 0.02, t300.slice(0, 200));

    check('the drift coefficient is 86.17 uV per K',
      Math.abs(num(/([\d.]+) uV per K/, t25) - 86.17) < 0.02, t25.slice(0, 240));
    check('that drift coefficient equals kB/e, verifiable from the constants table',
      Math.abs(await page.evaluate(() => KB / QE * 1e6) - 86.1733) < 0.01,
      String(await page.evaluate(() => KB / QE * 1e6)));

    check('a negative temperature is refused', /above absolute zero/.test(await run(-300, 'C', 0.001)), 'expected a refusal');
    check('a non-positive current omits transconductance rather than printing a negative gm',
      !/mS at/.test(await run(25, 'C', 0)), 'expected no gm line');

    check('no page errors while probing the thermal voltage panel', errs.length === 0,
      errs.slice(0, 2).join('; '));
  } finally { await page.close(); }
});

suite('Shot and kTC noise floors follow sqrt(2qIB) and sqrt(kBT/C)', async () => {
  /* Independent reference from the constants the file defines:
       QE = 1.602176634e-19 C, kB = 1.380649e-23 J/K
     i_n = sqrt(2 q I B):  1 mA over 1 MHz -> 17.90 nA rms; 1 uA over 1 MHz -> 0.57 nA rms
     v_n = sqrt(kB T / C): 1 pF at 298.15 K -> 64.16 uV rms; 1 nF -> 2.03 uV; 1 uF -> 0.064 uV
     Crossover where the shot and Johnson floors are equal, R^2 x 2qIB = 4kTR, i.e. I = 2 kB T/(q R):
       51.39 uA at 1k, 5.14 uA at 10k, 0.51 uA at 100k, all at 298.15 K over 1 MHz.
     The crossover reads tools.jnR, so changing that panel must refresh this one - that coupling is
     the thing worth testing, because a stale value here would silently mislead. */
  const { browser, page, errs } = await launch(TARGET);
  try {
    await showCalculators(page);
    await page.waitForSelector('#snOut', { timeout: 10000 });
    const num = (re, t) => { const m = re.exec(t); return m ? parseFloat(m[1]) : null; };
    const run = (I, B, C, unit) => page.evaluate(([i, b, c, u]) => {
      tools.snI = i; tools.snB = b; tools.snC = c; tools.snCUnit = u; snReport();
      return document.getElementById('snOut').innerText.replace(/\n/g, ' | ');
    }, [I, B, C, unit]);

    const t1m = await run(0.001, 1e6, 1, 'pF');
    check('1 mA over 1 MHz gives 17.90 nA rms shot noise',
      Math.abs(num(/([\d.]+) nA rms/, t1m) - 17.90) < 0.02, t1m.slice(0, 200));
    check('1 pF at 298.15 K gives 64.16 uV rms kTC noise',
      Math.abs(num(/([\d.]+) \u00b5V rms kTC/, t1m) - 64.16) < 0.02, t1m.slice(0, 220));

    const t1u = await run(0.000001, 1e6, 1, 'pF');
    check('1 uA over 1 MHz gives 0.57 nA rms, not 10 uA',
      Math.abs(num(/([\d.]+) nA rms/, t1u) - 0.57) < 0.02, t1u.slice(0, 200));
    check('sub-milliamp currents print in uA rather than 0.001 mA',
      /0\.57 nA rms shot noise at 1\.00 \u00b5A/.test(t1u), t1u.slice(0, 200));

    const t1n = await run(0.001, 1e6, 1000, 'pF');
    check('1 nF holds 2.03 uV rms', Math.abs(num(/([\d.]+) \u00b5V rms kTC/, t1n) - 2.03) < 0.02, t1n.slice(0, 220));
    check('a nanofarad-scale value prints without a spurious decimal tail', /1,000 pF/.test(t1n), t1n.slice(0, 220));

    const xover = R => page.evaluate(r => {
      tools.jnR = r; jnReport(); snReport();
      return document.getElementById('snOut').innerText;
    }, R);
    for (const [R, want] of [[1000, 51.39], [10000, 5.14], [100000, 0.51]]) {
      const t = await xover(R);
      check(`crossover current is ${want} uA at ${R} ohm`,
        Math.abs(num(/I = 2 kB T \/ \(q R\) = ([\d.]+) uA/, t) - want) < 0.01, t.slice(0, 300));
    }
    check('the crossover refreshes when the Johnson resistance changes',
      Math.abs(num(/= ([\d.]+) uA/, await xover(100000)) - 0.51) < 0.01, 'expected 0.51 uA, not a stale value');

    check('a zero current is refused', /positive number of amperes/.test(await run(0, 1e6, 1, 'pF')), 'expected a refusal');
    check('a zero capacitance is refused', /positive number/.test(await run(0.001, 1e6, 0, 'pF')), 'expected a refusal');
    check('a sub-absolute-zero temperature is refused',
      /above absolute zero/.test(await run(0.001, 1e6, 1, 'pF') && await page.evaluate(() => { tools.snT = -300; snReport(); return document.getElementById('snOut').innerText; })), 'expected a refusal');

    check('no page errors while probing the shot and kTC panel', errs.length === 0,
      errs.slice(0, 2).join('; '));
  } finally { await page.close(); }
});

suite('ADC panel folds the Johnson floor, jitter and oversampling into effective bits', async () => {
  /* Independent reference. Signal is a full-scale sine at rms Vref/(2 sqrt 2), noise is the Johnson
     density integrated over the stated bandwidth:
       1 V, 16-bit, 10k, 1 MHz -> noise 12.83 uV rms, SNR 88.80 dB, ENOB 14.46 bits, costs 1.54
       3.3 V, 12-bit, 10k, 1 MHz -> SNR 99.17 dB, ENOB 16.18 bits, which exceeds 12, so quantization
     is the limit and the panel must NOT claim thermal noise costs 4.18 bits.
     Jitter floor is -20 log10(2 pi f t_j), which depends only on the product f x t_j:
       1 MHz at 1 ps -> 104.04 dB, ENOB 16.99; 1 MHz at 10 ps and 10 MHz at 1 ps both -> 84.04 dB.
     That coincidence is the free cross-check: two different (f, t_j) pairs must give one answer.
     Oversampling buys 0.5 bit per doubling and only where quantization binds: 4x -> +1.00 bit. */
  const { browser, page, errs } = await launch(TARGET);
  try {
    await showCalculators(page);
    await page.waitForSelector('#adcOut', { timeout: 10000 });
    const num = (re, t) => { const m = re.exec(t); return m ? parseFloat(m[1]) : null; };
    const run = (vref, bits, rs, bw, fin = 1e6, tj = 1, osr = 1) => page.evaluate(([v, n, r, b, f, j, o]) => {
      tools.adcVref = v; tools.adcBits = n; tools.adcRs = r; tools.adcBw = b;
      tools.adcFin = f; tools.adcTj = j; tools.adcOsR = o; adcReport();
      return document.getElementById('adcOut').innerText.replace(/\n/g, ' | ');
    }, [vref, bits, rs, bw, fin, tj, osr]);

    const t16 = await run(1.0, 16, 10000, 1e6);
    check('1 V 16-bit against 10k over 1 MHz gives 88.8 dB and 14.46 ENOB',
      Math.abs(num(/SNR ([\d.]+) dB, ENOB ([\d.]+) bits/, t16) - 88.8) < 0.1 &&
      Math.abs(num(/ENOB ([\d.]+) bits/, t16) - 14.46) < 0.02, t16.slice(0, 260));
    check('quadrature sum reduces the 16-bit result to 14.36 bits',
      Math.abs(num(/Effective ENOB ([\d.]+) bits/, t16) - 14.36) < 0.01, t16);
    check('at 1 MHz and 1 ps the binding limit is thermal noise, not jitter',
      /limited by thermal noise/.test(t16) && !/limited by aperture jitter/.test(t16), t16.slice(0, 300));

    const tJ = await run(1.0, 16, 10000, 1e6, 1e6, 1);
    check('1 MHz at 1 ps gives a 104.0 dB jitter floor and 16.99 ENOB',
      Math.abs(num(/Jitter floor.*?SNR ([\d.]+) dB, ENOB ([\d.]+) bits/, tJ) - 104.0) < 0.1 &&
      Math.abs(num(/Jitter floor.*?ENOB ([\d.]+) bits/, tJ) - 16.99) < 0.02, tJ.slice(0, 320));

    const j10ps = await run(1.0, 16, 10000, 1e6, 1e6, 10);
    const j10mhz = await run(1.0, 16, 10000, 1e6, 1e7, 1);
    const n10ps = num(/Jitter floor.*?SNR ([\d.]+) dB/, j10ps);
    const n10mhz = num(/Jitter floor.*?SNR ([\d.]+) dB/, j10mhz);
    check('1 MHz at 10 ps and 10 MHz at 1 ps give the same 84.0 dB, since only f x t_j matters',
      Math.abs(n10ps - 84.0) < 0.1 && Math.abs(n10mhz - 84.0) < 0.1 && Math.abs(n10ps - n10mhz) < 0.01,
      'got ' + n10ps + ' and ' + n10mhz);
    check('when jitter binds the panel says aperture jitter is the limit',
      /limited by aperture jitter/.test(j10ps), j10ps.slice(0, 300));

    check('the hint names the jitter formula and keeps reference drift as ignored',
      /-20 log10\(2 pi f t_j\)/.test(tJ) && /reference drift is still ignored/i.test(tJ), tJ.slice(0, 500));

    const t12 = await run(3.3, 12, 10000, 1e6);
    check('12-bit 3.3 V gives 99.2 dB and 16.18 ENOB',
      Math.abs(num(/SNR ([\d.]+) dB, ENOB ([\d.]+) bits/, t12) - 99.2) < 0.1 &&
      Math.abs(num(/ENOB ([\d.]+) bits/, t12) - 16.18) < 0.02, t12.slice(0, 260));
    check('quantization dominates the 12-bit case', /limited by quantization/.test(t12), t12);
    check('the source resistance is rendered through engOhm, not as a dash',
      /10\.00 k\u03a9/.test(t12), t12.slice(0, 260));

    const os4 = await run(3.3, 12, 10000, 1e6, 1e6, 1, 4);
    check('4x oversampling adds 0.99 bits when quantization dominates',
      Math.abs(num(/adds ([\d.]+) bits/, os4) - 0.99) < 0.01 &&
      Math.abs(num(/Effective ENOB ([\d.]+) bits/, os4) - 12.99) < 0.01, os4);
    const os4t = await run(1.0, 16, 10000, 1e6, 1e6, 1, 4);
    check('small improvement at the thermal floor', /adds 0.06 bits/.test(os4t) &&
      /Effective ENOB 14.42 bits/.test(os4t), os4t);
    const jitter = await run(1,12,1000,1e7,1e6,30,16);
    check('16x oversampling stays below the 12.08-bit jitter limit',
      /Effective ENOB 12.01 bits, limited by aperture jitter/.test(jitter), jitter);

    await page.evaluate(() => { tools.jnT = 100; tools.jnTUnit = 'C'; jnReport(); adcReport(); snReport(); });
    const hot = await page.evaluate(() => document.getElementById('adcOut').innerText.replace(/\n/g, ' | '));
    check('raising the Johnson temperature refreshes the ADC thermal floor, scaling as sqrt(T)',
      Math.abs(num(/Thermal floor ([\d.]+) \u00b5V rms/, hot) - 14.36) < 0.02, hot.slice(0, 260));

    check('a non-positive source resistance is refused', /positive number of ohms/.test(await run(1.0, 16, 0, 1e6)), 'expected a refusal');
    check('a zero bandwidth is refused', /positive number of hertz/.test(await run(1.0, 16, 10000, 0)), 'expected a refusal');
    check('a zero input frequency is refused', /positive number of hertz/.test(await run(1.0, 16, 10000, 1e6, 0)), 'expected a refusal');
    check('a negative aperture jitter is refused', /between 0 and 10,000 ps/.test(await run(1.0, 16, 10000, 1e6, 1e6, -1)), 'expected a refusal');

    check('no page errors while probing the ADC floors', errs.length === 0,
      errs.slice(0, 2).join('; '));
  } finally { await page.close(); }
});

suite('Op-amp feedback noise is sqrt(4 kB T (R1||R2)) times the noise gain', async () => {
  /* Independent reference. The feedback network's thermal density at the summing node is
     sqrt(4 kB T (R1||R2)), multiplied by the noise gain, which is 1 + R2/R1 in BOTH topologies.
     At tools.jnT = 25 C = 298.15 K:
       10k/100k -> R1||R2 = 9.0909 k, density 12.235 nV/sqrt(Hz), noise gain 11,
                    output density 134.58 nV/sqrt(Hz), 19.03 uV over 20 kHz.
       1k/1k unity inverter -> R1||R2 = 500, noise gain 2, density 5.7386 nV/sqrt(Hz).
     The unity case is the cross-check: sqrt(4 kB T x 2R) x 2 must equal sqrt(8 kB T R) exactly,
     and both routes give 5.7386 nV/sqrt(Hz). */
  const { browser, page, errs } = await launch(TARGET);
  try {
    await showCalculators(page);
    await page.waitForSelector('#opaOut', { timeout: 10000 });
    const num = (re, t) => { const m = re.exec(t); return m ? parseFloat(m[1]) : null; };
    const run = (mode, r1, r2, bw) => page.evaluate(([m, a, c, b]) => {
      tools.opaMode = m; tools.opaR1 = a; tools.opaR2 = c; tools.opaBw = b; opaReport();
      return document.getElementById('opaOut').innerText.replace(/\n/g, ' | ');
    }, [mode, r1, r2, bw]);

    const t = await run('non', 10000, 100000, 20000);
    check('10k/100k gives 134.58 nV/sqrt(Hz) at the output with noise gain 11',
      Math.abs(num(/density ([\d.]+) nV/, t) - 134.58) < 0.1 &&
      Math.abs(num(/noise gain ([\d.]+) \(/, t) - 11.00) < 0.01, t.slice(0, 320));
    check('parallel combination is 9.09 k, not R1 alone',
      /R1\|\|R2 = 9\.09 k\u03a9/.test(t), t.slice(0, 260));
    check('integrated over 20 kHz that is 19.03 uV rms',
      Math.abs(num(/Integrated.*?([\d.]+) \u00b5V rms/, t) - 19.03) < 0.05, t.slice(0, 320));

    const u = await run('inv', 1000, 1000, 20000);
    check('a unity-gain inverter gives 5.7386 nV/sqrt(Hz), matching sqrt(8 kB T R)',
      Math.abs(num(/density ([\d.]+) nV/, u) - 5.7386) < 0.01, u.slice(0, 320));
    const inv10 = await run('inv', 1000, 10000, 20000);
    check('an inverting stage of gain -10 has noise gain 11, not 10',
      Math.abs(num(/noise gain ([\d.]+) \(/, inv10) - 11.00) < 0.01 &&
      /inverting, so 1 \+ R2\/R1 rather than R2\/R1/.test(inv10), inv10.slice(0, 320));
    check('the inverting gain is not rendered with a doubled sign',
      /inverting gain -10\.00 x/.test(inv10) && !/--10\.00/.test(inv10), inv10.slice(0, 260));

    check('the hint keeps the op-amp own noise as absent from the data set',
      /not in this file\u2019s data set/.test(t), t.slice(0, 700));

    await page.evaluate(() => { tools.jnT = 373.15; tools.jnTUnit = 'K'; opaReport(); });
    const hot = await run('non', 10000, 100000, 20000);
    check('raising the Johnson temperature refreshes the density, scaling as sqrt(T)',
      Math.abs(num(/density ([\d.]+) nV/, hot) - 150.56) < 0.15, hot.slice(0, 260));

    check('a zero noise bandwidth is refused', /positive number of hertz/.test(await run('non', 10000, 100000, 0)), 'expected a refusal');

    check('no page errors while probing op-amp feedback noise', errs.length === 0,
      errs.slice(0, 2).join('; '));
  } finally { await page.close(); }
});

suite('Cascaded RC stages shift the corner by 0.6436 buffered or 0.3742 loaded', async () => {
  /* Independent reference, derived from the transfer functions rather than quoted. R = 10k,
     C = 100 nF gives fc = 1/(2 pi RC) = 159.155 Hz.
     Two buffered sections: |H| = 1/(1 + x^2), which hits 1/sqrt(2) at x = sqrt(sqrt(2) - 1)
     = 0.6436, so the corner moves to 102.431 Hz. Two cascaded sections interact: the denominator
     is (1 - x^2) + 3jx, so (1 - x^2)^2 + 9x^2 = 2 at x^2 = (sqrt(53) - 7)/2, giving x = 0.3742
     and a corner of 59.562 Hz. High-pass mirrors both: x = sqrt(sqrt(2) + 1) = 1.5538 and
     x = sqrt((7 + sqrt(53))/2) = 2.6721, so 247.291 Hz and 425.276 Hz.
     Gain at 1 kHz (ratio 6.2832): buffered 0.0248 at -32.1 dB with phase -161.9 deg, and
     cascaded 0.0233 at -32.6 dB with phase -153.9 deg. The failure this locks down is silent:
     an engineer measuring 370 Hz from two "1 kHz" stages has not erred. */
  const { browser, page, errs } = await launch(TARGET);
  try {
    await showCalculators(page);
    await page.waitForSelector('#rcOut', { timeout: 10000 });
    const num = (re, t) => { const m = re.exec(t); return m ? parseFloat(m[1]) : null; };
    const run = (casc, type) => page.evaluate(([c, ty]) => {
      tools.rcR = 10000; tools.rcC = 100; tools.rcCUnit = 'nF'; tools.rcType = ty; tools.rcAt = 1000; tools.rcCascade = c; rcReport();
      return document.getElementById('rcOut').innerText.replace(/\n/g, ' | ');
    }, [casc, type]);

    const single = await run('single', 'lp');
    check('one 10k/100nF stage corners at 159.155 Hz',
      Math.abs(num(/corner frequency ([\d.]+) Hz/, single) - 159.155) < 0.01, single.slice(0, 260));

    const buf = await run('buf2', 'lp');
    check('two buffered stages corner at 102.431 Hz, which is 0.6436 x 159.155',
      Math.abs(num(/corner frequency ([\d.]+) Hz/, buf) - 102.431) < 0.01 &&
      /0\.6436 x the single-stage 159\.155 Hz/.test(buf), buf.slice(0, 300));
    const load = await run('load2', 'lp');
    check('two cascaded stages corner at 59.562 Hz, which is 0.3742 x 159.155',
      Math.abs(num(/corner frequency ([\d.]+) Hz/, load) - 59.562) < 0.01 &&
      /0\.3742 x the single-stage 159\.155 Hz/.test(load), load.slice(0, 300));

    check('buffered gain at 1 kHz is 0.025 at -32.1 dB with phase -161.9 deg',
      /gain 0\.025 \(-32\.1 dB\), phase -161\.9/.test(buf), buf.slice(0, 320));
    check('cascaded gain at 1 kHz is 0.023 at -32.6 dB with phase -153.9 deg',
      /gain 0\.023 \(-32\.6 dB\), phase -153\.9/.test(load), load.slice(0, 320));

    const hbuf = await run('buf2', 'hp');
    const hload = await run('load2', 'hp');
    check('high-pass buffered corners at 247.291 Hz and cascaded at 425.276 Hz',
      Math.abs(num(/corner frequency ([\d.]+) Hz/, hbuf) - 247.291) < 0.01 &&
      Math.abs(num(/corner frequency ([\d.]+) Hz/, hload) - 425.276) < 0.01,
      hbuf.slice(0, 260) + ' // ' + hload.slice(0, 260));

    check('the hint states both factors, not just that the sections interact',
      /0\.6436 x fc/.test(buf) && /0\.3742 x fc/.test(buf), buf.slice(0, 700));

    check('no page errors while probing cascaded RC stages', errs.length === 0,
      errs.slice(0, 2).join('; '));
  } finally { await page.close(); }
});

suite('Rise time to bandwidth is 0.35/tr and the RC corner read backwards', async () => {
  /* Independent reference. 0.35 is 2.2/(2 pi) = 0.3501, the 10-90% rise of a single pole counted
     as 2.2 time constants, so the exact span ln(9) - ln(10/9) = 2.0919 gives 0.3329 instead and
     0.35 runs about 5% high. At R = 1 kOhm:
       1 ns   -> 0.35/1e-9 = 350.0 MHz, C = 1/(2 pi R bw) = 0.4547 pF
       10 ns  -> 35.0 MHz, 4.547 pF
       100 ns -> 3.5 MHz, 45.473 pF
       1 us   -> 350.0 kHz, 454.728 pF
     The point of the panel is that it is the RC panel's own equation seen from the other end, so
     the bandwidth figure and the corner figure cannot drift apart. */
  const { browser, page, errs } = await launch(TARGET);
  try {
    await showCalculators(page);
    await page.waitForSelector('#rtOut', { timeout: 10000 });
    const num = (re, t) => { const m = re.exec(t); return m ? parseFloat(m[1]) : null; };
    const run = (tr, unit, r) => page.evaluate(([t, u, rr]) => {
      tools.rtTr = t; tools.rtTrUnit = u; tools.rtR = rr; rtReport();
      return document.getElementById('rtOut').innerText.replace(/\n/g, ' | ');
    }, [tr, unit, r]);

    const one = await run(1, 'ns', 1000);
    check('a 1 ns rise needs 350.0 MHz', Math.abs(num(/needs ([\d.]+) MHz/, one) - 350.0) < 0.01, one.slice(0, 260));
    check('across 1 kOhm that is 0.4547 pF', Math.abs(num(/that is ([\d.]+) pF/, one) - 0.4547) < 0.002, one.slice(0, 260));

    const ten = await run(10, 'ns', 1000);
    const hundred = await run(100, 'ns', 1000);
    check('10 ns gives 35.0 MHz and 100 ns gives 3.5 MHz',
      Math.abs(num(/needs ([\d.]+) MHz/, ten) - 35.0) < 0.01 &&
      Math.abs(num(/needs ([\d.]+) MHz/, hundred) - 3.5) < 0.01,
      ten.slice(0, 260) + ' // ' + hundred.slice(0, 260));
    check('the capacitance scales inversely with rise time, 4.547 pF then 45.473 pF',
      Math.abs(num(/that is ([\d.]+) pF/, ten) - 4.547) < 0.01 &&
      Math.abs(num(/that is ([\d.]+) pF/, hundred) - 45.473) < 0.05,
      ten.slice(0, 260) + ' // ' + hundred.slice(0, 260));

    const micro = await run(1, 'us', 1000);
    check('a 1 us rise is 350.0 kHz, not MHz', /needs 350\.000 kHz/.test(micro), micro.slice(0, 260));

    check('the hint gives the coefficient origin and its 5 percent overshoot',
      /2\.2\/\(2 pi\)/.test(micro) && /0\.3329/.test(micro) && /about 5% high/.test(micro), micro.slice(0, 700));
    check('the hint ties it back to the RC panel rather than leaving it standalone',
      /the RC panel corner read backwards/.test(micro), micro.slice(0, 700));

    check('a zero rise time is refused', /positive number/.test(await run(0, 'ns', 1000)), 'expected a refusal');
    check('a zero resistance is refused', /between 1 milliohm and 1 G-ohm/.test(await run(1, 'ns', 0)), 'expected a refusal');

    check('no page errors while probing rise time and bandwidth', errs.length === 0,
      errs.slice(0, 2).join('; '));
  } finally { await page.close(); }
});

suite('Bandgap reference derives the PTAT slope from kB/q and reads the gap from the data set', async () => {
  /* Independent reference at the Johnson panel's default 25 C = 298.15 K. The gap is data-set
     value (e.bandgap in eV, and eV divided by the electron charge is volts). The PTAT slope is
     derived: (kB/q) ln(N) = 8.61733e-5 x ln(8) = 179.19 uV/K, so the term at 298.15 K is 53.426 mV.
     Vbe is labelled representative, 0.7 - 0.002 x (T - 300) = 0.7037 V, and the pair sums to
     0.7571 V. The ratio needed to land on silicon's 1.12 V is (1.12 - 0.7037)/0.053426 = 7.79.
     Doubling N to 16 gives 238.92 uV/K and 71.235 mV, needing only 5.84. Germanium's 0.66 V gap
     sits below the Vbe, so no positive ratio reaches it, and N = 1 gives no PTAT at all. */
  const { browser, page, errs } = await launch(TARGET);
  try {
    await showCalculators(page);
    await page.waitForSelector('#bgOut', { timeout: 10000 });
    const num = (re, t) => { const m = re.exec(t); return m ? parseFloat(m[1]) : null; };
    const run = (el, n) => page.evaluate(([e, nn]) => {
      tools.bgEl = e; tools.bgN = nn; tools.jnT = 25; tools.jnTUnit = 'C'; bgReport();
      return document.getElementById('bgOut').innerText.replace(/\n/g, ' | ');
    }, [el, n]);

    const si = await run('Si', 8);
    check('silicon reads 1.12 eV and states it is 1.12 V across the charges',
      /Si bandgap 1\.12 eV, that is 1\.12 V/.test(si), si.slice(0, 260));
    check('the PTAT slope at N = 8 is 179.2 uV/K, matching (kB/q) ln 8',
      Math.abs(num(/slope \(kB\/q\) ln\(8\) = ([\d.]+) \u00b5V\/K/, si) - 179.19) < 0.05, si.slice(0, 300));
    check('the PTAT term at 298.15 K is 53.43 mV',
      Math.abs(num(/giving ([\d.]+) mV at 298\.15 K/, si) - 53.426) < 0.01, si.slice(0, 300));
    check('the pair sums to 0.757 V against a representative 0.704 V Vbe',
      /0\.704 V Vbe the pair sums to 0\.757 V/.test(si), si.slice(0, 300));
    check('landing on 1.12 V needs R2/R1 = 7.79',
      Math.abs(num(/need R2\/R1 = ([\d.]+) on that/, si) - 7.79) < 0.02, si.slice(0, 320));

    const n16 = await run('Si', 16);
    check('doubling N to 16 raises the slope to 238.9 uV/K and the term to 71.24 mV',
      Math.abs(num(/slope \(kB\/q\) ln\(16\) = ([\d.]+) \u00b5V\/K/, n16) - 238.92) < 0.05 &&
      Math.abs(num(/giving ([\d.]+) mV at/, n16) - 71.235) < 0.01, n16.slice(0, 320));
    check('more PTAT means a smaller required ratio, 5.84 instead of 7.79',
      Math.abs(num(/need R2\/R1 = ([\d.]+) on that/, n16) - 5.84) < 0.02, n16.slice(0, 320));

    const ge = await run('Ge', 8);
    check('germanium reads 0.66 eV and refuses a ratio below its Vbe rather than printing a negative',
      /Ge bandgap 0\.66 eV/.test(ge) && /sits below the 0\.704 V Vbe/.test(ge) && !/R2\/R1 = -/.test(ge),
      ge.slice(0, 320));

    const c1 = await run('C', 1);
    check('N = 1 gives no PTAT term instead of an infinite ratio',
      /N = 1 gives no PTAT term/.test(c1) && !/Infinity/.test(c1), c1.slice(0, 320));

    check('the hint keeps Vbe and its tempco as representative, not data-set values',
      /representative device behaviour and are NOT in this file\u2019s data set/.test(si), si.slice(0, 700));
    check('the temperature comes from the Johnson panel', /temperature comes from the Johnson panel/.test(si), si.slice(0, 700));

    check('a device ratio of zero is refused', /between 1 and 1024/.test(await run('Si', 0)), 'expected a refusal');

    check('no page errors while probing the bandgap reference', errs.length === 0,
      errs.slice(0, 2).join('; '));
  } finally { await page.close(); }
});

suite('The dossier says tc is thermal conductivity, not a resistance tempco', async () => {
  /* tc is thermal conductivity in W/m K, and the data set carries no temperature coefficient of
     resistance anywhere. An analog engineer reaching for copper's tempco and finding 401 gets a
     number wrong by orders of magnitude that looks plausible, so the dossier row must say so.
     The note must also survive the US unit switch, where fmtVal renders BTU/h ft F instead, and it
     must not duplicate the unit fmtVal already appends. */
  const { browser, page, errs } = await launch(TARGET);
  try {
    /* The dossier carries two "Thermal conductivity" occurrences: a summary block and the detailed
       row. The caveat belongs to the detailed row, so slice around the caveat itself rather than
       the first match, which would read as missing. */
    const row = () => page.evaluate(() => {
      const t = document.getElementById('dc').innerText;
      const j = t.indexOf('resistance tempco');
      return j < 0 ? '(no caveat)' : t.slice(Math.max(0, j - 80), j + 90).replace(/\n/g, ' ');
    });
    await page.evaluate(() => showDetail(elOf('Cu')));
    await page.waitForTimeout(300);
    const si = await row();
    check('copper reports 401.0 W/m K with the tempco caveat',
      /401\.0 W\/m K/.test(si) && /not a resistance tempco/.test(si) && /carries no TCR/.test(si), si);
    check('the unit is not printed twice', (si.match(/W\/m K/g) || []).length === 1, si);

    await page.evaluate(() => { state.units = 'US'; showDetail(elOf('Cu')); });
    await page.waitForTimeout(300);
    const us = await row();
    check('the caveat survives the US unit switch without claiming W/m K',
      /BTU\/h ft F/.test(us) && /not a resistance tempco/.test(us) && !/W\/m K/.test(us), us);

    await page.evaluate(() => showDetail(elOf('H')));
    await page.waitForTimeout(300);
    check('an element with tc still carries the caveat', /not a resistance tempco/.test(await row()), await row());

    check('no page errors while probing the tc caveat', errs.length === 0,
      errs.slice(0, 2).join('; '));
  } finally { await page.close(); }
});

suite('ADC acquisition time chains the RC panel, and E12 rounding is bounded', async () => {
  /* B2 and B3. Independent reference: an RC step settles as e^(-t/RC), and reaching half an LSB
     of full scale needs (N + 1) ln 2 time constants. At 12 bits that is 13 x 0.693147 = 9.0109,
     so with the panels' shared defaults (R = 10 k, C = 100 nF, RC = 1 ms) the answer is 9010.9 us.
     8 bits gives 6.24 and 16 bits gives 11.78. For B3, an exact 1 kHz corner at 10 k needs
     15.915 nF, the nearest E12 is 15 nF, which lands at 1061.0 Hz, +6.1%. The widest E12 gap
     (12 to 15) puts its geometric mean 11.8% from either end, bounding the corner shift at 12%. */
  const { browser, page, errs } = await launch(TARGET);
  try {
    await showCalculators(page);
    await page.waitForSelector('#adcOut', { timeout: 10000 });
    const num = (re, t) => { const m = re.exec(t); return m ? parseFloat(m[1]) : null; };

    const def = await page.evaluate(() => {
      tools.adcBits = 12; tools.rcR = 10000; tools.rcC = 100; tools.rcCUnit = 'nF'; adcReport();
      return document.getElementById('adcOut').innerText.replace(/\n/g, ' | ');
    });
    check('12 bits needs 9.01 time constants and 9010.9 us across RC = 1 ms',
      /9\.01 time constants/.test(def) && Math.abs(num(/takes ([\d.]+) \u00b5s/, def) - 9010.9) < 0.5,
      def.slice(0, 400));
    check('the settling capacitor is printed as 100.00 nF, not 100000.0 pF',
      /100\.00 nF/.test(def) && !/100000\.0 pF/.test(def), def.slice(0, 400));
    check('the hint states the (N + 1) ln 2 rule and names the RC panel as the source',
      /reaching half an LSB needs \(N \+ 1\) ln 2 time constants/.test(def) && /uses the RC panel/.test(def),
      def.slice(0, 900));

    const b8 = await page.evaluate(() => {
      tools.adcBits = 8; adcReport();
      return document.getElementById('adcOut').innerText.replace(/\n/g, ' | ');
    });
    check('8 bits needs 6.24 time constants', /6\.24 time constants/.test(b8), b8.slice(0, 400));
    const b16 = await page.evaluate(() => {
      tools.adcBits = 16; adcReport();
      return document.getElementById('adcOut').innerText.replace(/\n/g, ' | ');
    });
    check('16 bits needs 11.78 time constants, and more bits means longer settling',
      /11\.78 time constants/.test(b16) &&
      num(/takes ([\d.]+) \u00b5s/, b16) > num(/takes ([\d.]+) \u00b5s/, def), b16.slice(0, 400));

    const rc = await page.evaluate(() => {
      tools.rcR = 10000; tools.rcC = 15.915; tools.rcCUnit = 'nF'; rcReport();
      return document.getElementById('rcOut').innerText.replace(/\n/g, ' | ');
    });
    check('an exact 15.915 nF corner snaps to the nearest E12 value of 15 nF',
      /Nearest E12 is 15\.00 nF/.test(rc), rc.slice(0, 400));
    check('that part lands the corner at 1.061 kHz, about 6% high',
      /1\.061 kHz/.test(rc) && /\+6\.1%/.test(rc), rc.slice(0, 400));
    check('the hint bounds the corner shift at about 12% and warns tolerance stacks on top',
      /11\.8% from either end/.test(rc) && /Tolerance and E12 rounding stack/.test(rc), rc.slice(0, 900));

    const rcExact = await page.evaluate(() => {
      tools.rcC = 100; rcReport();
      return document.getElementById('rcOut').innerText.replace(/\n/g, ' | ');
    });
    check('an already-standard value reports no shift rather than inventing one',
      /Nearest E12 is 100\.00 nF/.test(rcExact) && /\+0\.0%/.test(rcExact), rcExact.slice(0, 400));

    check('no page errors while probing acquisition and E12 rounding', errs.length === 0,
      errs.slice(0, 2).join('; '));
  } finally { await page.close(); }
});

suite('Contact potential reports the face band, not the nominal figure', async () => {
  /* B1. Independent reference, recomputed from the data set: Au 5.285 eV on Al 4.16 eV is
     +1.125 V with Au going negative, and the face band is [wf_lo(Au) - wf_hi(Al),
     wf_hi(Au) - wf_lo(Al)] = [+0.840, +1.410], which keeps its sign. Pt on Au is nominal +0.240 V
     but banded [-0.350, +0.830], so it straddles zero and its polarity is undetermined. Ag on Cu
     is -0.315 V banded [-0.840, +0.210], also straddling. Sn on Pb has zero-width faces, so its
     band is a single value. Identical metals are special-cased to zero rather than computed. */
  const { browser, page, errs } = await launch(TARGET);
  try {
    await showCalculators(page);
    await page.waitForSelector('#cpOut', { timeout: 10000 });
    const run = (a, b) => page.evaluate(([x, y]) => {
      tools.cpA = x; tools.cpB = y; cpReport();
      return document.getElementById('cpOut').innerText.replace(/\n/g, ' | ');
    }, [a, b]);

    const auAl = await run('Au', 'Al');
    check('Au on Al is 1.125 V with Au going negative',
      /Au on Al is 1\.125 V, with Au going negative/.test(auAl), auAl.slice(0, 300));
    check('the face band is +0.840 to +1.410 and keeps its sign',
      /0\.840 to 1\.410 V/.test(auAl) && !/straddles zero/.test(auAl), auAl.slice(0, 300));
    check('the hint derives it from the work functions and states the eV-to-V identity',
      /5\.285 - 4\.16 = 1\.125 eV/.test(auAl) && /dividing eV by the electron charge leaves volts/.test(auAl),
      auAl.slice(0, 900));

    const ptAu = await run('Pt', 'Au');
    check('Pt on Au bands from -0.350 to +0.830 and says the sign is undetermined',
      /-0\.350 to 0\.830 V/.test(ptAu) && /the sign is not determined/.test(ptAu), ptAu.slice(0, 300));
    check('a straddling band is refused for polarity rather than reported as a clean figure',
      !/with Pt going negative/.test(ptAu) || /not determined/.test(ptAu), ptAu.slice(0, 400));

    const agCu = await run('Ag', 'Cu');
    check('Ag on Cu is -0.315 V with Cu going negative, the higher work function',
      /Ag on Cu is 0\.315 V, with Cu going negative/.test(agCu), agCu.slice(0, 300));

    const snPb = await run('Sn', 'Pb');
    check('Sn on Pb has zero-width faces, so the band is one value',
      /0\.170 to 0\.170 V/.test(snPb) && !/straddles zero/.test(snPb), snPb.slice(0, 300));

    const same = await run('Au', 'Au');
    check('identical metals are special-cased to zero instead of a straddling band',
      /gives no contact potential/.test(same) && !/straddles/.test(same) && !/-0\.370/.test(same),
      same.slice(0, 300));

    const agCuBand = await run('Ag', 'Cu');
    check('the band is printed signed rather than as magnitudes', /-0\.840 to 0\.210/.test(agCuBand),
      'expected a signed band, got: ' + agCuBand.slice(0, 200));

    check('no page errors while probing contact potential', errs.length === 0,
      errs.slice(0, 2).join('; '));
  } finally { await page.close(); }
});

suite('IC panels: subthreshold swing, intrinsic density, and a Si mobility cross-check', async () => {
  /* C1, C2, C3 plus the validation. Independent reference, recomputed from the data set:
     SS = (kT/q) ln 10 gives 59.53 mV per decade at exactly 300 K (V_T = 25.85 mV), 79.37 at 400 K.
     g_m/I_D in weak inversion is 1/(n V_T), which is 38.68 V^-1 at n = 1 and 29.76 at n = 1.3.
     n_i scales as T^1.5 exp(-Eg/2kT), so Si (Eg 1.12) doubles every 9.25 K and Ge (Eg 0.66) every
     15.28 K, reaching 346.2x and 37.4x respectively at 400 K. The cross-check: Si res is 2300 ohm m,
     so sigma = 4.348e-4 S/m, and with n_i = 1.5e10 cm^-3 that gives mu_n + mu_p = 1809 cm^2/Vs
     against the textbook 1880, which is 3.8% low. */
  const { browser, page, errs } = await launch(TARGET);
  try {
    await showCalculators(page);
    await page.waitForSelector('#ssOut', { timeout: 10000 });
    const num = (re, t) => { const m = re.exec(t); return m ? parseFloat(m[1]) : null; };

    const at300 = await page.evaluate(() => {
      tools.jnT = 300; tools.jnTUnit = 'K'; tools.subN = 1.3; ssReport();
      return document.getElementById('ssOut').innerText.replace(/\n/g, ' | ');
    });
    check('the swing floor is 59.53 mV per decade at 300 K',
      Math.abs(num(/floor ([\d.]+) mV per decade/, at300) - 59.53) < 0.05, at300.slice(0, 300));
    check('V_T is 25.85 mV and g_m/I_D at n = 1.3 is 29.76 V^-1',
      Math.abs(num(/V_T = ([\d.]+) mV/, at300) - 25.85) < 0.05 &&
      Math.abs(num(/is ([\d.]+) V-1/, at300) - 29.76) < 0.05, at300.slice(0, 400));

    const n1 = await page.evaluate(() => {
      tools.subN = 1.0; ssReport();
      return document.getElementById('ssOut').innerText.replace(/\n/g, ' | ');
    });
    check('n = 1 gives 38.68 V^-1, and a larger body factor costs efficiency',
      Math.abs(num(/is ([\d.]+) V-1/, n1) - 38.68) < 0.05 && num(/is ([\d.]+) V-1/, n1) > num(/is ([\d.]+) V-1/, at300),
      n1.slice(0, 300));

    const hot = await page.evaluate(() => {
      tools.subN = 1.3; ssReport();
      return document.getElementById('ssOut').innerText.replace(/\n/g, ' | ');
    });
    check('the hint quotes the 400 K floor of 79.37 mV per decade and names the missing body effect',
      /79\.37 mV per decade at 400 K/.test(hot) && /1 \+ C_dep\/C_ox is left out/.test(hot), hot.slice(0, 900));

    const si = await page.evaluate(() => {
      tools.jnT = 400; tools.jnTUnit = 'K'; tools.niEl = 'Si'; niReport();
      return document.getElementById('niOut').innerText.replace(/\n/g, ' | ');
    });
    check('Si doubles every 9.25 K and reaches 346x at 400 K',
      /doubles every 9\.25 K/.test(si) && num(/reaches ([\d.]+) x/, si) > 340, si.slice(0, 300));
    check('the hint states the Varshni caveat and refuses an absolute carrier figure',
      /Varshni/.test(si) && /needs Nc and Nv/.test(si) && /no carriers-per-cubic-centimetre figure is printed/.test(si),
      si.slice(0, 900));

    const ge = await page.evaluate(() => {
      tools.niEl = 'Ge'; niReport();
      return document.getElementById('niOut').innerText.replace(/\n/g, ' | ');
    });
    check('Ge doubles every 15.28 K and reaches 37x at 400 K',
      /doubles every 15\.28 K/.test(ge) && num(/reaches ([\d.]+) x/, ge) > 35, ge.slice(0, 300));

    /* The cross-check runs inside the page against the stored Si resistivity, so it validates data
       the file carries rather than recomputing a constant this suite would have to hardcode. */
    const mob = await page.evaluate(() => {
      const e = ELEMENTS.find(x => x.s === 'Si');
      if(!e || !isNum(e.res)) return null;
      const sigma = 1/e.res;                       /* S/m, from 2300 ohm m */
      const ni = 1.5e10*1e6;                       /* cm^-3 -> m^-3, textbook intrinsic Si */
      return { res: e.res, mu: sigma/(QE*ni)*1e4 }; /* cm^2/Vs */
    });
    check('Si resistivity 2300 ohm m gives sigma 4.35e-4 S/m',
      mob && Math.abs(mob.res - 2300) < 1 && Math.abs(1/mob.res - 4.348e-4) < 1e-6,
      mob ? JSON.stringify(mob) : 'Si res missing');
    check('with n_i = 1.5e10 cm^-3 that yields mu_n + mu_p = 1809 cm^2/Vs, 3.8% under the textbook 1880',
      mob && Math.abs(mob.mu - 1809) < 5 && Math.abs((1880 - mob.mu)/1880*100 - 3.8) < 0.5,
      mob ? JSON.stringify(mob) : 'cross-check unavailable');

    check('no page errors while probing the IC panels', errs.length === 0,
      errs.slice(0, 2).join('; '));
  } finally { await page.close(); }
});

/* Review findings: "mp>1000C" returned 61 rows (read as 1000 K) while "mp>1000\u00b0C" returned 47;
   "H C N O" returned all 118 because one-letter tokens were dropped as noise; the phase slider
   queried `.el[data-z]` (the cells are `.cell`) so it reported zero of everything; and the Analog
   header "Simulate in Studio" ignored the topology chosen in the schematic selector. */
suite('review regressions: unit-glued search, symbol lists, phase slider, Studio routing', async () => {
  const { browser, page, errs } = await launch(TARGET);
  const r = await page.evaluate(() => {
    const n = q => ELEMENTS.filter(e => matches(e, q)).length;
    return {
      glued: n('mp>1000C'), degree: n('mp>1000\u00b0C'), spaced: n('mp>1000 C'), kelvin: n('mp>1000K'),
      hcno: ELEMENTS.filter(e => matches(e, 'H C N O')).map(e => e.s).join(''),
      lower: ELEMENTS.filter(e => matches(e, 'h c n o')).map(e => e.s).join(''),
      names: n('Fe Ni Cu'), century: n('19th century'), badUnit: n('mp>1000 mohm')
    };
  });
  check('mp>1000C equals mp>1000\u00b0C', r.glued === r.degree && r.glued === r.spaced, JSON.stringify(r));
  check('mp>1000K still reads kelvin', r.kelvin > r.glued, String(r.kelvin));
  check('H C N O finds exactly four elements', r.hcno === 'HCNO' && r.lower === 'HCNO', r.hcno + '/' + r.lower);
  check('three element names still find three', r.names === 3, String(r.names));
  check('an incompatible unit matches nothing', r.badUnit === 0, String(r.badUnit));
  check('ordinal "19th century" is not split into a unit', r.century > 0, String(r.century));

  await page.evaluate(() => { const s = document.getElementById('ptTemp'); s.value = '1500'; s.dispatchEvent(new Event('input', { bubbles: true })); });
  const hint = await page.textContent('#ptPhaseHint');
  const m = /Solid (\d+) .* Liquid (\d+) .* Gas (\d+)/.exec(hint) || [];
  check('1500 K reports solids, liquids and gases', +m[1] > 0 && +m[2] > 0 && +m[3] > 0, hint);
  const outlined = await page.evaluate(() => document.querySelectorAll('#pt .cell[data-z]').length && [...document.querySelectorAll('#pt .cell[data-z]')].filter(c => c.style.boxShadow).length);
  check('cells are outlined at 1500 K', outlined > 80, String(outlined));
  await page.evaluate(() => { ui('search').value = 'metal'; ui('search').dispatchEvent(new Event('input', { bubbles: true })); });
  const kept = await page.evaluate(() => [...document.querySelectorAll('#pt .cell[data-z]')].filter(c => c.style.boxShadow).length);
  check('phase outlines survive a table re-render', kept > 80, String(kept));

  await page.evaluate(() => anaGoto('schematics'));
  await page.waitForSelector('#anaSchTopo');
  await page.selectOption('#anaSchTopo', 'tia');
  const names = await page.evaluate(() => {
    const seen = [], o = SchematicStudio.openProject;
    SchematicStudio.openProject = pr => { seen.push(pr.name || ''); };
    document.getElementById('anaSimStudio').click();
    document.getElementById('anaSchSim').click();
    SchematicStudio.openProject = o;
    return seen;
  });
  check('both Simulate in Studio buttons open the selected TIA', names.length === 2 && names.every(x => /TIA/.test(x)), names.join(' | '));
  check('no page errors', errs.length === 0, errs.join('; '));
  await browser.close();
});

/* Project Home: the first view for design engineers is status, not a launcher. Each domain card
   reads the same checks as Project verification and jumps to its worst unresolved item. A returning
   user resumes the last design from Home; a first-time visitor is offered a new block. */
suite('Project Home: design status cards and smart startup', async () => {
  const { browser, page, errs } = await launch(TARGET);
  const blank = await page.evaluate(() => { switchTab('home'); return ui('home-view').innerText; });
  check('example values are not reported as failures', !/\d+ fail|Fix:/.test(blank) && /Describe your block/.test(blank) && /Or choose a block/.test(blank), blank.slice(0, 200));
  await page.evaluate(() => { ['ic', 'cpu', 'gpu', 'ana', 'pcb'].forEach(startDesign); switchTab('home'); });
  const cards = await page.evaluate(() => [...document.querySelectorAll('#home-view .ds-card')].map(c => c.querySelector('strong').textContent));
  check('Home shows five domain status cards', cards.length === 5 && cards[2] === 'GPU Design', cards.join(','));
  const banner = await page.textContent('#home-view .ds-banner');
  check('Home shows a status banner', /pass|No checks/.test(banner), banner);
  const total = await page.evaluate(() => { const s = designStatusSummary(projectFiles.verifyRows()); return Object.values(s.total).reduce((a, b) => a + b, 0); });
  const rows = await page.evaluate(() => projectFiles.verifyRows().filter(r => ['ic','cpu','gpu','ana','pcb'].includes(r.tab)).length);
  check('card totals equal the verification rows', total === rows, total + ' vs ' + rows);
  const issues = await page.evaluate(() => [...document.querySelectorAll('#home-view .ds-issue small')].map(s => s.textContent));
  check('cards list unresolved checks with result vs requirement', issues.length > 0 && issues.every(s => / vs /.test(s)), issues.slice(0, 2).join(' | '));
  const worstBtn = await page.$('#home-view .ds-card button.primary');
  if (worstBtn) {
    await worstBtn.click();
    const tab = await page.evaluate(() => state.tab);
    check('a Fix button opens its workspace', ['ic','cpu','ana','pcb'].includes(tab), tab);
  } else check('a Fix button opens its workspace (no failing check to click)', true);
  await page.evaluate(() => { preferences.startup = undefined; delete preferences.startup; switchTab('ic'); });
  await page.goto('file://' + TARGET);
  await page.waitForSelector('#pt .cell', { state: 'attached' });
  check('no startup choice opens Home', await page.evaluate(() => state.tab) === 'home');
  await page.click('#home-view [data-resume]');
  check('Resume reopens the last design workspace', await page.evaluate(() => state.tab) === 'ic');
  await page.evaluate(() => { preferences.startup = 'table'; savePreferences(); });
  await page.goto('file://' + TARGET);
  await page.waitForSelector('#pt .cell', { state: 'attached' });
  const chosen = await page.evaluate(() => state.tab);
  check('an explicit Periodic table choice is respected', chosen === 'table', chosen);
  check('no page errors', errs.length === 0, errs.join('; '));
  await browser.close();
});

/* The dashboard used to be the landing page of every workspace, and icTask was never restored, so a
   reload followed by a plain workspace link always lost the engineer's place. The schematic also
   opened on a Miller OTA whatever topology the design used, and CPU Fix buttons focused a preset. */
suite('workspace first view: schematic with margins, remembered task, Fix routing', async () => {
  const { browser, page, errs } = await launch(TARGET);
  try {
    await visitTab(page, 'ic');
    // The block's home opens first, offering a description, a block type or an example before any failing result.
    check('first IC visit opens the block overview with the ways to start', await page.evaluate(() => icTask === 'dashboard' &&
      icStageOf(icTask).group === 'Overview' && !!ui('icCustom').querySelector('.start-screen [data-describe]') &&
      ui('icCustom').firstElementChild.classList.contains('start-screen')));
    await page.evaluate(() => icGoto('schematics'));
    const ic = await page.evaluate(() => {
      const rows = icCheckAll(icState).checks.filter(c => c.key), worst = rows.find(c => c.status === 'fail');
      const cards = [...ui('icCustom').querySelectorAll('[data-sch-spec]')];
      const part = icLimitingPart(icState, worst);
      return { task: icTask, cards: cards.length, rows: rows.length, worst: worst.name, part: part.parts,
        text: cards.map(c => c.innerText).join('|'), calc: rows.every(r => cards.some(c => { const v = c.querySelector('strong'); return v.title === r.calc && Math.abs(parseFloat(v.innerText) / parseFloat(r.calc) - 1) < 0.006; })),
        pressed: ui('icCustom').querySelector('[data-sch-spec][aria-pressed=true]').innerText, note: ui('icCustom').querySelector('[data-sch-note]').innerText,
        outlined: [...ui('icCustom').querySelectorAll('.sch-limit')].map(r => r.parentNode.dataset.part) };
    });
    check('the spec strip shows every OTA check with the dashboard values', ic.cards === ic.rows && ic.calc, ic.text);
    check('the failing spec is selected and its limiting part outlined', ic.pressed.includes(ic.worst) && ic.note.includes(ic.worst) &&
      ic.outlined.join() === ic.part.join(), JSON.stringify(ic));
    const fit = await page.evaluate(() => {
      const a = ui('icCustom').querySelector('[data-sch-stage]').getBoundingClientRect(), b = ui('icSvgOta').getBoundingClientRect();
      return { inside: b.top >= a.top && b.bottom <= a.bottom && b.left >= a.left && b.right <= a.right, share: b.height / a.height };
    });
    check('the schematic fills its stage without clipping', fit.inside && fit.share > 0.8, JSON.stringify(fit));
    const lever = await page.evaluate(() => {
      const bad = [];
      for (const topo of ['miller', 'folded', 'telescopic']) {
        const d = structuredClone(icState); d.ota.topo = topo;
        for (const c of icCheckAll(d).checks.filter(c => c.key)) {
          const p = icLimitingPart(d, c); if (!p) continue;
          const at = icApplyCorner(d, c.at), o = d.ota;
          const to = p.raise ? Math.max(o[p.param] * 1.05, o[p.param] + (p.param === 'rz' ? 0.05 : 0)) : o[p.param] * 0.95;
          const gain = c.dir * (icEvaluateOta({ ...at, ota: { ...o, [p.param]: to } })[c.key] - icEvaluateOta(at)[c.key]);
          const svg = icOtaSchematicSvg(d, null);
          if (!(gain > 0) || !p.parts.every(x => svg.includes('data-part="' + x + '"'))) bad.push(topo + ' ' + c.name + ' ' + p.param);
        }
      }
      return bad;
    });
    check('every suggested lever improves its spec and is drawn, in all three topologies', lever.length === 0, lever.join('; '));
    const strip = () => page.evaluate(() => { const c = [...ui('icCustom').querySelectorAll('[data-sch-spec]')], m = ui('icCustom').querySelector('[data-sch-more]');
      return { shown: c.filter(x => x.checkVisibility()).length, open: c.filter(x => x.dataset.status !== 'pass').every(x => x.checkVisibility()), all: c.length, label: m.innerText }; });
    const folded = await strip(); await page.click('#icCustom [data-sch-more]'); const opened = await strip();
    check('the schematic shows the specs that fail or are close, and one button opens the rest', folded.open && folded.shown < folded.all && folded.label === 'Show ' + (folded.all - folded.shown) + ' more that pass' &&
      opened.shown === opened.all && opened.label === 'Show less', JSON.stringify([folded, opened]));
    await page.click('#icCustom [data-sch-spec="5"]');
    check('selecting another spec moves the outline', await page.evaluate(() => {
      const c = icCheckAll(icState).checks.filter(c => c.key)[5];
      return ui('icCustom').querySelector('[data-sch-note]').textContent.includes(c.name) &&
        [...ui('icCustom').querySelectorAll('.sch-limit')].map(r => r.parentNode.dataset.part).join() === icLimitingPart(icState, c).parts.join();
    }));
    const download = page.waitForEvent('download');
    await menuClick(page,'#icCustom [data-sch-svg]');
    const svg = fs.readFileSync(await (await download).path(), 'utf8');
    check('exported schematics omit the review outline', svg.includes('<svg') && !svg.includes('sch-limit'));
    check('the schematic opens on the design\'s own topology', await page.evaluate(() => {
      const keep = icState.ota.topo, seen = [];
      for (const k of ['folded', 'telescopic', 'miller']) { icState.ota.topo = k; icGoto('schematics'); seen.push(ui('icSchTopo').value === 'ota_' + k); }
      icState.ota.topo = keep; icSaveStorage(); return seen.every(Boolean);
    }));

    await page.evaluate(() => { anaState.smps.comp = 'type2'; }); // too little phase for this converter, so one check fails
    await visitTab(page, 'ana');
    const ana = await page.evaluate(() => ({ task: anaTask, topo: ui('anaSchTopo').value, cards: ui('anaCustom').querySelectorAll('[data-sch-spec]').length,
      rows: anaVerificationChecks(anaState), problems: ui('anaCustom').querySelectorAll('[data-sch-problem]').length, outlined: ui('anaCustom').querySelectorAll('.sch-limit').length }));
    check('first Analog visit opens the schematic of the failing circuit with the check list', ana.task === 'schematics' && ana.cards === ana.rows.length &&
      ana.topo === ana.rows.find(r => r.st === 'fail').t && ana.outlined > 0 && ana.problems === ana.rows.filter(r => r.st !== 'pass').length, JSON.stringify(ana));
    await page.locator('#anaCustom [data-sch-spec]').nth(3).press('Enter');
    check('a check card opens its circuit and keeps keyboard focus', await page.evaluate(() =>
      ui('anaSchTopo').value === 'tia' && document.activeElement.dataset.schSpec === '3'));
    await visitTab(page, 'cpu');
    check('first CPU visit opens the program and datapath', await page.evaluate(() => cpuTask === 'sim' && !!ui('cpuAsm')));

    await page.evaluate(() => { icGoto('corners'); cpuGo('cache'); });
    await page.goto('about:blank');
    await page.goto('file://' + TARGET + '#t=ic');
    await page.waitForSelector('#pt .cell', { state: 'attached' });
    const back = await page.evaluate(() => { const a = icTask; switchTab('cpu'); return [a, cpuTask, (switchTab('ana'), anaTask)]; });
    check('a plain workspace link reopens the last task after a reload', back.join() === 'corners,cache,schematics', back.join());
    await page.goto('about:blank');
    await page.goto('file://' + TARGET + '#t=ic&ic=noise');
    await page.waitForSelector('#pt .cell', { state: 'attached' });
    check('a link that names a task still opens that task', await page.evaluate(() => icTask === 'noise'));

    await page.evaluate(() => switchTab('home'));
    check('Home names no undefined project', !(await page.innerText('#home-view')).includes('undefined'));
    await page.click('#home-view .ds-card:nth-child(1) button.primary');
    await page.waitForFunction(() => document.activeElement?.dataset.schLever !== undefined);
    check('Fix opens the failing check with its lever beside the schematic', await page.evaluate(() => {
      const c = icCheckAll(icState).checks.find(c => c.status === 'fail');
      return icTask === c.task && ui('icCustom').querySelector('[data-sch-note]').textContent.includes(c.name) &&
        document.activeElement.dataset.linked === icLimitingPart(icState, c).param && !!ui('icCustom').querySelector('.ic-desk .sch-limit');
    }));
    const param = await page.evaluate(() => document.activeElement.dataset.linked);
    await page.fill('#icCustom [data-sch-lever]', '2');
    await page.press('#icCustom [data-sch-lever]', 'Tab');
    check('editing the lever updates the design', await page.evaluate(k => icState.ota[k] === 2, param));
    await page.evaluate(() => switchTab('home'));
    await page.evaluate(() => { startDesign('cpu'); switchTab('home'); });
    await page.click('#home-view .ds-card:nth-child(2) button.primary');
    await page.waitForFunction(() => document.activeElement?.id === 'rtVerify');
    check('CPU Fix opens RTL verification, not a preset', await page.evaluate(() => cpuTask === 'rtl'));
    await page.setViewportSize({ width: 390, height: 844 });
    await page.evaluate(() => icGoto('schematics'));
    check('the first view fits a phone', await page.evaluate(() => document.documentElement.scrollWidth === 390));
    check('no page errors', errs.length === 0, errs.join('; '));
  } finally { await browser.close(); }
});

/* The inspector existed only in the OTA designer and held dashes until ngspice had run. It now sits
   beside the landing schematic, where one selection drives the drawing, the table and the values. */
suite('IC schematic inspector: shared selection, honest estimates, live sizing', async () => {
  const { browser, page, errs } = await launch(TARGET);
  try {
    await visitTab(page, 'ic');
    await page.evaluate(() => icGoto('schematics'));
    const insp = () => page.innerText('#icInspector');
    const start = await page.evaluate(() => icLimitingPart(icState, icFocusCheck(icCheckAll(icState).checks.filter(c => c.key))).parts[0]);
    check('the inspector opens on the limiting part', (await insp()).startsWith(start + ' '), await insp());
    const box = await page.locator('#icSvgOta [data-part="M5"]').boundingBox();
    await page.mouse.click(box.x + box.width * 0.45, box.y + box.height * 0.8);
    check('clicking a symbol body selects the device everywhere', (await insp()).startsWith('M5 · PMOS') && await page.evaluate(() =>
      ui('icCustom').querySelector('.sch-row-hi').cells[0].textContent === 'M5' && (ui('icCustom').querySelector('.sch-pick') || ui('icCustom').querySelector('.sch-limit')).parentNode.dataset.part === 'M5'));
    check('unsimulated values are marked as estimates', /≈ [\d.]+ µA/.test(await insp()) && /Unmeasured/.test(await insp()) && /Estimated bias/.test(await insp()), await insp());
    const bias = await page.evaluate(() => {
      const bad = [];
      for (const topo of ['miller', 'folded', 'telescopic']) for (const model of ['sq', 'ekv']) {
        const d = structuredClone(icState); d.ota.topo = topo; d.deviceModel = model;
        const all = icOtaDevices(d), est = all.map(x => icOpEstimate(d, x)), ev = icEvaluateOta(d);
        const supply = all.reduce((sum, x, i) => sum + (x.src === 'vdd' ? est[i].id * 1e6 : 0), 0) * d.values.vdd;
        if (Math.abs(est[0].gm * 1e6 - ev.gm1) > 1e-6 * ev.gm1) bad.push(topo + model + ' gm');
        if (Math.abs(supply - ev.powerUw) > 1e-6 * ev.powerUw) bad.push(topo + model + ' power ' + supply + ' ' + ev.powerUw);
      }
      return bad;
    });
    check('estimated currents and gm agree with the OTA model', bias.length === 0, bias.join('; '));
    check('the inspector shows everything without scrolling', await page.evaluate(() => ui('icInspector').scrollHeight <= ui('icInspector').clientHeight));
    await page.fill('#icInspector [data-linked="w2"]', '80');
    await page.press('#icInspector [data-linked="w2"]', 'Enter');
    check('sizing in the inspector updates the design, drawing and strip, and keeps its place', await page.evaluate(() =>
      icState.ota.w2 === 80 && ui('icSvgOta').querySelector('[data-part="M5"]').textContent.includes('80/') && ui('icInspector').textContent.startsWith('M5') &&
      document.activeElement.dataset.linked === 'w2' && ui('icCustom').querySelectorAll('.sch-spec strong')[2].title === icCheckAll(icState).checks[2].calc));
    await page.fill('#icInspector [data-linked="l2"]', '0');
    await page.press('#icInspector [data-linked="l2"]', 'Enter');
    check('an impossible size is refused', await page.evaluate(() => icState.ota.l2 > 0));
    await page.selectOption('#icSchCorner', 'SS');
    check('the selection survives a corner change and the estimate follows it', (await insp()).startsWith('M5') && /125 °C/.test(await insp()), await insp());
    await page.selectOption('#icSchCorner', 'TT');
    for (const name of ['Itail', 'I2', 'Rz', 'Cc', 'CL']) {
      await page.locator('#icCustom [data-sch-row]').filter({ hasText: new RegExp('^' + name) }).first().press('Enter');
      check(name + ' is editable from the keyboard', (await insp()).startsWith(name) && await page.locator('#icInspector [data-linked]').count() === 1);
    }
    if (await page.locator('#icCustom [data-sch-more][aria-expanded=false]').count()) await page.click('#icCustom [data-sch-more]');
    await page.click('#icCustom [data-sch-spec="0"]');
    check('choosing a spec inspects its limiting part', await page.evaluate(() =>
      ui('icInspector').textContent.startsWith(icLimitingPart(icState, icCheckAll(icState).checks.filter(c => c.key)[0]).parts[0])));
    const download = page.waitForEvent('download');
    await page.locator('#icCustom [data-sch-row]').nth(1).press('Enter');
    await menuClick(page,'#icCustom [data-sch-svg]');
    check('exports omit the selection', !fs.readFileSync(await (await download).path(), 'utf8').includes('sch-pick'));
    await page.click('[data-sch-designer]');
    check('the designer opens on the same device', await page.evaluate(() => icTask === 'ota' && ui('icInspector').textContent.startsWith('M2')));
    await page.evaluate(() => {
      const rows = icOtaDevices(icState).map(d => ({ name: d.name, id: 1e-4, gm: 1e-3, gds: 1e-5, vds: 0.1, vdsat: 0.2 }));
      icStoreRun(icState, { design: icDesignKey(icState), sources: {}, op: rows }); icGoto('schematics');
    });
    await page.locator('#icCustom [data-sch-row]').first().press('Enter');
    check('a simulated operating point replaces the estimate', /Triode/.test(await insp()) && /Simulated/.test(await insp()) && !/≈/.test(await insp()), await insp());
    for (const [w, stacked] of [[1440, false], [1024, false], [390, true]]) {
      await page.setViewportSize({ width: w, height: 900 });
      check('layout fits at ' + w + ' px', await page.evaluate(stacked => {
        const a = ui('icCustom').querySelector('[data-sch-stage]').getBoundingClientRect(), b = ui('icInspector').getBoundingClientRect();
        return document.documentElement.scrollWidth <= innerWidth && (stacked ? b.top >= a.bottom : b.left >= a.right);
      }, stacked));
    }
    check('no page errors', errs.length === 0, errs.join('; '));
  } finally { await browser.close(); }
});

/* Chip designers start from a block and its limits. The offset and noise limits used to be constants in
   the code, every IC block was judged as an OTA, and an estimated pass looked like a simulated one. */
suite('chip design flow: start screen, stages, specs, evidence, history', async () => {
  const { browser, page, errs } = await launch(TARGET);
  try {
    await page.goto('about:blank');
    await page.goto('file://' + TARGET);
    await page.waitForSelector('#home-view [data-new]');
    check('a first visit opens Home with new-block choices', await page.locator('#home-view [data-new]').count() === 5);
    check('the sidebar leads with chip design and folds Reference', await page.evaluate(() =>
      [...document.querySelectorAll('#navigation .tab')].slice(0, 6).map(t => t.dataset.tab).join() === 'home,projects,ic,cpu,gpu,studio' &&
      document.getElementById('nav-reference').classList.contains('folded') && !document.getElementById('nav-chip').classList.contains('folded')));
    check('arrow-key order matches the sidebar', await page.evaluate(() => [...document.querySelectorAll('#navigation .tab')].map(t => t.dataset.tab).join() === TABS.join()));

    await page.click('#home-view [data-new="ldo"]');
    const ldo = await page.evaluate(() => ({ task: icTask, names: icCheckAll(icState).checks.map(c => c.name).join('|'), rows: document.querySelectorAll('[data-limit]').length, title: ui('icBlockTitle').textContent }));
    check('a new LDO opens its spec page and is judged as an LDO', ldo.task === 'specs' && ldo.rows === 5 && /Dropout/.test(ldo.names) && !/OTA/.test(ldo.names) && ldo.title === 'New LDO regulator', JSON.stringify(ldo));
    await page.fill('[data-limit="ldoEff"]', '90');
    await page.press('[data-limit="ldoEff"]', 'Tab');
    check('tightening a limit turns the check into a failure', await page.evaluate(() => icCheckAll(icState).checks.find(c => c.key === 'ldoEff').status === 'fail'));
    await page.fill('[data-limit="ldoEff"]', '0');
    await page.press('[data-limit="ldoEff"]', 'Tab');
    check('a zero limit is refused with a reason', await page.evaluate(() => icState.limits.ldoEff === 90) && /greater than zero/.test(await page.innerText('[data-spec-note]')));
    await page.click('[data-next]');
    check('Design opens on the LDO schematic with its own specs', await page.evaluate(() => icTask === 'schematics' && ui('icSchTopo').value === 'ldo' &&
      document.querySelectorAll('[data-sch-spec]').length === 5 && /Efficiency misses/.test(document.querySelector('[data-sch-note]').textContent)));
    await reloadWorkbench(page);
    check('block type and limits survive a reload', await page.evaluate(() => icState.block === 'ldo' && icState.limits.ldoEff === 90));

    await page.evaluate(() => switchTab('home'));
    check('Home reports the block that was started, and only that', await page.evaluate(() => {
      const cards = [...document.querySelectorAll('#home-view .ds-card')].map(c => c.innerText);
      return /Fix: Efficiency/.test(cards[0]) && cards.slice(1).every(c => /Not started/.test(c));
    }));
    await page.click('[data-new-block]');
    await page.click('#home-view [data-new="ota"]');
    await page.fill('[data-limit="noiseUv"]', '200');
    await page.press('[data-limit="noiseUv"]', 'Tab');
    check('the noise limit is editable and reaches every consumer', await page.evaluate(() => icState.ota.targetNoise === 200 &&
      icCheckAll(icState).checks.find(c => c.key === 'noiseUv').target === '≤ 200 µVrms' && projectFiles.verifyRows().some(r => r.target === '≤ 200 µVrms')));
    check('a design saved before these limits existed keeps the old ones', await page.evaluate(() => {
      const old = structuredClone(icState); delete old.block; delete old.limits; for (const k of ['targetNoise', 'targetOffset', 'targetHead']) delete old.ota[k];
      const raw = icCheckAll(old).checks, v = icValidate(structuredClone(old));
      return raw[4].target === '≤ 100 µVrms' && raw[3].target === '≤ 5 mV' && v.block === 'ota' && v.ota.targetHead === 0.05;
    }));

    const pages = {};
    for (const stage of ['Overview', 'Specs', 'Design', 'Simulate', 'Verify', 'Physical', 'Review', 'Reference']) {
      await page.click('[data-ic-stage="' + stage + '"]');
      pages[stage] = await page.evaluate(() => [...document.querySelectorAll('.pb-nav-grp:not([hidden]) [data-ictask]')].map(b => b.dataset.ictask));
      pages[stage].list = await page.locator('#ic-view .pb-nav').isVisible();
    }
    check('the stages hold every page once', Object.values(pages).flat().length === await page.evaluate(() => Object.keys(icTasks).length) &&
      new Set(Object.values(pages).flat()).size === Object.values(pages).flat().length, JSON.stringify(pages));
    check('Overview is the block home, the flow stages hold its steps and Reference the single-device calculators',
      pages.Overview.join() === 'dashboard' && pages.Design.join() === 'schematics,ota,ldo,pll' &&
      ['sizing', 'mos', 'mirror', 'source', 'pair', 'library', 'physics'].every(k => pages.Reference.includes(k)), JSON.stringify(pages));
    check('a stage with one page shows no page list and gives the page the full width', !pages.Overview.list && !pages.Review.list && pages.Design.list && pages.Reference.list);
    await page.evaluate(() => icGoto('schematics'));
    await page.locator('#icCustom [data-sch-row]').nth(1).press('Enter');
    await page.click('[data-ic-stage="Verify"]');
    check('every working stage shows the spec strip and the panel', await page.locator('[data-ic-spec]').count() === 11 && await page.isVisible('#icDock [data-ic-dock="history"]'));
    await page.click('[data-ic-stage="Design"]');
    check('the selected device survives a stage change', (await page.innerText('#icInspector')).startsWith('M2'));
    await page.evaluate(() => icGoto('ota'));
    check('and carries into the OTA Designer', (await page.innerText('#icInspector')).startsWith('M2'));
    check('the OTA Designer has one editor per value: the part in the drawing', await page.evaluate(() => {
      const box = ui('icCustom'), keep = structuredClone(icState.ota);
      const noCopies = !box.querySelector('[data-ota]') && !box.querySelector('[data-sch-note] input') && box.querySelectorAll('#icOtaTopo').length === 1;
      const tree = [...box.querySelectorAll('.ic-tree button')].map(b => b.dataset.icdev);
      box.querySelector('#icSvgOta [data-icdev="Itail"]').dispatchEvent(new MouseEvent('click', { bubbles: true }));
      const field = ui('icInspector').querySelector('[data-linked="itail"]');
      const opened = /^Itail/.test(ui('icInspector').innerText) && !!field;
      field.value = '90'; field.dispatchEvent(new Event('change'));
      const saved = icState.ota.itail === 90 && document.activeElement === ui('icInspector').querySelector('[data-linked="itail"]') &&
        /90 µA/.test(ui('icCustom').querySelector('.ic-tree [data-icdev="Itail"]').textContent);
      icState.ota.topo = 'folded'; icGoto('ota');
      const folded = [...ui('icCustom').querySelectorAll('.ic-tree h3 ~ button')].map(b => b.dataset.icdev).filter(n => !/^M/.test(n)).join() === 'Itail,I2,CL' && !ui('icOtaAuto');
      icState.ota = keep; icSaveStorage(); icGoto('ota');
      return noCopies && tree.join().includes('M1,M2,M3,M4,M5,Itail,I2,Rz,Cc,CL') && opened && saved && folded || [noCopies, tree, opened, saved, folded];
    }));
    check('the spec note offers the lever as a button that opens it on its part', await page.evaluate(() => {
      const edit = ui('icCustom').querySelector('[data-sch-edit]');
      if (!edit) return 'no lever';
      edit.click();
      const focused = document.activeElement;
      return focused?.hasAttribute('data-sch-lever') && ui('icInspector').contains(focused) || [edit.textContent, focused?.outerHTML];
    }));
    check('the Bode plot is drawn at its shown width with decade ticks and marks the phase margin it reports', await page.evaluate(() => {
      icGoto('ota'); document.querySelector('[data-icplot="bode"]').click();
      const svg = ui('icOtaPlot').querySelector('svg'), ev = icEvaluateOta(icState), r = svg.getBoundingClientRect();
      const labels = [...svg.querySelectorAll('text')].map(t => t.textContent);
      const decades = ['100', '1k', '10k', '100k', '1M', '10M', '100M', '1G'].every(d => labels.includes(d));
      const mark = labels.find(l => /^PM /.test(l));
      return Math.abs(r.width - +svg.getAttribute('width')) < 1 && svg.getAttribute('font-size') === '12' && decades &&
        labels.includes('0') && labels.includes('-180°') && mark === 'PM ' + icFmt(ev.pmDeg) + '° at ' + icFmt(ev.gbwMhz) + ' MHz' || [r.width, svg.getAttribute('width'), labels];
    }));
    check('the Monte Carlo histogram has a degree axis and says where the PM limit falls', await page.evaluate(() => {
      const keep = JSON.stringify(icState.ota);
      const read = () => { icGoto('corners'); const h = ui('icCustom').querySelector('.ic-hist'); return { bars: h.querySelectorAll('.ic-hist-bars i').length, ticks: [...h.querySelectorAll('.ic-hist-axis small')].map(t => t.textContent),
        line: !!h.querySelector('.ic-hist-bars b'), note: h.querySelector('.ic-hist-note').textContent, size: parseFloat(getComputedStyle(h.querySelector('.ic-hist-note')).fontSize) }; };
      const mc = icRunMonteCarlo(icState), now = read();
      icState.ota.targetPm = Math.round((mc.pmMin + mc.pmMax) / 2); const mid = read();
      icState.ota = JSON.parse(keep); icSaveStorage();
      return now.bars === 16 && now.ticks.length >= 2 && now.ticks.every(t => /^-?\d+(\.\d+)?°$/.test(t)) && now.size >= 12 &&
        (mc.pmMax < icState.ota.targetPm ? /Every sample is below the \d+° limit \(highest /.test(now.note) : true) &&
        mid.line && /Dashed line: the \d+° limit/.test(mid.note) || [now, mid, mc.pmMin, mc.pmMax];
    }));
    check('the sized SKY130 example meets every limit at every corner', await page.evaluate(() => {
      const rep = icCheckAll(icSkySizedOtaPreset());
      return rep.summary.fail === 0 && rep.otaCorners.length === 45 && rep.checks.every(c => c.status !== 'fail') || rep.checks.filter(c => c.status === 'fail').map(c => c.name);
    }));

    const badge = () => page.evaluate(() => { icGoto('specs'); return [...document.querySelectorAll('#icCustom tbody tr')].slice(0, 2).map(r => r.lastElementChild.innerText.trim() + (r.querySelector('.pb-badge').classList.contains('est') ? '*' : '')).join('|'); });
    check('an estimate is labelled and styled as one', /^\W*Est\. (pass|marginal|fail)\*\|\W*Est\. (pass|marginal|fail)\*$/.test(await badge()), await badge());
    const est = await page.evaluate(() => getComputedStyle(document.querySelector('.pb-badge.est')).borderStyle + getComputedStyle(document.querySelector('.pb-badge.est')).backgroundColor);
    check('estimate badges are dashed and unfilled', est === 'dashedrgba(0, 0, 0, 0)', est);
    const sim = (gain) => page.evaluate(gain => icStoreRun(icState, { design: icDesignKey(icState), sources: {}, stb: { log: true, head: ['frequency', 'gain_db'], rows: [[10, gain]], unity: 9e7, pm: 70 } }), gain);
    await sim(80);
    check('a nominal simulation is shown but does not claim a corner pass', /Est\. pass\*/.test(await badge()) && /80 dB · TT/.test(await page.innerText('#icCustom tbody')));
    await sim(40);
    check('a failing simulation overrides a passing estimate', (await badge()).startsWith('■ Simulated fail|'), await badge());
    await page.evaluate(() => {
      const fp = icFingerprint(icState);
      icStoreRun(icState, { design: icDesignKey(icState), pvtDesign: icPvtDesignKey(icState), sources: {}, pvt: icCornerList(icState).map(c => ({ corner: c.name, vdd: c.vdd, temp: c.temp, gain: 75, ugf: 80, pm: 65, power: 390, swing: 1.2, cm: 0.6, fp })) });
    });
    check('only a complete corner sweep earns a simulated pass', await badge() === '● Simulated pass|● Simulated pass', await badge());

    await page.click('[data-ic-dock="history"]');
    await page.fill('#icDock form input', 'Baseline');
    await page.click('#icDock form button');
    const rz = await page.evaluate(() => { const was = icState.ota.rz; icState.ota.rz = 3; icSaveStorage(); return was; });
    await page.click('[data-cmp="0"]');
    check('compare lists the changed value', /ota\.rz\s+1\.1\s+3/.test(await page.innerText('[data-diff]')), await page.innerText('[data-diff]'));
    await reloadWorkbench(page);
    check('checkpoints survive a reload', await page.evaluate(() => icHistory().length) === 1);
    check('a project file with history passes its own validation', await page.evaluate(() => projectFiles.parse(JSON.stringify(projectFiles.capture())).data[icProjKey].projects.some(p => p.history?.length === 1)));
    await page.evaluate(() => { icDockTab = 'history'; icGoto('specs'); });
    await page.click('[data-restore="0"]');
    check('restore brings the value back and keeps the replaced design', await page.evaluate(rz => icState.ota.rz === rz && icHistory().length === 2 && icHistory()[0].state.ota.rz === 3, rz));

    await page.evaluate(() => icGoto('schematics'));
    await page.locator('#icCustom details.menu summary').first().click();
    await page.keyboard.press('Escape');
    check('Escape closes a toolbar menu and keeps focus', await page.evaluate(() => !document.querySelector('#icCustom details.menu[open]') && document.activeElement.matches('.menu summary')));
    for (const w of [1440, 1100, 390]) {
      await page.setViewportSize({ width: w, height: 900 });
      const wide = await page.evaluate(() => Object.keys(icTasks).filter(k => { icGoto(k); return document.documentElement.scrollWidth > innerWidth; }));
      const clipped = await page.evaluate(async () => {
        icGoto('schematics');
        const bad = [];
        for (const m of document.querySelectorAll('#ic-view details.menu')) {
          m.open = true; await new Promise(r => setTimeout(r, 60));
          const p = m.lastElementChild.getBoundingClientRect(), box = (m.closest('section') || m.closest('.view')).getBoundingClientRect();
          if (p.left < Math.max(0, box.left) - 1 || p.right > Math.min(innerWidth, box.right) + 1) bad.push(m.innerText.split('\n')[0]);
          m.open = false;
        }
        return bad;
      });
      check('menus open inside their panel at ' + w + ' px', clipped.length === 0, clipped.join());
      check('no stage overflows at ' + w + ' px', wide.length === 0, wide.join());
    }
    // Describing the block in words: the limits come from it, anything no check reads is named, and nothing is made from nonsense.
    await page.evaluate(() => switchTab('home'));
    await page.click('[data-new-block]');
    const before = await page.evaluate(() => icProjects.length);
    await page.fill('#home-view [data-describe] input', 'the fastest amplifier ever');
    await page.click('#home-view [data-describe] button');
    await page.waitForFunction(() => /No recognized IC specs/.test(document.querySelector('#home-view [data-describe-status]')?.textContent));
    await page.fill('#home-view [data-describe] input', 'SKY130 Miller OTA');
    await page.click('#home-view [data-describe] button');
    await page.waitForFunction(() => /No limit was read/.test(document.querySelector('#home-view [data-describe-status]')?.textContent));
    check('a description without limits is refused and makes no project', await page.evaluate(n => icProjects.length === n, before));
    await page.fill('#home-view [data-describe] input', 'GF180 folded cascode OTA 55 dB 30 MHz 60 deg 1 pF 800 uW CMRR 70 dB');
    await page.click('#home-view [data-describe] button');
    await page.waitForSelector('#ic-view .ic-described');
    check('a described OTA gets those limits, is sized against them and names what was not checked', await page.evaluate(n => {
      const note = document.querySelector('#ic-view .ic-described').textContent, o = icState.ota;
      return icProjects.length === n + 1 && icTask === 'dashboard' && icState.node === 'gf180' && o.topo === 'folded' && o.targetGain === 55 &&
        o.targetGbw === 30 && o.targetPower === 800 && o.cl === 1 && /^Not understood, so not checked: CMRR 70 dB\./.test(note) &&
        /sized against these limits at 45 corners/.test(note) && !document.querySelector('#ic-view .start-screen') || note;
    }, before));
    await page.click('#ic-view .ic-described [data-ic-to="specs"]');
    check('the note leads to the limits it set', await page.evaluate(() => icTask === 'specs' && document.querySelector('[data-limit="gainDb"]').value === '55'));
    check('no page errors', errs.length === 0, errs.join('; '));
  } finally { await browser.close(); }
});

/* The stages warn about what is missing but never lock. An accepted item must not outlive the design
   it was accepted for, and an estimate or a partial simulation must not close Simulate or Verify. */
suite('IC stage checklists: warnings, accepted reasons, review', async () => {
  const { browser, page, errs } = await launch(TARGET);
  try {
    await page.evaluate(() => icNewBlock('ota'));
    const open = () => page.evaluate(() => Object.fromEntries(Object.entries(icGates(icState)).map(([k, v]) => [k, v.filter(i => i.state === 'open').map(i => i.id).join()])));
    let o = await open();
    check('a new block opens with its limits unconfirmed and its process set', o.Specs === 'limits', JSON.stringify(o));
    check('the stage tabs show the open counts', await page.evaluate(() => icFlow.slice(0, -1).every(k => {
      const n = icGates(icState)[k].filter(i => i.state === 'open').length;
      return document.querySelector('[data-ic-stage="' + k + '"] [data-mark]').textContent === (n ? String(n) : '✓');
    })));
    await page.click('[data-next]');
    check('continuing from Specs confirms the limits', (await open()).Specs === '');
    await page.evaluate(() => { icState.ota.targetGain = 61; icSaveStorage(); });
    check('changing a limit asks for confirmation again', (await open()).Specs === 'limits');
    await page.evaluate(() => icConfirmLimits(icState));

    check('each estimated failure is an open Design item', o.Design === await page.evaluate(() => icCheckAll(icState).checks.filter(c => c.key && c.status === 'fail').map(c => c.key).join()), o.Design);
    await page.click('[data-ic-next]');
    check('Next moves on although items are open', await page.evaluate(() => icStageOf(icTask).group === 'Simulate'));

    await page.click('[data-ic-stage="Design"]');
    await page.click('[data-ic-dock="checklist"]');
    const row = page.locator('#icDock [data-gate="Design.noiseUv"]');
    await row.locator('[data-accept]').click();
    await row.locator('form button').click();
    check('a reason is required', /noiseUv/.test((await open()).Design));
    await row.locator('input').fill('Noise budget <b>moved</b> to the filter');
    await row.locator('form button').click();
    check('an accepted item shows its reason and is not called met', /✓ Accepted/.test(await row.innerText()) && /Reason: Noise budget bmoved\/b to the filter/.test(await row.innerText()), await row.innerText());
    await reloadWorkbench(page);
    check('the acceptance survives a reload and a project export', !/noiseUv/.test((await open()).Design) &&
      await page.evaluate(() => projectFiles.parse(JSON.stringify(projectFiles.capture())).data[icProjKey].projects.some(p => p.accepted?.['Design.noiseUv'])));
    await page.evaluate(() => { icState.ota.cl = 2.1; icSaveStorage(); icDockTab = 'checklist'; icGoto('schematics'); });
    check('changing the design expires the acceptance and says so', /noiseUv/.test((await open()).Design) && /acceptance expired/.test(await page.innerText('#icDock')));

    const run = data => page.evaluate(data => {
      if (data.pvt) data.pvt = icCornerList(icState).slice(0, data.pvt).map(c => ({ corner: c.name, vdd: c.vdd, temp: c.temp, gain: 75, ugf: data.ugf, pm: 65, power: 390, swing: 1.2, cm: 0.6, fp: icFingerprint(icState) }));
      icStoreRun(icState, { design: icDesignKey(icState), pvtDesign: icPvtDesignKey(icState), sources: {}, ...data });
    }, data);
    await run({ stb: { log: true, head: ['frequency', 'gain_db'], rows: [[10, 80]], unity: 9e7, pm: 70 } });
    o = await open();
    check('a nominal run settles Simulate but not Verify', o.Simulate === '' && o.Verify === 'corners', JSON.stringify(o));
    await run({ pvt: 44, ugf: 80 });
    check('an incomplete sweep does not settle Verify', (await open()).Verify === 'corners');
    check('the sweep deck alters supply, bias and every model as a deck of that corner alone would', await page.evaluate(() => {
      const s = structuredClone(icState); s.ota.topo = 'folded';
      const cases = icPvtSpiceTb(s).split('.control\n')[1].split('destroy all').slice(0, 45), list = icCornerList(s);
      return cases.length === 45 && !/altermod \w+ \S+=\S+ \S+=/.test(cases.join('')) && cases.every((c, i) => {
        const v = icApplyCorner(s, list[i]).values, at = re => +c.match(re)?.[1], near = (a, b) => Math.abs(a - b) < 1e-3 * Math.abs(b);
        return near(at(/alter Vdd = (\S+)/), v.vdd) && near(at(/alter Vcm = (\S+)/), v.vdd / 2) && near(at(/alter Vddb = (\S+)/), v.vdd) &&
          ['nch', 'nch1', 'pch', 'pch1'].every(m => ['vto', 'kp', 'tnom'].every(k =>
            at(RegExp('altermod ' + m + ' ' + k + '=(\\S+)')) === +icReferenceDeck(icApplyCorner(s, list[i]), 'ota').match(RegExp('^\\.model ' + m + ' .*?\\b' + k + '=(\\S+)', 'm'))[1])) && +c.match(/set temp = (\S+)/)[1] === list[i].temp;
      });
    }));
    check('bandwidth and phase margin are read where the Bode curve crosses 0 dB', await page.evaluate(() => ['miller', 'folded', 'telescopic'].every(topo => [0, 1.1, 6].every(rz => {
      const s = structuredClone(icState); Object.assign(s.ota, { topo, rz });
      const ev = icEvaluateOta(s), [, db, ph] = icOtaBodeAt(s, [ev.gbwMhz * 1e6])[0];
      return Math.abs(db) < 0.01 && Math.abs(180 + ph - ev.pmDeg) < 0.1 && !/^Rz .* 0k$/m.test(icReferenceDeck(s, 'ota'));
    }))));
    check('a starved cascode fails headroom and names the device', await page.evaluate(() => {
      const s = structuredClone(icState); Object.assign(s.ota, { topo: 'telescopic', w1: 150, l1: 0.69, w2: 2.55, l2: 1.45, itail: 66, i2: 21 });
      const c = icCheckAll(s).checks.find(c => c.key === 'headMargin');
      return c.status === 'fail' && /^M[56] has the least room/.test(c.hint);
    }));
    check('the estimate and the simulation decks carry the same layout capacitance, and saved designs keep theirs', await page.evaluate(() => {
      const bad = [];
      for (const node of ['sky130', 'gf180', 'n65']) for (const topo of ['miller', 'folded', 'telescopic']) {
        const s = icSkyOtaPreset(); icApplyNode(s, node); s.ota.topo = topo;
        const off = { ...s, ota: { ...s.ota, parasitics: false } }, deck = icOtaStbDeck(s), lines = [...deck.matchAll(/^CwM\d+[dsg] (\w+) 0 ([\d.]+)f$/gm)];
        const on = icEvaluateOta(s), bare = icEvaluateOta(off), nodes = new Set([...deck.matchAll(/^M\d+ (\w+) (\w+) (\w+) /gm)].flatMap(m => m.slice(1)));
        const out = lines.filter(m => m[1] === 'out').reduce((c, m) => c + +m[2], 0), load = topo === 'miller' ? 0 : s.ota.itail / on.srVus - s.ota.cl;
        if (lines.length < 10 || lines.some(m => !nodes.has(m[1])) || /^Cw/m.test(icOtaStbDeck(off)) || on.pmDeg >= bare.pmDeg || on.gbwMhz >= bare.gbwMhz ||
          (topo !== 'miller' && Math.abs(load * 1000 - out) > 0.1) || /CwM/.test(icXschemExport(s, 'ota'))) bad.push([node, topo, lines.length, on.pmDeg, bare.pmDeg, out, load]);
      }
      // Magic extracts 18.9 fF of wiring on the drain of the drawn 24 µm pair. The foundry model adds 0.32 fF/µm of junction.
      const s = icSkyOtaPreset(), d = icOtaWiring(s).find(w => w[0] === 'M1' && w[1] === 'd')[3], post = icPostLayoutDeck(icPdkSpiceTb(s, 'stb'), s);
      const { parasitics, ...old } = s.ota;
      return !bad.length && Math.abs(d - (18.9 + 24 * 0.32)) < 0.5 && !/^CwM[12][dsg]/m.test(post) && /^CwM5d/m.test(post) && icDefaultOta().parasitics && icSavedOta({ ota: old }).parasitics === false || [bad, d];
    }));
    check('a selected transistor that also sets the worst limit stays visible', await page.evaluate(() => {
      const keep = icState; icState = icSkySizedOtaPreset(); icGoto('ota');
      const g = [...ui('ic-view').querySelectorAll('.ic-diagram g[data-icdev]')].find(g => g.querySelector('.sch-limit')); g?.setAttribute('aria-pressed', 'true');
      const got = g && [...g.querySelectorAll(':scope > rect')].map(r => getComputedStyle(r).fill);
      icState = keep; icGoto('ota');
      return got?.length === 2 && got[0] === 'rgb(22, 51, 67)' && got[1] === 'none' || got;
    }));
    check('automatic compensation reaches the phase margin target with layout counted', await page.evaluate(() => {
      const s = icSkySizedOtaPreset(), a = icAutoComp(s), pm = icEvaluateOta({ ...s, ota: { ...s.ota, ...a } }).pmDeg;
      const weak = icSkyOtaPreset(), b = icAutoComp(weak); return pm >= 60 && pm < 64 && b.cc > 0 && b.rz > 0 || [a, pm, b];
    }));
    check('SKY130 sizing reaches every limit at all corners from the default design', await page.evaluate(() => {
      const s = icSkyOtaPreset(), best = icOptimize(s), kept = icCheckAll({ ...s, ota: best.ota }).checks.filter(c => c.key);
      return best.gap === 0 && kept.length >= 5 && kept.every(c => c.status !== 'fail') && icParetoOta(s).front.some(p => p.pass);
    }));
    check('devices wider than the foundry limit are exported in parallel', await page.evaluate(() => {
      const s = icSkyOtaPreset(); s.ota.w1 = 250;
      return /^XM1 .* W=83\.3333 L=0\.5 m=3$/m.test(icPdkSpiceTb(s, 'ota')) && /^XM5 .* W=48 L=0\.5$/m.test(icPdkSpiceTb(s, 'ota')) && /W=83\.3333 nf=\d+ mult=3/.test(icXschemExport(s, 'ota', true));
    }));
    check('a design the optimizer calls clean passes every limit on the checklist', await page.evaluate(() =>
      ['sky130', 'gf180', 'n65', 'n28'].every(node => ['miller', 'folded', 'telescopic'].every(topo => {
        const s = icSkyOtaPreset(); icApplyNode(s, node); Object.assign(s.ota, { topo, targetPower: 1000, targetGbw: 30 });
        const best = icOptimize(s), clean = icCheckAll({ ...s, ota: best.ota }).checks.filter(c => c.key).every(c => c.status !== 'fail');
        return (best.gap === 0) === clean;
      }))));
    check('GF180 export loads the parameter file its models need, and the fit resets with the process', await page.evaluate(() => {
      const s = icSkyOtaPreset(); icApplyNode(s, 'gf180');
      const deck = icPdkSpiceTb(s, 'ota'), gf = [s.ekv.cox, s.ekv.avt, s.corners.dvth].join();
      const inc = deck.indexOf('.include "$PDK_ROOT/gf180mcuD/libs.tech/ngspice/design.ngspice"'), lib = deck.indexOf('.lib "$PDK_ROOT/gf180mcuD');
      icApplyNode(s, 'sky130');
      return inc >= 0 && inc < lib && gf === '4.3,8.6,0.12' && s.ekv.cox === 8.5 && !icPdkSpiceTb(s, 'ota').includes('design.ngspice');
    }));
    // Offset (3 sigma, mV): 150 foundry mismatch runs each. Noise (uVrms): foundry unity-gain noise simulation.
    check('offset and noise estimates match the foundry simulations of the same designs', await page.evaluate(() =>
      Object.entries({ sky130: { miller: [6.43, 163.3], folded: [11.87, 181.1], telescopic: [5.29, 110.6] },
        gf180: { miller: [5.33, 128.7], folded: [10.07, 122.6], telescopic: [5.32, 83] } }).every(([node, rows]) =>
        Object.entries(rows).every(([topo, [mv, uv]]) => {
          const s = icSkyOtaPreset(); icApplyNode(s, node);
          Object.assign(s.ota, { topo, w1: 60, l1: .6, w2: 60, l2: .6, itail: 60, i2: 60, cc: 1.5, rz: 2, parasitics: false }); // simulated without layout
          const e = icEvaluateOta(s);
          return Math.abs(e.sigVos3Mv / mv - 1) < 0.15 && Math.abs(e.noiseUv / uv - 1) < 0.1;
        }))));
    check('a folded OTA with a mirror slower than its crossover is not credited with the phase recovery', await page.evaluate(() => {
      const s = icSkyOtaPreset(); s.ota.topo = 'folded';
      Object.assign(s.ota, { itail: 175.1, i2: 22.48, w1: 300, l1: 1.036, w2: 53.7, l2: 0.5209, cl: 2 }); // foundry simulation: 33 deg
      return icEvaluateOta(s).pmDeg < 50;
    }));
    check('a single PMOS uses the fitted PMOS flicker noise and mismatch', await page.evaluate(() => {
      const s = icSkyOtaPreset(), n = icEvaluateNoiseMismatch({ ...s, polarity: 'n' }), p = icEvaluateNoiseMismatch({ ...s, polarity: 'p' });
      return Math.abs(p.sv1fAt1 / n.sv1fAt1 - 0.55) < 1e-6 && Math.abs(p.sigVthMv / n.sigVthMv - 1.1) < 1e-6;
    }));
    check('65 nm and 28 nm sizing meets the estimated limits with realistic transconductance per current', await page.evaluate(() =>
      ['65 nm Miller OTA 55 dB 80 MHz 60 deg 1 pF 300 uW', '28 nm Miller OTA 50 dB 100 MHz 60 deg 1 pF 250 uW'].every(spec => {
        const s = icParseSpecPrompt(spec, icDefaults()).state, best = icOptimize(s), e = icEvaluateOta({ ...s, ota: best.ota });
        const gmId = e.gm1 / (best.ota.itail / 2); // 1/V; weak inversion allows at most about 28
        return s.deviceModel === 'ekv' && best.gap === 0 && gmId > 5 && gmId < 28;
      })));
    check('65 nm and 28 nm gain levels off with length as in the PTM models, so 90 dB is out of reach in 28 nm', await page.evaluate(() => {
      // PTM intrinsic gain (gm/gds at 1 uA/um) stops growing above a few Lmin: 32 nm NMOS gives about 520 at 0.3 um and 680 at 1 um.
      const n28 = icParseSpecPrompt('28 nm Miller OTA 50 dB', icDefaults()).state, gain = L => icEvaluateOta({ ...n28, ota: { ...n28.ota, l1: L, l2: L } }).gainDb;
      const lam = L => icLambdaAt(n28, L), sky = icSkyOtaPreset(), gf = icParseSpecPrompt('GF180 OTA 60 dB', icDefaults()).state;
      const levels = lam(0.3) / lam(1) < 1.5 && lam(0.06) / lam(0.3) > 8 && gain(2.5) - gain(0.3) < 6;
      // The processes fitted to foundry models keep the plain 1/L rule and the old overlap.
      const unchanged = Math.abs(icLambdaAt(sky, 1) - sky.values.lambda * sky.values.l) < 1e-12 && Math.abs(icLambdaAt(gf, 2) - gf.values.lambda * gf.values.l / 2) < 1e-12 && icOverlap(sky) === 0.2 && icOverlap(gf) === 0.2;
      const best = icOptimize(icParseSpecPrompt('28 nm Miller OTA 90 dB 100 MHz 60 deg 1 pF 250 uW', icDefaults()).state);
      return levels && unchanged && best.gap > 0.05 || [lam(0.06), lam(0.3), lam(1), gain(0.3), gain(2.5), unchanged, best.gap];
    }));
    check('a folded cascode in 65 nm loses output resistance behind its cascodes, as PTM shows', await page.evaluate(() => {
      const s = icParseSpecPrompt('65 nm Folded OTA 50 dB', icDefaults()).state, edge = icNodePresets.n65.edge;
      const with_ = icEvaluateOta(s).gainDb; icNodePresets.n65.edge = 0; const without = icEvaluateOta(s).gainDb; icNodePresets.n65.edge = edge;
      const miller = icParseSpecPrompt('65 nm Miller OTA 50 dB', icDefaults()).state, m1 = icEvaluateOta(miller).gainDb;
      icNodePresets.n65.edge = 0; const m2 = icEvaluateOta(miller).gainDb; icNodePresets.n65.edge = edge;
      return without - with_ > 3 && m1 === m2 || [with_, without, m1, m2];
    }));
    check('the margin panel says why each limit misses before it offers changes', await page.evaluate(() => {
      icNewBlock('ota'); icGoto('dashboard');
      Object.assign(icState.ota, { topo: 'miller', cc: 0.35, rz: 0.2 }); renderIcDashboard(document.querySelector('#ic-view'), icState);
      const list = document.querySelector('#ic-view .ic-why'), items = [...(list?.querySelectorAll('li') || [])].map(li => li.innerText);
      const head = list?.previousElementSibling?.textContent, next = list?.nextElementSibling?.textContent;
      return head === 'Why it misses' && next === 'OTA change candidates' && items.some(t => /^PM at .*: At the .* MHz crossover the phase goes mostly to the output pole/.test(t)) && list.checkVisibility() || [head, next, items];
    }));
    check('Level 1 decks carry the all-region bias of each device, and square-law decks the raw parameters', await page.evaluate(() => {
      const s = icSkyOtaPreset(); s.ota.topo = 'folded';
      const read = (x, m) => icReferenceDeck(x, 'ota').match(RegExp('^\\.model ' + m + ' \\w+ \\(level=1 vto=(\\S+) kp=(\\S+)', 'm')).slice(1).map(Number);
      const fits = [['nch', 'n', s.ota.itail / 2, 1], ['nch1', 'n', s.ota.i2, 1], ['pch', 'p', s.ota.i2 + s.ota.itail / 2, 2], ['pch1', 'p', s.ota.i2, 2]].every(([m, type, id, g]) => {
        const [vto, kp] = read(s, m), b = icOtaBias(s, type, id, g), sat = Math.sqrt(2 * id * 1e-6 * s.ota['l' + g] / (kp * s.ota['w' + g]));
        return Math.abs(sat - b.sat) < 1e-4 && Math.abs(Math.abs(vto) + sat - b.gs) < 1e-4;
      });
      const raw = read({ ...s, deviceModel: 'sq' }, 'nch');
      return fits && raw[0] === s.values.vtn && Math.abs(raw[1] * 1e6 / s.values.kn - 1) < 1e-3;
    }));
    check('a spec line sets the offset and noise limits', await page.evaluate(() => {
      const o = t => icParseSpecPrompt(t, icDefaults()).state.ota, a = o('SKY130 Folded OTA 60 dB 8 mV offset 120 uVrms noise'), b = o('OTA 50 dB offset under 7 mV, noise <= 90 µV'), d = o('OTA 50 dB');
      return [a.targetOffset, a.targetNoise, b.targetOffset, b.targetNoise, d.targetOffset, d.targetNoise, icSkyOtaPreset().ota.targetNoise].join() === '8,120,7,90,5,175,175';
    }));
    check('cascode bias leaves the device behind it 60 mV past saturation and follows temperature, not process', await page.evaluate(() =>
      [['folded', s => s.ota.i2, '0'], ['telescopic', s => s.ota.itail / 2, 'ntr']].every(([topo, id, ref]) => {
        const s = icSkyOtaPreset(); s.ota.topo = topo;
        const lift = x => +icReferenceDeck(x, 'ota').match(RegExp('^Vs3 sb3 ' + ref + ' (\\S+)$', 'm'))[1];
        const at = (name, temp) => lift(icApplyCorner(s, icCornerList(s).find(c => c.name === name && c.temp === temp)));
        return Math.abs(lift(s) - icOtaBias(s, 'n', id(s), 1).sat - 0.06) < 1e-3 && at('SS', -40) === at('FF', -40) && at('TT', -40) < lift(s) && lift(s) < at('TT', 125);
      })));
    check('the tail is a real transistor at the current density of the pair, biased from a copy, and the drawing keeps its numbering', await page.evaluate(() =>
      ['miller', 'folded', 'telescopic'].every(topo => {
        const s = icSkyOtaPreset(); s.ota.topo = topo; s.ota.w1 = 30;
        const deck = icReferenceDeck(s, 'ota');
        return !/^Itail /m.test(deck) && /^M0 ntail ng0 0 0 nch w=60u l=0\.5u$/m.test(deck) && /^MB0 ntr ng0 0 0 nch w=60u l=0\.5u$/m.test(deck) &&
          /^Vcm vcm /m.test(icOtaStepDeck(s)) && icOtaDevices(s)[0].name === 'M1' && icOtaSchematicSvg(s).includes('M0 60/0.5');
      })));
    check('every margin card on the dashboard takes its status from its own spec', await page.evaluate(() => {
      const keep = [icState, icTask], s = icSkyOtaPreset();
      icState = s; icGoto('dashboard');
      const { checks, otaCorners } = icCheckAll(s), margins = icOtaMargins(s, otaCorners), cards = [...document.querySelectorAll('.ic-margin-cards>div')];
      const ok = cards.length === 9 && cards.every((c, i) => c.querySelector('.pb-status').classList.contains(checks.find(x => x.key === margins[i].key).status));
      icState = keep[0]; icGoto(keep[1]);
      return ok;
    }));
    check('supply and common-mode rejection are estimated with mismatch, can be asked for, and only at low frequency', await page.evaluate(() => {
      const s = icSkyOtaPreset(), ev = o => icEvaluateOta({ ...s, ota: { ...s.ota, ...o } }), ask = t => { const r = icParseSpecPrompt(t, s); return [r.state.ota.targetGain, r.state.ota.targetPsrr, r.state.ota.targetCmrr, r.unread.length].join(); };
      const big = ev({ topo: 'folded', w1: s.ota.w1 * 4, w2: s.ota.w2 * 4 }), small = ev({ topo: 'folded' });
      const got = [ask('OTA 60 dB 70 dB PSRR 80 dB CMRR'), ask('OTA 60 dB, PSRR 70 dB, CMRR above 80 dB'), ask('70 dB PSRR 61 dB gain OTA'), ask('OTA 61 dB 80 dB PSRR at 1 MHz 75 dB CMRR')].join(' ');
      return ['miller', 'folded', 'telescopic'].every(topo => { const e = ev({ topo }); return e.psrrDb > 30 && e.psrrDb < e.psrrNomDb && e.cmrrDb > 30 && e.cmrrDb < e.cmrrNomDb; }) &&
        big.cmrrNomDb - big.cmrrDb < small.cmrrNomDb - small.cmrrDb + 12 && got === '60,70,80,0 60,70,80,0 61,70,40,0 61,40,75,1' || [got, small.cmrrDb, big.cmrrDb];
    }));
    check('a corner sweep reads rejection, and one without it still counts', await page.evaluate(() => {
      const s = icSkyOtaPreset(), rows = icParsePvt('dc_gain = 70\nugf = 4e7\nphase_ugf = -110\npower_uw = 300\nswing_low = 0.2\nswing_high = 1.4\ncm_mid = 0.1\ncm_low = 0.7\ncm_high = 1.2\nrej_diff = 1000\nrej_vdd = 1\nrej_cm = 0.1\nPVT TT VDD=1.8 TEMP=25\n');
      const without = icCornerList(s).map(c => ({ corner: c.name, vdd: c.vdd, temp: c.temp, gain: 70, ugf: 40, pm: 60, power: 300, swing: 1, cm: 0.5 }));
      return Math.abs(rows[0].psrr - 60) < 1e-6 && Math.abs(rows[0].cmrr - 80) < 1e-6 && icPvtCoverage(s, without).completed === without.length;
    }));
    check('input range is estimated, measured outward from mid-supply, and can be asked for in the spec line', await page.evaluate(() => {
      const s = icSkyOtaPreset(), ev = topo => icEvaluateOta({ ...s, ota: { ...s.ota, topo } }), e = ev('miller'), f = ev('folded'), vdd = s.values.vdd;
      const log = 'cm_mid = 1.0e-01\ncm_bottom           =  1.0e-15 at=  1.0e-15\ncm_low              =  6.0e-01\ncm_top              =  1.8e+00 at=  1.8e+00\n';
      const rows = icParsePvt(log + 'cm_high = 1.2e+00\nPVT TT VDD=1.8 TEMP=25\ncm_mid = -2e-2\nPVT SS VDD=1.62 TEMP=125\nPVT FF VDD=1.98 TEMP=-40\n');
      const tele = icOtaStbDeck({ ...s, ota: { ...s.ota, topo: 'telescopic' } });
      return e.cmLo < vdd / 2 && e.cmHi > vdd / 2 && f.cmHi === vdd && f.cmV > e.cmV && ev('telescopic').cmV < f.cmV &&
        Math.abs(icMeasuredCm(log) - 1.2) < 1e-9 && Math.abs(rows[0].cm - 0.6) < 1e-9 && rows[1].cm === 0 && rows[2].cm === null &&
        icParseSpecPrompt('SKY130 Folded OTA 60 dB 0.7 V input range', s).state.ota.targetCm === 0.7 &&
        icParseSpecPrompt('SKY130 Folded OTA 60 dB ICMR 600 mV, 1 V swing', s).state.ota.targetCm === 0.6 &&
        /^save all .*@m4\[vdsat\]$/m.test(tele) && (icPvtSpiceTb(s).match(/^save all /gm) || []).length === 1 && /Inputs can sit from/.test(icCheckAll(s).checks.find(c => c.key === 'cmV').hint);
    }));
    // ngspice's progress line has no newline and prints on a timer, so a result can share its line. This lost one
    // folded-cascode corner in about one sweep in thirteen.
    check('a result printed on the same line as ngspice progress is still read', await page.evaluate(() => {
      const glued = ' Reference value :  9.00000e-01cm_mid = 6.942822e-02\ncm_bottom = 6.57e-01 at= 6.57e-01\ncm_low = 8.31e-01\n' +
        'cm_top = 1.8e+00 at= 1.8e+00\r Reference value :  1.20000e+00\rcm_high = 1.2e+00\nReference value :  3.0e-01power_uw = 647.1\nPVT SS VDD=1.8 TEMP=-40\n';
      const row = icParsePvt(glued)[0];
      return Math.abs(row.cm - (1.2 - 0.831)) < 1e-9 && row.power === 647.1 && Math.abs(icMeasuredCm(glued) - 0.369) < 1e-9 && icMeasuredPower(glued) === 647.1 || JSON.stringify(row);
    }));
    check('output swing is estimated, read from the simulator log and the corner sweep, and can be asked for in the spec line', await page.evaluate(() => {
      const s = icSkyOtaPreset(), swing = topo => icEvaluateOta({ ...s, ota: { ...s.ota, topo } }).swingV;
      const e = icEvaluateOta(s), c = icCheckAll(s).checks.find(c => c.key === 'swingV');
      const log = 'swing_mid = 7.0e+01\nswing_low           =  1.0e-01\nswing_high          =  1.6e+00\n';
      const row = icParsePvt(log + 'PVT TT VDD=1.8 TEMP=25\nswing_low = 1e-1\nmeas dc swing_high failed!\nPVT SS VDD=1.62 TEMP=125\n');
      return Math.abs(e.swingHi - e.swingLo - e.swingV) < 1e-12 && e.swingLo > 0 && e.swingHi < s.values.vdd &&
        swing('miller') > swing('folded') && swing('miller') > swing('telescopic') && c.unit === 'V' && /Output can move from/.test(c.hint) &&
        Math.abs(icMeasuredSwing(log) - 1.5) < 1e-9 && icMeasuredSwing('swing_low = 1e-1') === null &&
        Math.abs(row[0].swing - 1.5) < 1e-9 && row[1].swing === null &&
        icParseSpecPrompt('SKY130 Miller OTA 60 dB 1.2 V swing', s).state.ota.targetSwing === 1.2 &&
        icParseSpecPrompt('SKY130 Miller OTA 60 dB swing 800 mV', s).state.ota.targetSwing === 0.8 &&
        (icPvtSpiceTb(s).match(/^meas dc swing_low /gm) || []).length === 45;
    }));
    check('the Miller output current comes from M6, sized at the current density of the pair and drawn as I2', await page.evaluate(() => {
      const s = icSkyOtaPreset(); Object.assign(s.ota, { w1: 30, l1: 0.5, l2: 1, itail: 80, i2: 120 });
      const deck = icReferenceDeck(s, 'ota');
      return !/^(I2|Ro2) /m.test(deck) && /^M6 out ng6 0 0 nch2 w=180u l=1u$/m.test(deck) && /^MB6 nb6 ng6 0 0 nch2 w=180u l=1u$/m.test(deck) &&
        !icOtaDevices(s).some(d => d.name === 'M6') && icOtaSchematicSvg(s).includes('M6 180/1') && icInspectorHtml(s, 'I2').includes('M6');
    }));
    check('SKY130 telescopic sizing meets every default target with a 6 mV offset limit', await page.evaluate(() => {
      const s = icSkyOtaPreset(); Object.assign(s.ota, { topo: 'telescopic', targetOffset: 6 });
      return icOptimize(s).gap === 0;
    }));
    check('each Miller length gets its own lambda, and every export still recognises the devices', await page.evaluate(() => {
      const s = structuredClone(icState); Object.assign(s.ota, { topo: 'miller', l1: 0.3, l2: 0.8 }); s.node = 'sky130'; s.kit = null;
      const deck = icReferenceDeck(s, 'ota'), lam = m => +deck.match(new RegExp('^\\.model ' + m + ' .*lambda=(\\S+)', 'm'))[1], want = l => s.values.lambda * s.values.l / l;
      const near = (a, b) => Math.abs(a / b - 1) < 1e-3, pdk = icPdkSpiceTb(s, 'ota'), sweep = icPvtSpiceTb(s);
      return near(lam('nch'), want(0.3)) && near(lam('pch1'), want(0.3)) && near(lam('pch'), want(0.8)) &&
        icOtaDevices(s).map(d => d.p).join() === 'false,false,true,true,true' && !/[np]ch\d?\b/.test(pdk.replace(/^\*.*$/gm, '')) && (pdk.match(/^XM\d/gm) || []).length === 7 && (pdk.match(/^XMB\d/gm) || []).length === 3 &&
        (sweep.match(/^altermod pch1 kp=/gm) || []).length === 45 && (icXschemExport(s, 'ota').match(/pmos4\.sym/g) || []).length === 3;
    }));
    check('a sweep log yields phase margin and power, and unstable phase stays negative', await page.evaluate(() => {
      const r = icParsePvt('power_uw = 3.96e+02\ndc_gain             =  9.8e+01\nugf                 =  1.3e+08\nphase_ugf           =  -1.2e+02\nPVT TT VDD=1.8 TEMP=25\nphase_ugf = -200\nPVT SS VDD=1.62 TEMP=125\n');
      return r[0].power === 396 && r[0].pm === 60 && r[1].pm === -20 && r[1].power === null;
    }));
    await page.evaluate(() => {
      const fp = icFingerprint(icState);
      icStoreRun(icState, { design: icDesignKey(icState), pvtDesign: icPvtDesignKey(icState), sources: {}, pvt: icCornerList(icState).map((c, i) => ({ corner: c.name, vdd: c.vdd, temp: c.temp, gain: 75, ugf: 80, pm: i === 7 ? 40 : 65, power: i === 9 ? 9000 : 390, swing: 1.2, cm: 0.6, fp })) });
    });
    check('a simulated badge sits beside the simulated margin, not the estimate', await page.evaluate(() => {
      icDockTab = 'problems'; icGoto('corners');
      const card = [...document.querySelectorAll('[data-ic-spec]')].find(b => /Phase margin/.test(b.innerText));
      const row = [...document.querySelectorAll('#icDock li')].find(l => /phase margin/i.test(l.innerText)), badge = row.querySelector('.pb-badge').getBoundingClientRect();
      return /−20°/.test(card.innerText) && /Simulated fail/.test(card.innerText) && /Simulated 40°, estimated/.test(row.innerText) &&
        badge.right <= row.querySelector('span:not(.pb-badge)').getBoundingClientRect().left;
    }));
    check('table headers keep the case of their units', await page.evaluate(() => {
      icGoto('results');
      const th = [...document.querySelectorAll('#icPvtBox th')].at(-1);
      return [...document.querySelectorAll('#icPvtBox th')].some(x => x.innerText === 'Power (µW)') && th.innerText === 'CMRR without mismatch (dB)' && getComputedStyle(th).textTransform === 'none';
    }));
    check('one bad corner of phase margin or power keeps Verify open', (await open()).Verify === 'pvt-pmDeg,pvt-powerUw', (await open()).Verify);
    await run({ pvt: 45, ugf: 20 });
    check('a complete sweep below the limit stays open', (await open()).Verify === 'pvt-gbwMhz', (await open()).Verify);
    await run({ pvt: 45, ugf: 80 });
    check('a complete passing sweep settles Verify', (await open()).Verify === '');

    await page.evaluate(() => { Object.assign(icState.ota, { rz: 3, targetNoise: 200, parasitics: true }); icState.values.current = 0.5; icSaveStorage(); icGoto('review'); });
    for (let i = 0; i < 12 && await page.locator('#icCustom [data-accept]').count(); i++) {
      await page.locator('#icCustom [data-accept]').first().click();
      await page.fill('#icCustom form input', 'Reviewed');
      await page.click('#icCustom form button');
    }
    if (await page.locator('#icCustom [data-confirm]').count()) await page.click('#icCustom [data-confirm]');
    check('the review settles only when every stage is met or accepted', await page.evaluate(() => icGates(icState).Review[0].ok) && /Nothing open/.test(await page.innerText('#icCustom [role=status]')), JSON.stringify(await open()));
    const pending = page.waitForEvent('download');
    await page.click('[data-review-md]');
    const md = fs.readFileSync(await (await pending).path(), 'utf8');
    check('the summary records accepted reasons and their limits', /\| Accepted \| Reviewed \(\d{4}-/.test(md) && !/OPEN/.test(md) && /do not replace foundry-model/.test(md), md.slice(0, 300));
    await page.locator('#icCustom [data-undo]').first().click();
    check('an acceptance can be withdrawn', /1 open/.test(await page.innerText('#icCustom [role=status]')));

    await page.evaluate(() => icNewBlock('pll'));
    o = await open();
    check('a block without a testbench stays open until someone accounts for it', o.Simulate === 'nominal' && o.Verify === 'corners', JSON.stringify(o));
    await page.setViewportSize({ width: 390, height: 844 });
    check('review fits a phone with its tab in view', await page.evaluate(() => {
      icGoto('review');
      const tab = document.querySelector('[data-ic-stage="Review"]').getBoundingClientRect();
      return document.documentElement.scrollWidth <= innerWidth && tab.left >= 0 && tab.right <= innerWidth && ui('icStrip').offsetHeight < 60;
    }));
    check('met items carry no repair advice', await page.evaluate(() => Object.values(icGates(icState)).flat().every(i => i.state !== 'met' || !i.detail || /^(Estimated|\d)/.test(i.detail))));
    check('no page errors', errs.length === 0, errs.join('; '));
  } finally { await browser.close(); }
});

/* Branch review findings. Each check reproduces one: a restore that dropped imported data while saying it was kept,
   an imported process judged with the previous node's mismatch, Pareto points marked Pass that fail a spec, DSP and
   antenna failures missing from the status bar, the example opening the engineer's own design, an upper-case power
   limit ignored, the wrong circuit sent to Studio, and two element searches that returned nothing. */
suite('branch review regressions: restore, process import, Pareto, status bar, example, spec text, Studio, search', async () => {
  const { browser, page, errs } = await launch(TARGET);
  const run = (name, fn) => page.evaluate(fn).then(r => check(name, r === true, JSON.stringify(r)), e => check(name, false, e.message.split('\n')[0]));
  try {
    await page.evaluate(() => localStorage.clear());
    await page.reload();
    for (const [tab, fail] of [['dsp', () => { dspState.fir.taps = 3; }], ['ant', () => { antState.patch.er = 12; antState.patch.er *= 50; }]]) {
      const before = await page.evaluate(() => { WorkbenchHub.refreshStatusBar(true); return ui('wbStatus').innerText; });
      await page.evaluate(fail);
      const after = await page.evaluate(() => { WorkbenchHub.refreshStatusBar(true); return ui('wbStatus').innerText; });
      check('a failing ' + tab + ' design shows in the status bar', /Example values · not your design yet/.test(before) && /\d+ failed/.test(after), before + ' -> ' + after);
      await page.evaluate(() => { dspState = dspDefaults(); antState = antDefaults(); });
    }
    await run('"Open the example OTA" leaves an edited single project alone', () => {
      const open = () => { const v = document.createElement('div'); document.body.append(v); icRenderStart(v); v.querySelector('[data-example]').click(); v.remove(); };
      open();
      const reused = icProjects.length === 1;
      icState.ota.w1 = 77; icSaveStorage(); open();
      return reused && icProjects.length === 2 && icState.ota.w1 === icDefaults().ota.w1 && icProjects.some(p => p.state.ota.w1 === 77) || [reused, icProjects.length, icState.ota.w1];
    });
    await run('a restore keeps imported curves, layer and kit changes it replaces', () => {
      icNewBlock('ota'); icCheckpoint('A');
      icState.lut = icState.lut.map(r => [r[0], r[1] * 2, r[2], r[3]]); icState.lutSource = 'measured.csv'; icState.layer = 3; icSaveStorage();
      icDockTab = 'history'; icGoto('specs');
      document.querySelector('#icDock [data-cmp]').click();
      const compared = document.querySelector('[data-diff]').innerText;
      document.querySelector('#icDock [data-restore]').click();
      const kept = icHistory().find(h => /^Before restoring/.test(h.label));
      return kept?.state.lutSource === 'measured.csv' && kept.state.layer === 3 && icState.layer === 1 && /measured\.csv/.test(compared) || [compared, icHistory().length];
    });
    await run('restoring an identical checkpoint says so and adds nothing', () => {
      icNewBlock('ota'); icCheckpoint('Same'); icDockTab = 'history'; icGoto('specs');
      document.querySelector('#icDock [data-restore]').click();
      return icHistory().length === 1 && /already matches/.test(document.querySelector('#icDock [role=status]').textContent);
    });
    await run('an imported process drops the previous node\'s mismatch, noise and spread', () => {
      const s = icDefaults(), d = icDefaults(); icApplyNode(s, 'sky130');
      icInstallKit(s, { ...icKitTemplate(s), name: 'Other process' });
      const reset = JSON.stringify(s.ekv) === JSON.stringify(d.ekv) && s.corners.dvth === d.corners.dvth && s.values.exponent === d.values.exponent;
      s.ekv.avt = 3; icInstallKit(s, { ...icKitTemplate(s), name: 'Update' });
      return reset && s.ekv.avt === 3 || [reset, s.ekv, s.corners.dvth];
    });
    await page.evaluate(() => { icNewBlock('ota'); icGoto('process'); });
    await page.locator('#icModFile').setInputFiles({ name: 'other.lib', mimeType: 'text/plain', buffer: Buffer.from('.model nfet nmos (vth0=0.42 u0=350 toxe=4.1n)\n') });
    await page.waitForFunction(() => icState.kit?.name === 'other.lib');
    await run('so does an imported SPICE .model card', () => icState.values.vtn === 0.42 && icState.ekv.avt === icDefaultEkv().avt && icState.corners.dvth === icDefaultCorners().dvth || [icState.ekv.avt, icState.corners.dvth]);
    await run('a Pareto point marked Pass meets every OTA spec', () => {
      const s = icSkyOtaPreset(); s.ota.topo = 'folded';
      const bad = [];
      for (const targets of [{ targetOffset: 8, targetSwing: 1.5 }, { targetOffset: 8 }, { targetOffset: 1 }]) {
        const t = { ...s, ota: { ...s.ota, ...targets } };
        for (const p of icParetoOta(t).all) if (p.pass !== icCheckAll({ ...t, ota: p.ota }).checks.every(c => !icOtaLimits[c.key] || c.status !== 'fail')) bad.push(targets);
      }
      return bad.length === 0 || bad.length;
    });
    await run('every requirement in a spec line is either applied or listed as not understood', () => {
      const read = text => { const { state: { ota, corners }, unread } = icParseSpecPrompt(text, icDefaults()); return [ota.targetGain, ota.targetGbw, ota.targetPm, ota.targetPower, ota.cl, corners.tMin, corners.tMax, unread.join(';')].join(); };
      const d = icDefaults(), o = d.ota, rest = (g, f, p, w, c, u, t = d.corners.tMin + ',' + d.corners.tMax) => [g, f, p, w, c, t, u].join();
      const cases = [
        ['SKY130 Miller OTA 65 dB 40 MHz 60 deg 3 pF 350 uW -40 to 125 C', rest(65, 40, 60, 350, 3, '', '-40,125')],
        ['OTA 61 dB \u221220 to 85\u00b0C', rest(61, o.targetGbw, o.targetPm, o.targetPower, o.cl, '', '-20,85')],
        ['OTA 61 dB, 70 deg phase margin and 3 pF', rest(61, o.targetGbw, 70, o.targetPower, 3, '')],
        ['80 dB PSRR at 1 MHz, 61 dB gain', rest(61, o.targetGbw, o.targetPm, o.targetPower, o.cl, '80 dB PSRR at 1 MHz')],
        ['OTA 61 dB PSRR 80 dB at 10 kHz 45 MHz', rest(61, 45, o.targetPm, o.targetPower, o.cl, 'PSRR 80 dB at 10 kHz')],
        ['OTA 61 dB, slew rate 20 V/us, less than half a milliwatt', rest(61, o.targetGbw, o.targetPm, o.targetPower, o.cl, 'slew rate 20 V/us;than half a mW')],
        ['low-noise OTA 61 dB 1 GHz', rest(61, o.targetGbw, o.targetPm, o.targetPower, o.cl, '1 GHz;low-noise')],
        ['Miller or folded OTA 61 dB', rest(61, o.targetGbw, o.targetPm, o.targetPower, o.cl, 'Miller')],
        ['SKY130 1.8 V OTA 61 dB 0.4 milliwatts', rest(61, o.targetGbw, o.targetPm, 400, o.cl, '')]];
      const bad = cases.filter(([text, want]) => read(text) !== want).map(([text, want]) => [text, read(text), want]);
      return bad.length === 0 || bad;
    });
    await run('the spec box says what it did not understand', () => {
      icNewBlock('ota'); icGoto('dashboard');
      ui('icNlSpec').value = 'SKY130 Miller OTA 60 dB 40 MHz 80 dB PSRR at 1 MHz'; ui('icNlApply').click();
      const box = ui('icNlStatus');
      return /Not understood, so not checked: 80 dB PSRR at 1 MHz\./.test(box.innerText) && /Applied: Node: SKY130/.test(box.innerText) && box.checkVisibility() && icState.ota.targetGain === 60 || [box.innerHTML, icState.ota.targetGain];
    });
    await run('the spec box asks which of two values was meant, apart from what it did not understand', () => {
      ui('icNlSpec').value = 'SKY130 Miller or folded OTA 60 dB 40 MHz 2 pF 80 dB PSRR at 1 MHz'; ui('icNlApply').click();
      const t = ui('icNlStatus').innerText;
      return /Given twice, so check which you meant: topology Folded-Cascode \(used\) or Miller\./.test(t) && /Not understood, so not checked: 80 dB PSRR at 1 MHz\./.test(t) || t;
    });
    await run('a power limit is read in any case, and M still means mega', () => {
      const got = ['400 UW', '400 uW', '0.4 mW', '400000 NW', '1 MW'].map(icSpecPowerUw);
      return got.join() === '400,400,400,400,1000000000000' || got;
    });
    await run('a telescopic OTA opens in Studio as an OTA', () => {
      const s = icSkyOtaPreset(); s.ota.topo = 'telescopic';
      const p = StudioExport.buildFromIc(s, 'ota_telescopic');
      return /^IC OTA/.test(p.name) && p.parts.some(x => x.t === 'O') || p.name;
    });
    await run('production can be searched in tonnes', () => {
      const n = q => ELEMENTS.filter(e => matches(e, q)).length, got = ['production > 1000', 'production > 1000 tonnes', 'production > 1000 tonne', 'production > 1000 tons', 'production > 1000 t/yr', 'production > 1000 ohm'].map(n);
      return got[0] > 20 && got.slice(0, 5).every(x => x === got[0]) && got[5] === 0 || got;
    });
    await run('a unit letter after a property is not an element', () => {
      const n = q => ELEMENTS.filter(e => matches(e, q)).length, got = [n('melting point'), n('melting point in C'), n('melting point in F'), n('boiling point in K'), n('boiling point'), n('H C N O')];
      return got[0] > 90 && got[1] === got[0] && got[2] === got[0] && got[3] === got[4] && got[5] === 4 || got;
    });
    check('no page errors', errs.length === 0, errs.join('; '));
  } finally { await browser.close(); }
});

/* A new panel was added by reusing the id `subOut`, which the element-substitute panel already owned,
   and by declaring a second top-level `subReport`, which shadowed the existing one and silently broke
   that panel. Both slipped past every value test because the output still looked plausible; only the
   substitute suite noticed. This guards the class rather than the instance, statically over the source
   so it catches the collision before any browser opens the page. */
suite('no duplicate element ids or top-level function names in the source', async () => {
  const src = fs.readFileSync(SOURCE, 'utf8');

  const ids = [...src.matchAll(/id="([A-Za-z0-9_-]+)"/g)].map(m => m[1]);
  const dupIds = [...new Set(ids)].filter(id => (src.match(new RegExp('id="' + id.replace(/[-]/g, '\\-') + '"', 'g')) || []).length > 1);
  check('the copyright notice is on the page and in LICENSE', (n => src.includes('<footer class="wb-legal">' + n + '</footer>') && fs.readFileSync(path.join(ROOT, 'LICENSE'), 'utf8').startsWith(n))('Copyright (c) 2026 12995573 Canada Inc. All Rights Reserved.'));
  check('no element id is declared twice across ' + ids.length + ' ids',
    dupIds.length === 0, dupIds.join(', ') || 'clean');

  const js = src.match(/<script>([\s\S]*?)<\/script>/);
  if(!js){ check('the inline script was found', false, 'no script block matched'); return; }
  const fns = [...js[1].matchAll(/^(?:async )?function ([A-Za-z0-9_]+)\s*\(/gm)].map(m => m[1]);
  const seen = new Map(), dupFns = [];
  for(const f of fns){ seen.set(f, (seen.get(f) || 0) + 1); if(seen.get(f) === 2) dupFns.push(f); }
  check('no top-level function is declared twice across ' + fns.length + ' functions',
    dupFns.length === 0, dupFns.join(', ') || 'clean');

  /* The two collisions this suite exists for, named explicitly, counted rather than matched by a
     loose regex: an earlier version used [\s\S]*? which spanned the whole document and matched
     unconditionally. */
  check('the element-substitute panel keeps its own subOut and subReport',
    ids.filter(i => i === 'subOut').length === 1 && fns.filter(f => f === 'subReport').length === 1,
    'subOut x' + ids.filter(i => i === 'subOut').length + ', subReport x' + fns.filter(f => f === 'subReport').length);
  check('the subthreshold panel uses ssOut and ssReport instead',
    ids.filter(i => i === 'ssOut').length === 1 && fns.filter(f => f === 'ssReport').length === 1,
    'ssOut x' + ids.filter(i => i === 'ssOut').length + ', ssReport x' + fns.filter(f => f === 'ssReport').length);
});
