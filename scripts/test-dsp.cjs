// DSP checks against references the page does not share: closed-form filter responses, simulations of what each analysis
// tool describes, and the exported SystemVerilog
// simulated in Icarus Verilog against integer models, sample by sample.
'use strict';
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), vm = require('node:vm');
const { spawnSync } = require('node:child_process');
const { loadIcRuntime } = require('./ic-cli.cjs');
const page = fs.readFileSync(path.join(__dirname, '..', 'periodic-table.html'), 'utf8');
const dspModules = ['dspstream.js', 'dspverify.js', 'dspresamp.js', 'dsppipelinec.js', 'dspbench.js']
  .map(file => fs.readFileSync(path.join(__dirname, '..', 'workbench', file), 'utf8')).join('\n');
const from = page.indexOf('const dspWindows = {'), to = page.indexOf("const dspKey='ptDsp1'");
if (from < 0 || to < from) throw Error('Could not locate the DSP section in periodic-table.html');
const dsp = vm.runInContext(dspModules + '\n' + page.slice(from, to) + '\n;({dspDefaults,dspSdrPreset,dspEvaluateFir,dspEvaluateIir,dspEvaluateMulti,dspEvaluateCsd,dspEvaluateHw,dspEvaluatePareto,dspCheckAll,dspExportCode,dspWinVal,dspEvaluateFft,dspErfc,dspRunSandbox,dspEvaluateChain,dspEvaluateAdaptive,dspEvaluateRadar,dspEvaluateResamp,dspEvaluateOfdm,dspEvaluateKalman,dspEvaluateConstell,dspEvaluateSyncMimo,dspAutoDecim,dspEvaluateDfe,dspEvaluateAdwt,dspEvaluateComms,dspEvaluateFixed})', loadIcRuntime());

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

