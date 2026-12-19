// DSP checks against references the page does not share: closed-form filter responses, and the exported SystemVerilog
// simulated in Icarus Verilog against integer models, sample by sample.
'use strict';
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), vm = require('node:vm');
const { spawnSync } = require('node:child_process');
const { loadIcRuntime } = require('./ic-cli.cjs');
const page = fs.readFileSync(path.join(__dirname, '..', 'periodic-table.html'), 'utf8');
const from = page.indexOf('const dspWindows = {'), to = page.indexOf("const dspKey='ptDsp1'");
if (from < 0 || to < from) throw Error('Could not locate the DSP section in periodic-table.html');
const dsp = vm.runInContext(page.slice(from, to) + '\n;({dspDefaults,dspSdrPreset,dspEvaluateFir,dspEvaluateIir,dspEvaluateMulti,dspEvaluateCsd,dspEvaluateHw,dspEvaluatePareto,dspCheckAll,dspExportCode})', loadIcRuntime());

let passed = 0, failed = 0;
function check(name, ok, detail = '') { if (ok) { passed++; console.log('  ok   ' + name); } else { failed++; console.log('  FAIL ' + name + '\n         ' + detail); } }
const set = (change = {}) => { const s = dsp.dspDefaults(); for (const [k, v] of Object.entries(change)) if (v && typeof v === 'object') Object.assign(s[k], v); else s[k] = v; return s; };
const db = x => 20 * Math.log10(Math.max(1e-12, x));

