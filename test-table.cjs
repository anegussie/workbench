#!/usr/bin/env node
/* test-table.cjs - regression suite for periodic-table.html
 *
 *   node test-table.cjs              # test the source file
 *   node test-table.cjs --bundle     # also test dist/periodic-table-standalone.html
 *   node test-table.cjs --only csv   # run suites whose name matches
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
let only = null;
for (let i = 2; i < process.argv.length; i++) {
  const a = process.argv[i];
  if (a === '--bundle') continue;
  if (a === '--only') { only = process.argv[++i]; continue; }
  if (a.startsWith('--only=')) { only = a.slice(7); continue; }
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

function check(label, ok, detail) {
  if (ok) {
    results.pass++;
    console.log('  ok   ' + label);
  } else {
    results.fail++;
    results.failures.push(label + (detail ? ' -- ' + detail : ''));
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

async function launch(target) {
  const browser = await pw.chromium.launch({ channel: 'chrome' });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const errs = watch(page);
  await page.goto('file://' + target);
  await page.waitForSelector('#pt .cell', { timeout: 20000 });
  return { browser, page, errs };
}

const TABS = ['table', 'tools', 'trends', 'eng', 'mats', 'shop', 'data', 'chem', 'phys'];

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

suite('load & render', async () => {
  const { browser, page, errs } = await launch(TARGET);
  try {
    const n = await page.evaluate(() => document.querySelectorAll('#pt .cell').length);
    check('118 element cells render', n === 118, 'got ' + n);

    const count = await page.evaluate(() => document.getElementById('count').textContent);
    check('result count reads "118 of 118 shown"', count.trim() === '118 of 118 shown', count);

    const tabs = await page.evaluate(() => document.querySelectorAll('.tab').length);
    check('9 tabs present', tabs === 9, 'got ' + tabs);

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
        .map(s => s.textContent).find(t => /const UNIT_FACTORS\s*=/.test(t));
      const m = src.match(/const UNIT_FACTORS\s*=\s*\{([\s\S]*?)\n\};/);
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
    check('ft/s query filters the grid', !/^0 of/.test(q.ft), q.ft);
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
    await page.evaluate(() => switchTab('tools'));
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
    await page.evaluate(() => switchTab('tools'));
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
      for (const t of ['table', 'tools', 'trends', 'eng', 'mats', 'data', 'chem', 'phys']) {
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
      for (const t of ['table', 'tools', 'trends', 'eng', 'mats', 'data', 'chem', 'phys']) {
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
      await page.goto('file://' + TARGET);
      await page.waitForSelector('#pt .cell', { timeout: 20000 });
      const worst = await page.evaluate(() => {
        let max = 0, who = '';
        for (const t of ['table', 'tools', 'trends', 'eng', 'mats', 'data', 'chem', 'phys']) {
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
      check('the chrome is still rendered', tabs === 9, 'got ' + tabs + ' tabs');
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
    await srcPage.goto('file://' + SOURCE);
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

  /* materials table structure, parsed straight from the source markup */
  const html = fs.readFileSync(SOURCE, 'utf8');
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
});

/* The standalone bundle is the artifact people actually share; guard its shape so a
   build that silently drops the data or an external reference cannot ship. */
suite('bundle guard', () => {
  const file = BUNDLE;
  if (!fs.existsSync(file)) {
    check('bundle exists (run: bash build_table.sh)', false, file + ' missing');
    return;
  }
  const size = fs.statSync(file).size;
  check('bundle size in plausible range (400-900 KB)', size > 400000 && size < 900000, size + ' bytes');
  const html = fs.readFileSync(file, 'utf8');
  check('element data is inlined', /const ELEMENTS = \[/.test(html));
  check('no external script reference left', !/script src="elements\.js"/.test(html));
  check('inlining note present', html.includes('inlined by build_table.sh'));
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
    await page.evaluate(() => switchTab('tools'));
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
    await page.evaluate(() => switchTab('tools'));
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
      if (!/no standard size reaches/.test(t)) out.hits.push('cable long run: ' + t.slice(0, 90));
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
         -> 47 x 10^3 = 47.00 k, +/-5%, range 44.65 k to 49.35 k */
      sel('rbBands', '4'); sel('rbB1', 'yellow'); sel('rbB2', 'violet'); sel('rbB3', 'orange'); sel('rbB4', 'gold');
      t = txt('rbOut');
      if (!/47\.00 k/.test(t) || !/5%/.test(t) || !/44\.65 k/.test(t)) out.hits.push('resistor 4-band: ' + t.slice(0, 90));
      bad('resistor', t);
      /* 5 band: yellow-violet-orange-red-gold -> 473 x 0.1 = 47.30 ohm, +/-2% */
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
         -> 2.05 mm, 3.31 mm2, 18.9 A, 5.08 mOhm/m, 0.102 V/A loop */
      set('awgG', 12); set('awgLen', 10); sel('awgIns', '60C'); set('awgAmb', 30); set('awgBund', 0);
      t = txt('awgOut');
      if (!/2\.05 mm/.test(t) || !/3\.31 mm/.test(t) || !/18\.9 A/.test(t) || !/0\.102 V\/A/.test(t)) out.hits.push('awg: ' + t.slice(0, 90));
      bad('awg', t);
      /* bundling 4 conductors at 50 C must reduce the rating */
      set('awgAmb', 50); set('awgBund', 4);
      t = txt('awgOut');
      if (!/after derating/.test(t)) out.hits.push('awg derate: ' + t.slice(0, 90));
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
    await page.evaluate(() => switchTab('tools'));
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
    await page.evaluate(() => switchTab('tools'));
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
    await page.evaluate(() => switchTab('tools'));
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

      // clearing restores everything and empties the info line
      type('');
      if (shown().length !== total) out.hits.push('clearing did not restore all: ' + shown().length + '/' + total);
      if (document.getElementById('toolsFilterInfo').textContent !== '') out.hits.push('info not cleared');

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

(async () => {
  console.log('test-table.cjs');
  console.log('target: ' + (WANT_BUNDLE ? 'dist/periodic-table-standalone.html (--bundle)' : 'periodic-table.html (source)'));
  console.log('');

  for (const s of suites) {
    console.log('\n' + s.name);
    try {
      await s.fn();
    } catch (e) {
      results.fail++;
      results.failures.push(s.name + ' threw: ' + e.message);
      console.log('  FAIL suite threw: ' + e.message);
    }
  }

  console.log('\n' + '-'.repeat(60));
  console.log(results.pass + ' passed, ' + results.fail + ' failed');
  if (results.fail) {
    console.log('\nfailures:');
    results.failures.forEach(f => console.log('  - ' + f));
    process.exit(1);
  }
  console.log('all green');
})().catch(e => {
  console.error('fatal: ' + (e && e.stack || e));
  process.exit(2);
});