console.log('DSP analysis tools');
{
  let seed = 5; const rnd = () => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return (seed + 0.5) / 2 ** 32; }, gauss = () => Math.sqrt(-2 * Math.log(rnd())) * Math.cos(2 * Math.PI * rnd());
  const near = (a, b, tol) => Math.abs(a - b) <= tol, dft = (h, f) => { let re = 0, im = 0; h.forEach((v, n) => { re += v * Math.cos(2 * Math.PI * f * n); im -= v * Math.sin(2 * Math.PI * f * n); }); return [re, im]; }, mag = (h, f) => Math.hypot(...dft(h, f));
  // Windows, measured on their own samples
  const off = [];
  for (const [win, beta] of [['hann'], ['hamming'], ['blackman'], ['bh4'], ['flattop'], ['rect'], ['kaiser', 4], ['kaiser', 7], ['kaiser', 12]]) {
    const N = 512, h = Array.from({ length: N }, (_, n) => dsp.dspWinVal(win, n, N + 1, beta)), sum = h.reduce((a, b) => a + b), w = dsp.dspEvaluateFft(set({ fft: { win }, fir: { beta: beta || 7 } })).win;
    let side = -300, last = 0, fell = false; for (let b = 0.1; b < 20; b += 0.05) { const v = db(mag(h, b / N) / sum); if (!fell && v > last && last < -12) fell = true; if (fell) side = Math.max(side, v); last = v; }
    if (!near(w.enbw, N * h.reduce((a, b) => a + b * b, 0) / sum ** 2, 0.02) || !near(w.cg, sum / N, 0.01) || !near(w.scallop, -db(mag(h, 0.5 / N) / sum), 0.02) || !near(w.sidelobe, side, 1.5)) off.push(win + (beta || '') + ' ' + JSON.stringify([w.enbw, w.cg, w.scallop, w.sidelobe, side]));
  }
  check('each window has the gain, noise bandwidth, scalloping and sidelobes of its samples', !off.length, off.join(' | '));
  const tail = x => { let a = 0; for (let t = x, h = 1e-3; t < x + 8; t += h) a += h / 6 * (Math.exp(-t * t) + 4 * Math.exp(-((t + h / 2) ** 2)) + Math.exp(-((t + h) ** 2))); return 2 / Math.sqrt(Math.PI) * a; };
  check('bit error rates stay right far below one in a billion', [0.1, 1, 1.9, 2.1, 4, 6].every(x => near(dsp.dspErfc(x) / tail(x), 1, 1e-6)) && near(dsp.dspErfc(-1) + dsp.dspErfc(1), 2, 1e-12));
  // Gray-coded square QAM, symbol by symbol
  const ber = [['qpsk', 5], ['16qam', 8], ['64qam', 12]].map(([mod, ebn0Db]) => {
    const c = dsp.dspEvaluateComms(set({ comms: { mod, ebn0Db } })), side = Math.sqrt(c.M), k = c.k / 2, noise = Math.sqrt((c.M - 1) * 2 / 3 / c.k / 10 ** (ebn0Db / 10) / 2); let errors = 0; const n = 400000;
    for (let i = 0; i < n; i++) { const a = Math.floor(rnd() * side), b = Math.max(0, Math.min(side - 1, Math.round((2 * a + 1 - side + noise * gauss() + side - 1) / 2))); let x = (a ^ a >> 1) ^ (b ^ b >> 1); while (x) { errors += x & 1; x >>= 1; } }
    return c.ber / (errors / n / k);
  });
  check('the QAM error rates match a simulated link', ber.every(r => near(r, 1, 0.08)), ber.join());

  const tone = (sandbox, rest = {}) => dsp.dspRunSandbox(set({ ...rest, sandbox: { target: 'none', stim: 'dualtone', f1: 2011.3, f2: 11003.7, ...sandbox } }));
  const clean = tone({ snrDb: 200, quant: false }), noisy = tone({ snrDb: 40, quant: false, nSamp: 4096 }), bits = tone({ snrDb: 200, quant: true, nSamp: 4096 }, { bitsIn: 12 });
  // 0.48 and 0.35 tones against noise set for a 0.5 tone, or against the rounding noise of 12 bits. The tones share no period with the samples, so that noise is spread evenly
  const power = (0.48 ** 2 + 0.35 ** 2) / 2, want = [10 * Math.log10(power / 0.125) + 40, 10 * Math.log10(power / (2 ** -22 / 12))];
  check('the sandbox measures the noise of the signal and not of its own method', clean.sinadMeas > 120 && near(noisy.sinadMeas, want[0], 0.5) && near(bits.sinadMeas, want[1], 1) && near(bits.enobMeas, (bits.sinadMeas - 1.76) / 6.0206, 1e-9), JSON.stringify([clean.sinadMeas, noisy.sinadMeas, bits.sinadMeas, want]));
  const wav = Array.from({ length: 8192 }, (_, n) => 0.5 * Math.sin(2 * Math.PI * 1500 * n / 48000) + 0.005 * Math.sin(2 * Math.PI * 4500 * n / 48000)), loaded = dsp.dspRunSandbox(set({ sandbox: { target: 'none', quant: false, nSamp: 2048 } }), wav), imp = tone({ stim: 'impulse' });
  check('a loaded recording gives its distortion, and a stimulus without tones is not scored', near(loaded.thdMeas, -40, 0.3) && near(loaded.sfdrMeas, 40, 0.3) && imp.sinadMeas === null && imp.sfdrMeas === null, JSON.stringify([loaded.thdMeas, loaded.sfdrMeas]));
  const sdr = dsp.dspRunSandbox(dsp.dspSdrPreset()), low = dsp.dspRunSandbox(set({ fs: 100e6 }));
  check('tones too low to resolve are not scored, and the radio preset has tones that are', low.sinadMeas === null && sdr.sinadMeas > 60 && sdr.imd3Meas > 60, JSON.stringify([low.sinadMeas, sdr.sinadMeas, sdr.imd3Meas]));
  const taps = dsp.dspEvaluateFir(set()).h, shape = tone({ stim: 'impulse', target: 'fir', quant: false }).spec;
  check('an impulse shows the response of the filter', [0, 40, 60, 90, 200].every(k => near(shape[k].mag, mag(taps, k / 512), 1e-6)));
  const coarse = set({ bitsCoef: 8, sandbox: { target: 'iir', snrDb: 200, quant: true }, iir: { fc: 1000 } });
  check('the fixed-point run uses rounded IIR coefficients too', dsp.dspRunSandbox(coarse).maxErrLsb > 20 * dsp.dspRunSandbox({ ...coarse, bitsCoef: 24 }).maxErrLsb);

  // The chain, run on samples: a tone through the decimator and the filters after it
  const s = set({ fir: { fp: 750, fsb: 1125 }, iir: { fc: 750 }, chain: { useCic: true, useFir: true, useIir: true } }), chain = dsp.dspEvaluateChain(s), R = s.multi.r;
  const fir = dsp.dspEvaluateFir({ ...s, fs:s.fs/R }), secs = dsp.dspEvaluateIir({ ...s, fs:s.fs/R }).sections, wrong = [];
  for (const i of [2, 6, 10, 13]) {
    const f = chain.resp[i].freq / s.fs; let sig = Array.from({ length: 24000 }, (_, n) => Math.cos(2 * Math.PI * f * n));
    for (let st = 0; st < s.multi.nStages; st++) { let acc = 0; sig = sig.map((v, n, a) => { acc += v - (n >= R ? a[n - R] : 0); return acc / R; }); }
    sig = sig.filter((_, n) => n % R === R - 1); sig = sig.map((_, n) => fir.h.reduce((a, c, k) => a + (n >= k ? c * sig[n - k] : 0), 0));
    for (const q of secs) { let x1 = 0, x2 = 0, y1 = 0, y2 = 0; sig = sig.map(x => { const y = q.b[0] * x + q.b[1] * x1 + q.b[2] * x2 - q.a[1] * y1 - q.a[2] * y2; x2 = x1; x1 = x; y2 = y1; y1 = y; return y; }); }
    const end = sig.slice(1000), [re, im] = dft(end, f * R), got = db(2 * Math.hypot(re, im) / end.length); if (!near(got, chain.resp[i].db, 0.2)) wrong.push([chain.resp[i].freq, chain.resp[i].db, got].join(' '));
  }
  check('the pipeline response is that of samples run through it', !wrong.length, wrong.join(' | '));
  const phase = secs.reduce((a, q) => { const at = f => { const [br, bi] = dft(q.b, f), [ar, ai] = dft(q.a, f); return Math.atan2(bi * ar - br * ai, br * ar + bi * ai); }; return a - at(1e-5) / (2 * Math.PI * 1e-5); }, 0);
  check('the pipeline latency is the delay of each stage', near(chain.stages[2].delayMs, phase / (s.fs / R) * 1000, 1e-3) && near(chain.stages[1].delayMs, 25 / 6000 * 1000, 1e-9) && near(chain.stages[0].delayMs, 3 * 7 / 2 / 48000 * 1000, 1e-9), JSON.stringify(chain.stages.map(x => x.delayMs)));

  // Arrays: the same factor on a fine grid, with nulls found from the sidelobe side
  const arrays = [];
  for (const ulaM of [8, 16, 64]) for (const ulaTaper of ['uniform', 'hann']) for (const ulaSteer of [0, 25]) {
    const r = dsp.dspEvaluateRadar(set({ radar: { ulaM, ulaTaper, ulaSteer } })), w = Array.from({ length: ulaM }, (_, i) => ulaTaper === 'hann' ? Math.sin(Math.PI * i / (ulaM - 1)) ** 2 : 1), sum = w.reduce((a, b) => a + b), g = a => db(mag(w, (Math.sin(a * Math.PI / 180) - Math.sin(ulaSteer * Math.PI / 180)) / 2) / sum);
    const angle = [], gains = []; for (let a = -90; a <= 90; a += 0.02) { angle.push(a); gains.push(g(a)); }
    const peaks = gains.filter((v, i) => i && i < gains.length - 1 && v > gains[i - 1] && v >= gains[i + 1] && v < -0.5), wide = angle.filter((_, i) => gains[i] > -3.0103).length * 0.02;
    if (!near(r.bw3, wide, 0.06) || !near(r.maxSidelobe, Math.max(...peaks, gains[0], gains.at(-1)), 0.1)) arrays.push([ulaM, ulaTaper, ulaSteer, r.bw3, wide, r.maxSidelobe, Math.max(...peaks)].join(' '));
  }
  check('beamwidth and sidelobes match the array factor', !arrays.length, arrays.join(' | '));
  // CA-CFAR by its definition: exponential noise cells, a Swerling 1 target, and the false-alarm and detection rates they give
  const cf = dsp.dspEvaluateRadar(set({ radar: { cfarNref: 16, cfarPfaExp: 2 } })), expo = () => -Math.log(rnd()), trials = 400000, rate = snr => { let hit = 0; for (let i = 0; i < trials; i++) { let z = 0; for (let k = 0; k < 16; k++) z += expo(); if (expo() * (1 + snr) > cf.cfarAlpha * z / 16) hit++; } return hit / trials; };
  const known = Math.log(0.01) / Math.log(0.9) - 1;
  check('the CFAR threshold and loss give the false-alarm and detection rates asked for', near(rate(0) / 0.01, 1, 0.06) && near(rate(known * 10 ** (cf.cfarLossDb / 10)), 0.9, 0.003), JSON.stringify([rate(0), cf.cfarLossDb]));

  // Enough symbols that chance moves the count by about 15%
  const papr = [64, 600].map(nAct => { const e = dsp.dspEvaluateOfdm(set({ ofdm: { nAct } })), n = 50000, top = 10 ** (e.paprDb / 10); let over = 0; for (let i = 0; i < n; i++) { let m = 0; for (let k = 0; k < nAct; k++) m = Math.max(m, expo()); if (m > top) over++; } return over / n / 0.001; });
  check('one OFDM symbol in a thousand exceeds the quoted peak', papr.every(x => near(x, 1, 0.45)), papr.join());
  const loops = [[1, 64], [2, 32], [2, 64]].map(([sdOrder, sdOsr]) => dsp.dspEvaluateOfdm(set({ ofdm: { sdOrder, sdOsr } })).sdSnrDb - (1.76 + 6.02 - 6 + 10 * Math.log10((2 * sdOrder + 1) / Math.PI ** (2 * sdOrder)) + 10 * (2 * sdOrder + 1) * Math.log10(sdOsr)));
  check('the sigma-delta modulator comes close to its theoretical noise and not above it', loops.every(x => x < 3 && x > -12), loops.join());
  // Steady state of the tracker: iterate the Riccati equation from a different start
  let P = [[50, 0], [0, 50]], K; const { kalQ: q, kalR: r } = dsp.dspDefaults().adaptive; for (let i = 0; i < 500; i++) { const a = P[0][0] + 2 * P[0][1] + P[1][1] + q / 3, b = P[0][1] + P[1][1] + q / 2, c = P[1][1] + q; K = [a / (a + r), b / (a + r)]; P = [[a * r / (a + r), b * r / (a + r)], [0, c - b * b / (a + r)]]; }
  const kal = dsp.dspEvaluateKalman(set()); check('the Kalman gains settle on the Riccati solution', near(kal.kx, K[0], 1e-6) && near(kal.kv, K[1], 1e-6), [kal.kx, kal.kv, K].join());

  // LMS at its limit settles in every run; at three times it, in none
  const settles = (L, mu) => { const w = Array(L).fill(0), x = Array(L).fill(0); for (let n = 0; n < 5000; n++) { x.pop(); x.unshift(gauss()); let e = 0.01 * gauss(); for (let k = 0; k < L; k++) e += (1 - w[k]) * x[k]; if (Math.abs(e) > 1e6 || n > 4000 && Math.abs(e) > 3) return false; for (let k = 0; k < L; k++) w[k] += mu * e * x[k]; } return true; };
  const lms = [4, 8, 32].map(order => { const { muMax } = dsp.dspEvaluateAdaptive(set({ adaptive: { algo: 'lms', order } })); let at = 0, over = 0; for (let i = 0; i < 10; i++) { at += settles(order, muMax); over += settles(order, 3 * muMax); } return [at, over]; });
  check('LMS settles at the step size called stable', lms.every(([a, b]) => a === 10 && b === 0), JSON.stringify(lms));

  const evm = ['qpsk', '16qam', '256qam'].map(mod => { const x = set({ comms: { mod, ebn0Db: 20 }, constell: { pnDeg: 1 } }), e = dsp.dspEvaluateConstell(x), c = dsp.dspEvaluateComms(x), g = 10 ** (0.3 / 20), phi = 2 * Math.PI / 180, image = (1 - 2 * g * Math.cos(phi) + g * g) / (1 + 2 * g * Math.cos(phi) + g * g); return [e.refPts.length === c.M, e.evmMeasPct / (100 * Math.sqrt(10 ** (-c.snrDb / 10) + image + (Math.PI / 180) ** 2))]; });
  check('the constellation has every point, and its EVM is the sum of its impairments', evm.every(([all, r]) => all && near(r, 1, 0.04)), JSON.stringify(evm));
  const pure = dsp.dspEvaluateConstell(set({ comms: { ebn0Db: 60 }, constell: { pnDeg: 0, timingErr: 0 }, dfe: { iqGainDb: 0, iqPhaseDeg: 0 } })); check('with every impairment at zero nothing is left', pure.evmMeasPct < 0.2 && pure.eyeOpenPct > 95, JSON.stringify([pure.evmMeasPct, pure.eyeOpenPct]));

  // MIMO: capacity through the eigenvalues of a real symmetric 2x2 case, worked out another way for uncorrelated channels
  const cap = corrRho => dsp.dspEvaluateSyncMimo(set({ sync: { corrRho, mimoN: 2, mimoSnrDb: 10 } })), cx = () => [gauss() * Math.SQRT1_2, gauss() * Math.SQRT1_2];
  const wishart = rho => { let t = 0; const n = 40000, up = Math.sqrt(1 - rho * rho); for (let i = 0; i < n; i++) { const a = cx(), b = cx(), c0 = cx(), d0 = cx(), c = c0.map((v, j) => rho * a[j] + up * v), d = d0.map((v, j) => rho * b[j] + up * v), e = v => v[0] ** 2 + v[1] ** 2, det = e([a[0] * d[0] - a[1] * d[1] - b[0] * c[0] + b[1] * c[1], a[0] * d[1] + a[1] * d[0] - b[0] * c[1] - b[1] * c[0]]); t += Math.log2(1 + 5 * (e(a) + e(b) + e(c) + e(d)) + 25 * det); } return t / n; };
  let siso = 0; for (let x = 0.0005; x < 30; x += 0.001) siso += 0.001 * Math.exp(-x) * Math.log2(1 + 10 * x);
  const caps = [0, 0.7].map(x => [cap(x).capMimo, wishart(x)]); check('MIMO capacity is the mean over fading channels', caps.every(([a, b]) => near(a, b, 0.12)) && near(cap(0).capSiso, siso, 0.12), JSON.stringify([caps, cap(0).capSiso, siso]));
  const pa = [3, 8].map(paIboDb => { const e = dsp.dspEvaluateDfe(set({ dfe: { paIboDb } })), amp = 10 ** (-paIboDb / 20); let xx = 0, xy = 0, yy = 0; for (let i = 0; i < 200000; i++) { const v = amp * Math.sqrt(expo()), f = v / (1 + v ** 5) ** 0.2; xx += v * v; xy += v * f; yy += f * f; } return e.paEvmPct / (100 * Math.sqrt(yy * xx / xy ** 2 - 1)); });
  check('amplifier distortion matches a simulated Rayleigh envelope', pa.every(x => near(x, 1, 0.05)), pa.join());
  const gaps = []; for (const mod of ['bpsk', 'qpsk', '16qam', '64qam', '256qam']) for (const fec of ['uncoded', 'conv12', 'rs255', 'ldpc34', 'polar12']) { const e = dsp.dspEvaluateDfe(set({ comms: { mod }, dfe: { fec } })); if (!(e.shannonGapDb > 0.2)) gaps.push(mod + ' ' + fec + ' ' + e.shannonGapDb); }
  check('no code beats the Shannon limit', !gaps.length, gaps.join(' | '));

  // Time difference of arrival: the spread of a matched estimate on the same pulse and noise
  const tdoaSnrDb = 25, sd = 0.5 / 10 ** (tdoaSnrDb / 20), pulse = u => Math.exp(-((u / 6) ** 2)) * Math.cos(0.6 * u), errs = [];
  // How far the difference between the two neighbours moves per sample of delay
  const clean2 = k => Array.from({ length: 80 }, (_, i) => pulse(i - 40) * pulse(i - 40 + k)).reduce((x, y) => x + y), slope = (clean2(0.99) - clean2(-1.01)) / 0.01;
  for (let t = 0; t < 4000; t++) { const a = [], b = []; for (let i = 0; i < 80; i++) { a.push(pulse(i - 40) + sd * gauss()); b.push(pulse(i - 40) + sd * gauss()); } const c = l => a.reduce((x, v, i) => x + v * (b[i + l] || 0), 0), [l, n] = [c(-1), c(1)]; errs.push((n - l) / slope); }
  const spread = Math.sqrt(errs.reduce((a, v) => a + v * v, 0) / errs.length), bound = dsp.dspEvaluateAdwt(set({ adwt: { tdoaSnrDb } })).crlbSamp; check('the arrival-time bound is what a good estimator reaches', spread / bound > 0.95 && spread / bound < 1.25, [spread, bound].join());
  const levels = [1, 4].map(dwtLevels => dsp.dspEvaluateAdwt(set({ adwt: { dwtLevels } })).snrDenDb); check('the wavelet depth changes the denoising, which helps', levels[0] !== levels[1] && levels[0] > dsp.dspEvaluateAdwt(set()).snrRawDb, levels.join());
  const unsigned = dsp.dspEvaluateFixed(set({ fixed: { signed: false, intBits: 1, fracBits: 7 } }), fir); check('an unsigned format ends one step below its range', unsigned.maxVal === 2 - 2 ** -7 && unsigned.totBits === 8);
  const split = []; for (let totDecim = 4; totDecim <= 300; totDecim++) { const e = dsp.dspAutoDecim(set({ sync: { totDecim } })); if (e.rCic * 2 ** e.kHb * e.rFir !== totDecim) split.push(totDecim); } check('the decimation stages multiply to the whole', !split.length, split.join());
  const rs = dsp.dspEvaluateResamp(set()), poly = rs.farrowH.reduce((a, h, i) => a + h * ((i - 1) ** 3 - 2 * (i - 1) ** 2 + 3), 0); check('the fractional delay is exact for a cubic', near(poly, 0.25 ** 3 - 2 * 0.25 ** 2 + 3, 1e-12) && near(rs.farrowH.reduce((a, b) => a + b), 1, 1e-12));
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