console.log('DSP filters');
{
  const sosGain = (secs, f) => secs.reduce((m, q) => { const at = c => Math.hypot(c[0] + c[1] * Math.cos(2 * Math.PI * f) + c[2] * Math.cos(4 * Math.PI * f), c[1] * Math.sin(2 * Math.PI * f) + c[2] * Math.sin(4 * Math.PI * f)); return m * at(q.b) / at(q.a); }, 1);
  const cheb = (n, x) => Math.abs(x) <= 1 ? Math.cos(n * Math.acos(x)) : Math.cosh(n * Math.acosh(Math.abs(x)));
  const off = [], unstable = []; let cases = 0;
  for (const family of ['butter', 'cheby1']) for (const type of ['lpf', 'hpf', 'bpf', 'notch']) for (const order of [2, 4]) for (const fc of [300, 6000, 18000]) for (const q of type === 'lpf' || type === 'hpf' ? [0.707] : [0.5, 0.707, 5]) {
    const s = set({ iir: { family, type, order, fc, q } }), e = dsp.dspEvaluateIir(s), W = Math.tan(Math.PI * fc / s.fs), n = type === 'lpf' || type === 'hpf' ? order : order / 2;
    cases++; if (!e.stable) unstable.push([family, type, order, fc, q]);
    let worst = 0;
    for (let i = 1; i < 400; i++) {
      const f = i / 800, w = Math.tan(Math.PI * f) / W, x = { lpf: w, hpf: 1 / w, bpf: q * (w - 1 / w), notch: 1 / (q * (w - 1 / w)) }[type];
      const want = 1 / Math.sqrt(1 + (family === 'butter' ? x ** (2 * n) : (10 ** 0.05 - 1) * cheb(n, x) ** 2)), got = sosGain(e.sections, f);
      worst = Math.max(worst, Math.abs(got - want));
    }
    if (!(worst < 1e-6) || e.sections.length !== order / 2) off.push([family, type, order, fc, q, worst].join(' '));
  }
  check(`${cases} Butterworth and 0.5 dB Chebyshev filters match the closed-form response`, !off.length && !unstable.length, off.slice(0, 4).join(' | ') + unstable.join(' | '));
  const peak = dsp.dspEvaluateIir(set({ iir: { family: 'butter', type: 'peak', order: 4, gainDb: 9, q: 2 } })), boosted = dsp.dspEvaluateIir(set({ iir: { family: 'eq', type: 'peak', gainDb: 24, q: 0.3, fc: 12000 } }));
  check('a peaking filter peaks by its gain, whatever the family and order say', Math.abs(db(sosGain(peak.sections, 0.125)) - 9) < 1e-6 && peak.sections.length === 1 && Math.abs(db(sosGain(peak.sections, 1e-6))) < 1e-3);
  check('coefficients too large for Q14 get fewer fraction bits instead of wrapping', peak.fracQ <= 14 && boosted.fracQ < 14 && boosted.sections.every(x => [...x.b, ...x.a].every(v => Math.abs(Math.round(v * 2 ** boosted.fracQ)) < 2 ** 15)), boosted.fracQ);

  const gain = (h, f) => { let re = 0, im = 0; h.forEach((v, n) => { re += v * Math.cos(2 * Math.PI * f * n); im += v * Math.sin(2 * Math.PI * f * n); }); return Math.hypot(re, im); };
  const bad = [], said = {};
  for (const type of ['lpf', 'hpf', 'bpf', 'bsf', 'halfband', 'equiripple']) for (const taps of [15, 101]) {
    const s = set({ fir: { type, taps, fp: type === 'bpf' || type === 'bsf' ? 6000 : 6000, fsb: type === 'bpf' || type === 'bsf' ? 14000 : 9000, trans: 3000 } }), e = dsp.dspEvaluateFir(s);
    const stops = { lpf: [[9000, 24000]], equiripple: [[9000, 24000]], hpf: [[0, 6000]], bpf: [[0, 4500], [15500, 24000]], bsf: [[7500, 12500]], halfband: [[18000, 24000]] }[type];
    let peakGain = 0; for (const [a, b] of stops) for (let i = 0; i <= 3000; i++) peakGain = Math.max(peakGain, gain(e.h, (a + (b - a) * i / 3000) / 48000));
    if (!(Math.abs(e.minStopDb + db(peakGain)) < 0.5)) bad.push([type, taps, e.minStopDb, -db(peakGain)].join(' ')); said[type + taps] = e.minStopQDb;
  }
  check('the stopband is measured for every response that has one', !bad.length && said.bpf15 < 30 && said.bpf101 > 60, bad.join(' | ') + JSON.stringify(said));
  // By the alternation theorem a length-N filter is optimal exactly when its weighted error reaches one peak value at
  // least (N+3)/2 times with alternating sign.
  const notBest = [], reach = [];
  for (const [taps, fp, fsb, attenDb] of [[51, 6000, 9000, 72], [73, 6000, 9000, 72], [31, 2000, 6000, 50], [151, 8000, 9000, 60], [255, 6000, 7000, 90], [15, 500, 8000, 60]]) {
    const { h, minStopDb } = dsp.dspEvaluateFir(set({ fir: { type: 'equiripple', taps, fp, fsb, attenDb } })), M = (taps - 1) / 2, wt = Math.max(1, 10 ** ((attenDb - 40) / 40)), peaks = [];
    const amp = f => h[M] + 2 * h.slice(0, M).reduce((a, v, n) => a + v * Math.cos(2 * Math.PI * f * (M - n)), 0);
    for (const [lo, hi, want, w] of [[0, fp / 48000, 1, 1], [fsb / 48000, 0.5, 0, wt]]) {
      const e = Array.from({ length: 40 * taps + 1 }, (_, i) => w * (amp(lo + (hi - lo) * i / (40 * taps)) - want));
      e.forEach((v, i) => { if ((i === 0 || Math.abs(v) >= Math.abs(e[i - 1]) || v * e[i - 1] < 0) && (i === e.length - 1 || Math.abs(v) > Math.abs(e[i + 1]) || v * e[i + 1] < 0)) peaks.push(v); });
    }
    const top = Math.max(...peaks.map(Math.abs)); let run = 0, sign = 0;
    for (const v of peaks) if (Math.abs(v) > 0.97 * top && Math.sign(v) !== sign) { run++; sign = Math.sign(v); }
    if (run < M + 2) notBest.push([taps, fp, fsb, 'alternates', run, 'of', M + 2].join(' ')); reach.push(minStopDb);
  }
  check('the equiripple filter is the best of its length', !notBest.length && reach[1] > reach[0] + 8, notBest.join(' | ') + ' ' + reach.map(x => x.toFixed(1)));
  const none = ['hilbert', 'diff', 'ciccomp'].map(type => set({ fir: { type } }));
  check('a response without a stopband says so instead of repeating the target', none.every(s => dsp.dspEvaluateFir(s).minStopQDb === null && dsp.dspCheckAll(s).checks[0].calc === 'Not measured' && dsp.dspCheckAll(s).checks[0].status === 'warn' && dsp.dspEvaluatePareto(s).minPassBits === null));
  const flat = set({ fir: { taps: 73 } }), min = set({ fir: { taps: 73, minPhase: true } }), a = dsp.dspEvaluateFir(flat), m = dsp.dspEvaluateFir(min);
  const delay = h => { const p = f => { let re = 0, im = 0; h.forEach((v, n) => { re += v * Math.cos(2 * Math.PI * f * n); im -= v * Math.sin(2 * Math.PI * f * n); }); return Math.atan2(im, re); }; return -(p(1e-5) - p(0)) / (2 * Math.PI * 1e-5); };
  check('minimum phase keeps the stopband, and its delay is worked out from its taps', Math.abs(a.minStopDb - m.minStopDb) < 0.2 && m.groupDelaySamp < a.groupDelaySamp / 2 && Math.abs(m.groupDelaySamp - delay(m.h)) < 0.01 && a.groupDelaySamp === 36, JSON.stringify([a.minStopDb, m.minStopDb, m.groupDelaySamp, delay(m.h)]));
}

console.log('DSP hardware exports');
const has = spawnSync('iverilog', ['-V']).status === 0;
if (!has) console.log('  skip simulations (iverilog is not installed)');
else {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-dsp-'));
  let seed = 11; const rnd = n => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return Math.floor(seed / 2 ** 32 * n); };
  // Random samples, then full-scale runs of one sign and of alternating signs, with gaps in valid.
  const stim = (bits, n = 900) => { const top = 2 ** (bits - 1); return Array.from({ length: n }, (_, i) => i < n / 3 ? rnd(2 * top) - top : i < n / 2 ? top - 1 : i < 2 * n / 3 ? -top : i % 2 ? top - 1 : -top); };
  const simulate = (code, ports, bits, x, extra = '') => {
    const name = /^module (\w+)/m.exec(code)[1], file = path.join(dir, name + '.sv'), hex = v => (v < 0 ? v + 2 ** bits : v).toString(16);
    fs.writeFileSync(path.join(dir, 'x.hex'), x.map(hex).join('\n'));
    fs.writeFileSync(file, code + `
module tb; reg clk=0, rst_n=0, v=0; reg signed [${bits - 1}:0] x=0, mem [0:${x.length - 1}]; wire ov; wire signed [${bits - 1}:0] y; integer i, g; ${extra}
  ${name} dut(${ports}); always #5 clk=~clk;
  always @(negedge clk) if (rst_n && ov) $display("%0d", y);
  initial begin $readmemh("x.hex", mem); repeat (3) @(negedge clk); #1 rst_n=1;
    for (i=0;i<${x.length};i=i+1) begin v=1; x=mem[i]; @(negedge clk); #1; if (i%7==3) begin v=0; x=0; repeat (2) @(negedge clk); #1; end end
    v=0; repeat (4) @(negedge clk); $finish; end
endmodule\n`);
    const built = spawnSync('iverilog', ['-g2012', '-o', 'sim.vvp', file], { cwd: dir, encoding: 'utf8' });
    if (built.status) return { error: built.stderr.slice(0, 500) };
    const ran = spawnSync('vvp', ['sim.vvp'], { cwd: dir, encoding: 'utf8' });
    return { y: ran.stdout.trim().split('\n').filter(l => /^-?\d+$/.test(l.trim())).map(Number) };
  };
  const clamp = (v, bits) => v > 2n ** BigInt(bits - 1) - 1n ? 2n ** BigInt(bits - 1) - 1n : v < -(2n ** BigInt(bits - 1)) ? -(2n ** BigInt(bits - 1)) : v;
  const first = (got, want) => { if (got.error) return got.error; if (got.y.length !== want.length) return `${got.y.length} samples, not ${want.length}`; const i = want.findIndex((v, k) => v !== got.y[k]); return i < 0 ? '' : `sample ${i}: ${got.y[i]}, not ${want[i]}`; };
  try {
    const sdr = () => { const s = dsp.dspSdrPreset(); s.fir.taps = 31; return s; }, kinds = { 'low-pass': set(), 'band-pass': set({ fir: { type: 'bpf' } }), 'half-band': set({ fir: { type: 'halfband' } }), Hilbert: set({ fir: { type: 'hilbert' } }), differentiator: set({ fir: { type: 'diff' } }), 'minimum-phase': set({ fir: { minPhase: true } }), '14-bit radio': sdr() };
    for (const lang of ['sv_rtl', 'sv_csd']) {
      const wrong = [];
      for (const [name, s] of Object.entries(kinds)) {
        const h = dsp.dspEvaluateFir(s).hInt.map(BigInt), x = stim(s.bitsIn), q = BigInt(s.bitsCoef - 1);
        // The output register holds the sum of the samples before this one.
        const want = x.map((_, n) => Number(clamp((h.reduce((acc, c, k) => acc + (n - 1 - k >= 0 ? c * BigInt(x[n - 1 - k]) : 0n), 0n) + (1n << (q - 1n))) >> q, s.bitsIn)));
        const miss = first(simulate(dsp.dspExportCode(s, lang), 'clk, rst_n, v, x, ov, y', s.bitsIn, x), want); if (miss) wrong.push(name + ': ' + miss);
      }
      check(`the ${lang === 'sv_rtl' ? '' : 'shift-add '}FIR gives the exact output of its taps for ${Object.keys(kinds).length} filters`, !wrong.length, wrong.join(' | '));
    }
    const names = [kinds['low-pass'], kinds.Hilbert, kinds['minimum-phase']].map(s => /^module (\w+)/m.exec(dsp.dspExportCode(s, 'sv_rtl'))[1]);
    const multipliers = [kinds['low-pass'], kinds['minimum-phase']].map(s => dsp.dspEvaluateHw(s).archs[2].dsp);
    check('only mirrored taps are folded, in the hardware and in its cost', names.join() === 'fir_axis_sym,fir_axis_sym,fir_axis' && multipliers[1] > 1.8 * multipliers[0], names + ' ' + multipliers);

    const iirs = [['butter', 'lpf', 4], ['butter', 'hpf', 2], ['cheby1', 'lpf', 4], ['cheby1', 'bpf', 4], ['butter', 'notch', 4], ['eq', 'peak', 2]], wrong = [], far = [];
    for (const [family, type, order] of iirs) {
      const s = set({ iir: { family, type, order, gainDb: 9, q: 2 } }), e = dsp.dspEvaluateIir(s), x = stim(16), q = BigInt(e.fracQ), Q = v => BigInt(Math.round(v * 2 ** e.fracQ)), st = e.sections.map(() => [0n, 0n]), fl = e.sections.map(() => [0, 0]);
      let gap = 0;
      const want = x.map((v, n) => {
        let y = BigInt(v), r = v;
        e.sections.forEach((c, i) => {
          const u = y, z = st[i]; y = (u * Q(c.b[0]) + z[0] + (1n << (q - 1n))) >> q; z[0] = u * Q(c.b[1]) - y * Q(c.a[1]) + z[1]; z[1] = u * Q(c.b[2]) - y * Q(c.a[2]);
          const a = r, w = fl[i]; r = a * c.b[0] + w[0]; w[0] = a * c.b[1] - r * c.a[1] + w[1]; w[1] = a * c.b[2] - r * c.a[2];
        });
        if (n < 300) gap = Math.max(gap, Math.abs(Number(y) - r));
        return Number(clamp(y, 16));
      });
      const miss = first(simulate(dsp.dspExportCode(s, 'sv_iir'), 'clk, rst_n, v, x, ov, y', 16, x), want); if (miss) wrong.push([family, type, order, miss].join(' ')); if (gap > 16) far.push([family, type, order, gap].join(' '));
    }
    check(`the IIR runs every section and gives the exact fixed-point output for ${iirs.length} filters`, !wrong.length, wrong.join(' | '));
    check('its output stays within 16 steps of the same filter without rounding', !far.length, far.join(' | '));

    const cicOff = [];
    for (const multi of [{ r: 8, nStages: 3, mDelay: 1 }, { r: 5, nStages: 4, mDelay: 2 }]) {
      const s = set({ multi }), { r, nStages: n, mDelay: m } = multi, x = stim(16), grow = Math.ceil(n * Math.log2(r * m));
      let h = [1n]; for (let i = 0; i < n; i++) { const nx = Array(h.length + r * m - 1).fill(0n); h.forEach((v, j) => { for (let k = 0; k < r * m; k++) nx[j + k] += v; }); h = nx; }
      const full = x.map((_, t) => Number(h.reduce((a, c, k) => a + (t - k >= 0 ? c * BigInt(x[t - k]) : 0n), 0n) >> BigInt(grow)));
      const got = simulate(dsp.dspExportCode(s, 'sv_cic'), 'clk, rst_n, v, x, ov, y', 16, x);
      // The registers delay it by a fixed number of input samples.
      const lag = got.y && Array.from({ length: 80 }, (_, L) => L).find(L => got.y.every((v, k) => v === (full[k * r + r - 1 - L] ?? 0)));
      if (lag === undefined || got.y.length !== Math.floor(x.length / r)) cicOff.push(JSON.stringify(multi) + (got.error || ' no delay fits, ' + got.y.length + ' samples'));
    }
    check('the CIC decimator gives the exact moving-sum output at two sizes', !cicOff.length, cicOff.join(' | '));

    const s = set(), x = stim(16).map(v => Math.max(v, -32767)), cos = 23170, sin = -12000;
    const iOut = first(simulate(dsp.dspExportCode(s, 'sv_ddc'), 'clk, rst_n, v, x, c, s, ov, y, other', 16, x, `wire signed [15:0] c = ${cos}, s = ${sin}; wire signed [15:0] other;`), x.map(v => (v * cos) >> 15));
    const qOut = first(simulate(dsp.dspExportCode(s, 'sv_ddc'), 'clk, rst_n, v, x, c, s, ov, other, y', 16, x, `wire signed [15:0] c = ${cos}, s = ${sin}; wire signed [15:0] other;`), x.map(v => -(v * sin) >> 15));
    check('the IQ mixer marks each product valid in the cycle it appears', !iOut && !qOut, iOut + ' | ' + qOut);
    const ncoCode = dsp.dspExportCode(s, 'sv_dds'), nco = simulate(ncoCode, 'clk, rst_n, v, y', 16, stim(16, 64), 'assign ov = v;'), step = Number(/FTW=32'd(\d+)/.exec(ncoCode)[1]);
    check('the NCO steps its phase by the tuning word and reads its sine table', !first(nco, Array.from({ length: 64 }, (_, k) => Math.round(32767 * Math.sin(2 * Math.PI * Math.floor(((k + 1) * step % 2 ** 32) / 2 ** 28) / 16)))), first(nco, Array.from({ length: 64 }, (_, k) => Math.round(32767 * Math.sin(2 * Math.PI * Math.floor(((k + 1) * step % 2 ** 32) / 2 ** 28) / 16)))));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}
console.log(`${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
