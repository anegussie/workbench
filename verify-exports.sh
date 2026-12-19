#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")" && pwd)"
OUT="$(mktemp -d "${TMPDIR:-/tmp}/pt-exports.XXXXXX")"
trap 'rm -rf "$OUT"' EXIT

echo "== extracting exports to $OUT =="
node -e '
const fs = require("fs"), path = require("path");
let pw;
for (const c of ["playwright", "/opt/homebrew/lib/node_modules/@playwright/cli/node_modules/playwright", path.join(process.env.HOME || "", ".npm-global/lib/node_modules/@playwright/cli/node_modules/playwright")]) {
  try { pw = require(c); break; } catch {}
}
if (!pw) throw new Error("Playwright not found");
(async () => {
  const out = process.argv[1], root = process.argv[2];
  const browser = await pw.chromium.launch({ channel: "chrome" });
  const page = await browser.newPage();
  await page.goto("file://" + path.join(root, "periodic-table.html"), { waitUntil: "load" });
  const files = await page.evaluate(() => {
    const cells = {}, root = document.createElement("div"), save = downloadText;
    try {
      for (const [type,count,vectors] of [["Xor",8,4],["Xnor",10,4],["Add",28,8]]) {
        for (let i=0;i<vectors;i++) {
          CmosTx.open(root,{type,partName:type,sheetName:"Test",width:1,node:"sky130",a:i&1,b:i>>1&1},()=>{});
          if (i&4) root.querySelector("#txS").click();
          const name = "cpu_"+type+"_"+i+".cir";
          downloadText = (_,body)=>{cells[name]=body;};
          root.querySelector("#txSpice").click();
          const ids = [...root.querySelectorAll("[data-mos]")].map(e=>e.dataset.mos);
          const transistors = (cells[name].match(/^M\w+/gm)||[]).sort();
          if (new Set(ids).size!==count || ids.sort().join()!==transistors.join())
            throw Error(name+": device list differs from schematic");
          root.querySelector("#txLayout").click();
          const tracks=new Set([...root.querySelectorAll("[data-net]")].map(el=>el.dataset.net));
          const pins=new Map([...root.querySelectorAll("[data-terminal]")].map(el=>[el.dataset.terminal,el.dataset.track]));
          if (root.querySelectorAll("[data-mos]").length!==count || pins.size!==count*3+2)
            throw Error(name+": incomplete layout");
          for(const line of cells[name].split("\n").filter(l=>l.startsWith("M"))){
            const [dev,d,g,s,bulk]=line.split(" ");
            for(const [pin,key] of [[dev+".d",d],[dev+".g",g],[dev+".s",s],["body."+bulk,bulk]])
              if(!tracks.has(key)||pins.get(pin)!==key)throw Error(name+": wrong track for "+pin);
          }
        }
      }
    } finally { downloadText = save; }
    const aaf = StudioExport.buildFromDspAaf({ fs: 48000, fir: { fp: 6000 } });
    const conn = StudioParts.connect(aaf);
    const referenceDsp = dspDecimationPreset();
    const aliasPlan = dspStreamPlan(referenceDsp);
    const aliasReference = dspAliasReference(referenceDsp,aliasPlan);
    if (!aliasReference?.match) throw Error("The worst alias waveform differs from the independent reference");
    const edgeDsp = {...dspDefaults(),bitsCoef:6};
    const ties = {stimulus:[2,0,0,0,0],gold:[0,2,0,-2,0]};
    const edgeFir = {N:5,hInt:[8,24,-8,-24,0]};
    const iirCycle = {stimulus:[3,0,0,0,0,0],gold:[3,2,2,2,2,2]};
    const cicDsp = dspDefaults();
    Object.assign(cicDsp.multi,{r:3,nStages:2,mDelay:2});
    const cicPhase = {stimulus:[8192,...Array(11).fill(0)],gold:[683,1365,683,0]};
    const wrapDsp = dspDecimationPreset();
    Object.assign(wrapDsp,{bitsIn:24,bitsCoef:20,bitsAcc:24});
    Object.assign(wrapDsp.multi,{r:3,nStages:2,mDelay:2});
    Object.assign(wrapDsp.chain,{useIir:true});
    Object.assign(wrapDsp.sandbox,{sat:false,round:"trunc",nSamp:512});
    const allDsp = dspResamplePreset();
    allDsp.fs = 48000;
    Object.assign(allDsp.chain,{useCic:true,useFir:true,useIir:true});
    Object.assign(allDsp.multi,{r:2,nStages:2,mDelay:2});
    Object.assign(allDsp.fir,{fp:6000,fsb:9000});
    Object.assign(allDsp.resamp,{passHz:9000,stopHz:11500,tapsPerPhase:40});
    allDsp.sandbox.nSamp = 600;
    const wideDsp = dspDefaults();
    Object.assign(wideDsp,{bitsIn:32,bitsAcc:64});
    Object.assign(wideDsp.multi,{r:511,nStages:8,mDelay:2});
    wideDsp.chain.useFir = false;
    wideDsp.sandbox.nSamp = 4096;
    const bypassDsp = dspDefaults();
    Object.assign(bypassDsp.chain,{useCic:false,useFir:false});
    bypassDsp.sandbox.nSamp = 64;
    const cPipelines = {};
    for (const [name,config] of Object.entries({
      up:dspResamplePreset(), down:dspResamplePreset(true), cic:referenceDsp,
      all:allDsp, wrap:wrapDsp, wide:wideDsp, bypass:bypassDsp
    })) {
      const prefix = "pipeline-"+name+"/";
      cPipelines[prefix+"dsp-pipeline.h"] = dspExportCode(config,"c_pipeline_header");
      cPipelines[prefix+"dsp-pipeline.c"] = dspExportCode(config,"c_pipeline");
      cPipelines[prefix+"dsp-pipeline-test.c"] = dspExportCode(config,"c_pipeline_test");
      if (name==="up") cPipelines[prefix+"dsp-pipeline-bench.c"] = dspExportCode(config,"c_pipeline_bench");
    }
    return {
      ...cells,
      ...cPipelines,
      "circuit.cir": StudioExport.spice(aaf, conn),
      "circuit.asc": StudioExport.ltspiceAsc(aaf, conn),
      "circuit.kicad_sch": StudioExport.kicadSch(aaf, conn),
      "circuit.net": StudioExport.kicadNetlist(aaf, conn),
      "circuit.s2p": StudioExport.touchstoneS2p(aaf, conn, null),
      "circuit_verify.py": StudioExport.pythonNgspice(aaf, conn),
      "ant_openems.py": antExport(antState, "openems"),
      "ana_filter.cir": anaGenerateSpice(anaState, "filter"),
      "ana_tia.cir": anaGenerateSpice(anaState, "tia"),
      "ana_inamp.cir": anaGenerateSpice(anaState, "inamp"),
      "ana_smps.cir": anaGenerateSpice(anaState, "smps"),
      "fab-bom.csv": StudioExport.fabBomCsv(aaf),
      "board.kicad_dru": boardKicadDru(board),
      "ic_pdk.cir": icPdkSpiceTb(icState),
      "ic_ota_miller.cir": icSpiceNetlist(icSkyOtaPreset(), "ota"),
      "ic_ota_folded.cir": icSpiceNetlist({...icSkyOtaPreset(), ota:{...icSkyOtaPreset().ota, topo:"folded"}}, "ota"),
      "ic_ota_stb.cir": icOtaStbDeck(icSkyOtaPreset()),
      "ic_ota_folded_stb.cir": icOtaStbDeck({...icSkyOtaPreset(), ota:{...icSkyOtaPreset().ota, topo:"folded"}}),
      "ic_ota_telescopic_stb.cir": icOtaStbDeck({...icSkyOtaPreset(), ota:{...icSkyOtaPreset().ota, topo:"telescopic"}}),
      "ic_ota_step.cir": icOtaStepDeck(icSkyOtaPreset()),
      ...Object.fromEntries(["folded", "telescopic"].map(topo => [`ic_ota_${topo}_step.cir`, icOtaStepDeck({...icSkyOtaPreset(), ota: {...icSkyOtaPreset().ota, topo}})])),
      "ic_ota_pvt.cir": icPvtSpiceTb(icSkyOtaPreset(), "ota"),
      "ic_ota.sch": icXschemExport(icSkyOtaPreset(), "ota", false),
      "ic_ota_pdk.sch": icXschemExport(icSkyOtaPreset(), "ota", true),
      "matched_pair_abba.tcl": icMagicExport(icSkyOtaPreset(), "ABBA"),
      "matched_pair_abba_schematic.spice": icPairSchematic(icSkyOtaPreset(), "ABBA"),
      "lvs-abba.sh": icLvsScript(icSkyOtaPreset(), "ABBA"),
      ...Object.fromEntries(["folded","telescope","mirror","cmos","ldo","sram","comparator","bandgap","flop","lc"].map(k =>
        [`ic_study_${k}_mos.cir`, icStudyDeck(k, icStudies[k][4], icStudies[k][7], icSkyOtaPreset(), "mos")])),
      "dsp_fir.sv": dspExportCode(dspState, "sv_rtl"),
      "dsp_iir.sv": dspExportCode(dspState, "sv_iir"),
      "dsp_cic.sv": dspExportCode(dspState, "sv_cic"),
      "dsp_nco.sv": dspExportCode(dspState, "sv_dds"),
      "dsp_ddc.sv": dspExportCode(dspState, "sv_ddc"),
      "dsp_pipeline.sv": dspExportCode(referenceDsp, "sv_chain"),
      "tb_pipeline.sv": dspExportCode(referenceDsp, "sv_chain_tb"),
      "tb_pipeline_alias.sv": dspRtlTestbench(referenceDsp,"chain",aliasReference),
      "fir-ties.sv": dspStreamRtl(edgeDsp,"fir",{stages:[{kind:"fir",fir:edgeFir,bits:16}]}),
      "tb_fir_ties.sv": dspRtlTestbench(edgeDsp,"fir",ties),
      "iir-cycle.sv": dspStreamRtl(edgeDsp,"chain",{stages:[{kind:"iir",scale:16,sos:[[16n,0n,0n,-12n,0n]],bits:16}]}),
      "tb_iir_cycle.sv": dspRtlTestbench(edgeDsp,"chain",iirCycle),
      "cic-phase.sv": dspStreamRtl(cicDsp,"chain",dspStreamPlan(cicDsp,"cic")),
      "tb_cic_phase.sv": dspRtlTestbench(cicDsp,"chain",cicPhase),
      "pipeline_wrap.sv": dspExportCode(wrapDsp, "sv_chain"),
      "tb_pipeline_wrap.sv": dspExportCode(wrapDsp, "sv_chain_tb"),
      "tb_fir.sv": dspExportCode(dspState, "sv_tb"),
      "dsp-fir.c": dspExportCode(dspState, "c_fir"),
      "dsp-fir-test.c": dspExportCode(dspState, "c_test"),
      "dsp-fir-wrap.c": dspExportCode(wrapDsp, "c_fir"),
      "dsp-fir-wrap-test.c": dspExportCode(wrapDsp, "c_test"),
      "dsp-fir-ties.c": dspFirC(edgeDsp,edgeFir),
      "dsp-fir-ties-test.c": dspFirCTest(edgeDsp,ties),
      "dsp.sdc": dspExportCode(dspState, "sdc"),
      "cpu_rv32i_core.sv": cpuExportCode(cpuState, "sv_core"),
      "cpu_tb_rv32i.sv": cpuExportCode(cpuState, "sv_tb"),
      "cpu_rv32i.sdc": cpuExportCode(cpuState, "sdc"),
      "cpu_librelane.json": cpuExportCode(cpuState, "librelane")
    };
  });
  await browser.close();
  for (const [k, v] of Object.entries(files)) {
    if (!v || !v.trim()) throw new Error("Empty export: " + k);
    const target = path.join(out, k);
    fs.mkdirSync(path.dirname(target), {recursive:true});
    fs.writeFileSync(target, v, "utf8");
  }
  // Verify balanced S-expressions on KiCad outputs
  for (const f of ["circuit.kicad_sch", "circuit.net", "board.kicad_dru"]) {
    const txt = files[f];
    let d = 0, inStr = false, esc = false;
    for (const ch of txt) {
      if (inStr) { if (esc) esc = false; else if (ch === "\\") esc = true; else if (ch === "\"") inStr = false; }
      else { if (ch === "\"") inStr = true; else if (ch === "(") d++; else if (ch === ")") d--; if (d < 0) throw new Error("Unbalanced ) in " + f); }
    }
    if (d !== 0 || inStr) throw new Error("Unbalanced S-expr in " + f + " (depth=" + d + ")");
    console.log("  ok  S-expr balanced:", f);
  }
  JSON.parse(files["cpu_librelane.json"]);
  console.log("  ok  JSON valid: cpu_librelane.json");
  console.log("  ok  extracted", Object.keys(files).length, "external-tool artifacts");
})().catch(e => { console.error(e); process.exit(1); });
' "$OUT" "$ROOT"

if command -v python3 >/dev/null 2>&1; then
  python3 -m py_compile "$OUT/circuit_verify.py" "$OUT/ant_openems.py"
  echo "  ok  python3 -m py_compile circuit_verify.py ant_openems.py"
fi

if command -v ngspice >/dev/null 2>&1; then
  echo "  using $(ngspice --version 2>/dev/null | grep -o 'ngspice-[0-9.]*' | head -1) at $(command -v ngspice)"
  node -e '
    const {execFileSync}=require("child_process");
    for (const type of ["Xor","Xnor","Add"]) {
      for(let i=0;i<(type==="Add"?8:4);i++){
        const name="cpu_"+type+"_"+i+".cir",a=i&1,b=i>>1&1,cin=i>>2;
        const log=execFileSync("ngspice",["-b",name],{cwd:process.argv[1],encoding:"utf8"});
        const expect=(node,bit)=>{
          const voltage=Number(log.match(new RegExp("^v\\("+node+"\\)\\s*=\\s*(\\S+)","mi"))?.[1]);
          if(!(Math.abs(voltage-1.8*bit)<0.1))throw Error(name+": "+node+" expected "+bit+", got "+voltage+" V");
        };
        expect("y",a^b^cin^Number(type==="Xnor"));
        if(type==="Add")expect("cout",Number(a+b+cin>=2));
      }
      console.log("  ok  ngspice CMOS truth table:",type);
    }
  ' "$OUT"
  ngspice -b "$OUT/circuit.cir" >"$OUT/circuit.log" 2>&1
  echo "  ok  ngspice -b circuit.cir"
  node -e '
    const fs = require("fs");
    const log = fs.readFileSync(process.argv[1], "utf8");
    const pts = [];
    for (const line of log.split(/\r?\n/)) {
      const m = line.trim().match(/^\d+\s+([+-]?\d+\.\d+e[+-]?\d+)\s+([+-]?\d+\.\d+e[+-]?\d+)/i);
      if (m) pts.push([+m[1], +m[2]]);
    }
    if (pts.length < 20) throw new Error("circuit.cir: too few AC points (" + pts.length + ")");
    const pb = pts[0][1], sb = pts[pts.length - 1][1];
    const fc = pts.find(p => p[1] <= pb - 3);
    if (!(pb > -1 && pb < 1)) throw new Error("circuit.cir passband gain out of range: " + pb);
    if (!fc || fc[0] < 4000 || fc[0] > 8000) throw new Error("circuit.cir -3dB fc out of range: " + (fc && fc[0]));
    if (!(sb < -35)) throw new Error("circuit.cir stopband gain too high: " + sb);
    console.log("  ok  circuit.cir numeric: pb=" + pb.toFixed(2) + "dB fc=" + Math.round(fc[0]) + "Hz sb=" + sb.toFixed(1) + "dB");
  ' "$OUT/circuit.log"
  for cir in "$OUT"/ic_ota_*.cir "$OUT"/ic_study_*_mos.cir "$OUT"/ana_*.cir; do
    base="$(basename "$cir")"
    rm -f "$OUT/ic-stb.txt"
    (cd "$OUT" && ngspice -b "$base" >"$OUT/${base}.log" 2>&1)
    echo "  ok  ngspice -b $base"
    case "$base" in ic_ota*_step.cir)
      node -e '
        const tr = require(process.argv[2] + "/scripts/ic-cli.cjs").loadIcRuntime().icParseTrace(require("fs").readFileSync(process.argv[1], "utf8"));
        const [vin, vout] = tr.rows.at(-1).slice(1);
        if (!tr.stepMetrics || Math.abs(vin - vout) > 0.01) throw new Error(process.argv[3] + " does not follow its input: " + vin + " V in, " + vout + " V out");
        console.log("  ok  " + process.argv[3] + " settles within 10 mV");
      ' "$OUT/ic-step.txt" "$ROOT" "$base"; rm -f "$OUT/ic-step.txt" ;;
    esac
    if [ "$base" = "ic_ota_stb.cir" ] || [ "$base" = "ic_ota_folded_stb.cir" ] || [ "$base" = "ic_ota_telescopic_stb.cir" ]; then
      node -e '
        const fs = require("fs");
        const { loadIcRuntime } = require(process.argv[2] + "/scripts/ic-cli.cjs");
        const tr = loadIcRuntime().icParseTrace(fs.readFileSync(process.argv[1], "utf8"), process.argv[3]);
        const g0 = tr.rows[0][1], ugf = tr.unity ? tr.unity / 1e6 : 0, pm = tr.pm;
        const minG = process.argv[3].includes("folded") ? 30 : 45;
        if (!(g0 > minG && ugf > 10 && pm > 30)) throw new Error(process.argv[3] + " numeric fail: gain=" + g0 + " ugf=" + ugf + " pm=" + pm);
        console.log("  ok  " + process.argv[3] + " numeric: gain=" + g0.toFixed(1) + "dB ugf=" + ugf.toFixed(1) + "MHz pm=" + pm.toFixed(1) + "deg");
      ' "$OUT/ic-stb.txt" "$ROOT" "$base"
    fi
  done
  # The corner sweep reuses one circuit and alters it 45 times. Each case must match a fresh
  # single-corner deck, or a value that silently fails to alter would look like a passing corner.
  node -e '
    const fs = require("fs"), path = require("path"), {execFileSync} = require("child_process");
    const ctx = require(process.argv[2] + "/scripts/ic-cli.cjs").loadIcRuntime(), dir = process.argv[1];
    const run = deck => { fs.writeFileSync(path.join(dir, "case.cir"), deck); return execFileSync("ngspice", ["-b", "case.cir"], {cwd: dir, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"]}); };
    for (const topo of ["miller", "folded", "telescopic"]) {
      const s = ctx.icSkyOtaPreset();
      s.ota.topo = topo; s.corners.ageVth = 40; s.corners.ageMu = 10;
      const rows = ctx.icParsePvt(run(ctx.icPvtSpiceTb(s, "ota"))), list = ctx.icCornerList(s), cover = ctx.icPvtCoverage(s, rows);
      if (cover.completed !== 45 || cover.unexpected || cover.duplicates) throw new Error(topo + " PVT coverage: " + JSON.stringify(cover));
      list.forEach((corner, i) => {
        const log = run(ctx.icOtaStbDeck(ctx.icApplyCorner(s, corner)));
        const tr = ctx.icParseTrace(fs.readFileSync(path.join(dir, "ic-stb.txt"), "utf8")), r = rows[i];
        const off = [r.gain - tr.rows[0][1], (r.ugf * 1e6 / tr.unity - 1) * 10, r.pm - tr.pm, (r.power / ctx.icMeasuredPower(log) - 1) * 100, r.swing - ctx.icMeasuredSwing(log), r.cm - ctx.icMeasuredCm(log)];
        if (!off.every(x => Math.abs(x) < 0.05)) throw new Error(topo + " " + JSON.stringify(corner) + " sweep differs from a single run: " + off);
      });
      console.log("  ok  " + topo + " PVT sweep matches 45 single-corner runs");
    }
    // The estimates must describe the circuit that is drawn and exported. Rz moves the Miller
    // poles and zero, so it is swept from none to far past the useful range. Level 1 scales gm and ro by
    // 1 + lambda*VDS, which the estimates leave out: that is most of the gain and bandwidth allowance.
    // The EKV estimate also counts channel charge delay, which level 1 does not have, so its phase margin reads lower.
    // That delay grows with gate capacitance, which is largest in 28 nm; against the PTM models it is within a few degrees.
    let squeezed = 0, worstOver = 0, worstLow = 0;
    for (const topo of ["miller", "folded", "telescopic"]) for (const node of ["sky130", "gf180", "n65", "n28"]) for (const deviceModel of ["sq", "ekv"]) for (const [l, l2] of [[0.5, 0.5], [1, 1], [0.3, 0.8]]) for (const rz of topo === "miller" ? [0, 1.1, 3, 6] : [1.1]) {
      const s = ctx.icSkyOtaPreset();
      ctx.icApplyNode(s, node); Object.assign(s.ota, {topo, l1: l, l2, rz, parasitics: false}); s.deviceModel = deviceModel;
      // Level 1 keeps its output resistance up to saturation, so the loss near saturation (edge) is left out of this comparison.
      const preset = ctx.icNodePresets[node], {edge, near} = preset; preset.edge = preset.near = 0;
      // ngspice 42 runs no point of a decade sweep that ends where it starts, and the previous result is read in its place.
      const still = /^\s*\.?ac dec \S+ (\S+) \1\s*$/m.exec(ctx.icOtaStbDeck(s)); if (still) throw new Error("a decade sweep that ends where it starts: " + still[0]);
      const log = run(ctx.icOtaStbDeck(s)), tr = ctx.icParseTrace(fs.readFileSync(path.join(dir, "ic-stb.txt"), "utf8")), e = {...ctx.icEvaluateOta(s)};
      Object.assign(preset, {edge, near});
      const off = {gainDb: tr.rows[0][1] - e.gainDb, gbwPct: 100 * (tr.unity / 1e6 / e.gbwMhz - 1), pmDeg: tr.pm - e.pmDeg, powerPct: 100 * (ctx.icMeasuredPower(log) / e.powerUw - 1), swingV: ctx.icMeasuredSwing(log) - e.swingV, cmV: ctx.icMeasuredCm(log) - e.cmV};
      // Both leave mismatch out. The estimate may be cautious, but not much better than the simulator. Above 100 dB the numbers hang on cancellation.
      const rej = ctx.icMeasuredRejection(log), over = ["psrr", "cmrr"].map(k => e[k + "NomDb"] - rej[k]), low = ["psrr", "cmrr"].map(k => Math.min(100, rej[k]) - e[k + "NomDb"]);
      const triode = ctx.icParseOp(log).filter(d => Math.abs(d.vds) < Math.abs(d.vdsat)).map(d => d.name);
      if (e.headMargin < 0) { squeezed++; continue; } // already reported as a headroom failure
      worstOver = Math.max(worstOver, ...over); worstLow = Math.max(worstLow, ...low);
      if (!(Math.abs(off.gainDb) < 6 && Math.abs(off.gbwPct) < 15 && off.pmDeg > -6 && off.pmDeg < (deviceModel === "ekv" ? 18 : 7) && Math.abs(off.powerPct) < 6) || (deviceModel === "ekv" && !(off.swingV > -0.35 && off.swingV < 0.35 && off.cmV < 0.35 && off.cmV > -0.35 * e.cmV - 0.1)) || triode.length)
        throw new Error([topo, node, deviceModel, l, l2, rz, JSON.stringify(off), "triode: " + triode].join(" "));
      // Layout capacitance must move the simulated bandwidth and phase margin as far as it moves the estimate.
      const laid = {...s, ota: {...s.ota, parasitics: true}}; run(ctx.icOtaStbDeck(laid));
      const tl = ctx.icParseTrace(fs.readFileSync(path.join(dir, "ic-stb.txt"), "utf8")), el = ctx.icEvaluateOta(laid);
      const gbw = 100 * (tl.unity / tr.unity - el.gbwMhz / ctx.icEvaluateOta(s).gbwMhz), pm = tl.pm - tr.pm - (el.pmDeg - ctx.icEvaluateOta(s).pmDeg);
      if (!(Math.abs(gbw) < 4 && Math.abs(pm) < 4.5 && tl.unity < tr.unity)) throw new Error([topo, node, deviceModel, l, l2, rz, "layout shift differs by", gbw, "% GBW and", pm, "deg"].join(" "));
    }
    // Of the 144 designs, the fixed sizes leave some 28 nm ones without headroom at its realistic threshold.
    if (squeezed > 20) throw new Error("too few designs left to compare: " + squeezed + " lack headroom");
    console.log("  ok  " + squeezed + " fixed-size designs lack headroom and are reported as such");
    // Random sizes: any device the simulator finds out of saturation must already fail the headroom check.
    let seed = 7, starved = 0;
    const size = (a, b) => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return +(a * (b / a) ** ((seed + 0.5) / 2 ** 32)).toPrecision(3); };
    for (let i = 0; i < 90; i++) {
      const s = ctx.icSkyOtaPreset();
      ctx.icApplyNode(s, ["sky130", "gf180", "n65", "n28"][i % 4]); s.deviceModel = "sq";
      Object.assign(s.ota, {topo: ["miller", "folded", "telescopic"][i % 3], w1: size(2, 150), w2: size(2, 150), l1: size(0.15, 1.5), l2: size(0.15, 1.5), itail: size(20, 300), i2: size(20, 300)});
      const out = ctx.icParseOp(run(ctx.icOtaStbDeck(s))).filter(d => Math.abs(d.vds) < Math.abs(d.vdsat)).map(d => d.name), e = ctx.icEvaluateOta(s);
      if (out.length) starved++;
      if (out.length && e.headMargin >= 0) throw new Error("headroom missed " + out + ": " + e.headMargin + " V for " + JSON.stringify(s.ota));
    }
    if (starved < 5) throw new Error("the random designs no longer exercise the headroom check: " + starved);
    console.log("  ok  headroom estimate catches all " + starved + " of 90 random designs that leave saturation");
    if (worstOver > 9 || worstLow > 9) throw new Error("rejection estimates differ from ngspice: " + worstOver + " dB better, " + worstLow + " dB worse");
    console.log("  ok  rejection estimates, without mismatch, are at most " + worstOver.toFixed(1) + " dB better and " + worstLow.toFixed(1) + " dB worse than ngspice");
    console.log("  ok  Miller, folded and telescopic estimates agree with ngspice on four processes, and so does the effect of layout capacitance");
  ' "$OUT" "$ROOT"
else
  echo "  skip ngspice (not installed)"
fi

if command -v verilator >/dev/null 2>&1; then
  for sv in "$OUT"/dsp_*.sv "$OUT"/cpu_rv32i_core.sv; do
    verilator --lint-only -Wno-DECLFILENAME -Wno-WIDTHEXPAND -Wno-WIDTHTRUNC -Wno-UNUSEDPARAM -Wno-UNUSEDSIGNAL -Wno-BLKSEQ "$sv"
    echo "  ok  verilator --lint-only $(basename "$sv")"
  done
else
  echo "  skip verilator (not installed)"
fi

# Layout sign-off: Magic draws the OTA input pair from the SKY130 device generators and runs DRC, Netgen compares its
# extraction with the exported schematic, and ngspice simulates the OTA with the extracted pair (scripts/layout-flow.cjs).
# Needs magic, netgen, ngspice and the SKY130 PDK (PDK_ROOT, or a ciel/volare copy).
if command -v magic >/dev/null 2>&1 && command -v netgen >/dev/null 2>&1 && command -v ngspice >/dev/null 2>&1 &&
   node -e 'process.exit(require("./scripts/layout-flow.cjs").findSky130() ? 0 : 1)'; then
  for pat in ABBA ABAB; do
    node scripts/layout-flow.cjs --node sky130 --pattern "$pat" --out "$OUT/layout-$pat" --require > "$OUT/layout-$pat.txt" ||
      { cat "$OUT/layout-$pat.txt"; echo "FAIL layout sign-off $pat"; exit 1; }
    awk -v p="$pat" '/^pass +(Magic|Netgen|Extracted)/ { sub(/^pass +/, ""); print "  ok  " p " " $0 }
      /^ +Extracted layout/ { sub(/^ +Extracted layout +/, ""); print "  ok  " p " post-layout OTA (SKY130 tt): " $0 }
      /^ +(Worst phase margin|Layout breaks)/ { sub(/^ +/, ""); print "  ok  " p " " $0 }' "$OUT/layout-$pat.txt"
  done
else
  echo "  skip layout DRC, LVS and post-layout simulation (needs magic, netgen, ngspice and the SKY130 PDK)"
fi

if command -v cc >/dev/null 2>&1; then
  for stem in dsp-fir dsp-fir-wrap dsp-fir-ties; do
    cc -std=c99 -Wall -Wextra -Werror -o "$OUT/$stem" "$OUT/$stem.c" "$OUT/$stem-test.c"
    "$OUT/$stem"
  done
  for variant in up down cic all wrap wide bypass; do
    directory="$OUT/pipeline-$variant"
    cc -std=c99 -pedantic-errors -Wall -Wextra -Werror -o "$directory/test" \
      "$directory/dsp-pipeline.c" "$directory/dsp-pipeline-test.c"
    echo "  generated C pipeline $variant"
    "$directory/test"
  done
  directory="$OUT/pipeline-up"
  cc -std=c99 -O2 -pedantic-errors -Wall -Wextra -Werror '-DDSP_BENCH_FLAGS="-O2"' \
    -o "$directory/bench" "$directory/dsp-pipeline.c" "$directory/dsp-pipeline-bench.c"
  "$directory/bench" > "$directory/benchmark.json"
  node -e '
    const result = require(process.argv[1]);
    if (result.format !== "DSP-C99-BENCH-1" || result.targetKind !== "host" || result.timerUnit !== "ns" ||
        result.verified !== true || result.blockSamples !== 128 || result.observedMinOutput !== 139 ||
        result.observedMaxOutput !== 140 || result.outputCapacity !== 141 ||
        result.consumed !== result.patternBlocks*result.repeats*128 || result.maxTicks < result.p99Ticks)
      throw Error("Invalid 44.1 to 48 kHz benchmark result");
    console.log("  ok  generated C pipeline benchmark verifies output and emits a timed report");
  ' "$directory/benchmark.json"
else
  echo "  skip generated C DSP regressions (requires cc)"
fi

if command -v iverilog >/dev/null 2>&1 && command -v vvp >/dev/null 2>&1; then
  iverilog -g2012 -s fir_tb -o "$OUT/tb_fir.vvp" "$OUT/dsp_fir.sv" "$OUT/tb_fir.sv"
  vvp "$OUT/tb_fir.vvp"
  iverilog -g2012 -s pipeline_tb -o "$OUT/tb_pipeline.vvp" "$OUT/dsp_pipeline.sv" "$OUT/tb_pipeline.sv"
  vvp "$OUT/tb_pipeline.vvp"
  iverilog -g2012 -s pipeline_tb -o "$OUT/tb_pipeline_alias.vvp" "$OUT/dsp_pipeline.sv" "$OUT/tb_pipeline_alias.sv"
  vvp "$OUT/tb_pipeline_alias.vvp"
  iverilog -g2012 -s fir_tb -o "$OUT/tb_fir_ties.vvp" "$OUT/fir-ties.sv" "$OUT/tb_fir_ties.sv"
  vvp "$OUT/tb_fir_ties.vvp"
  iverilog -g2012 -s pipeline_tb -o "$OUT/tb_iir_cycle.vvp" "$OUT/iir-cycle.sv" "$OUT/tb_iir_cycle.sv"
  vvp "$OUT/tb_iir_cycle.vvp"
  iverilog -g2012 -s pipeline_tb -o "$OUT/tb_cic_phase.vvp" "$OUT/cic-phase.sv" "$OUT/tb_cic_phase.sv"
  vvp "$OUT/tb_cic_phase.vvp"
  iverilog -g2012 -s pipeline_tb -o "$OUT/tb_pipeline_wrap.vvp" "$OUT/pipeline_wrap.sv" "$OUT/tb_pipeline_wrap.sv"
  vvp "$OUT/tb_pipeline_wrap.vvp"
  cat >"$OUT/tb_nco.sv" <<'EOF'
module tb;
  reg clk=0, rst_n=0, en=1;
  wire signed [15:0] sin_out;
  nco_dds dut(.clk(clk),.rst_n(rst_n),.en(en),.sin_out(sin_out));
  always #5 clk = ~clk;
  integer max_v = 0, min_v = 0, i;
  initial begin
    #12 rst_n = 1;
    for (i = 0; i < 20; i = i + 1) begin
      @(posedge clk); #1;
      if (sin_out > max_v) max_v = sin_out;
      if (sin_out < min_v) min_v = sin_out;
    end
    if (max_v < 20000 || min_v > -20000) begin $display("FAIL NCO max=%0d min=%0d", max_v, min_v); $fatal(1); end
    $display("PASS NCO max=%0d min=%0d", max_v, min_v);
    $finish;
  end
endmodule
EOF
  iverilog -g2012 -o "$OUT/tb_nco.vvp" "$OUT/dsp_nco.sv" "$OUT/tb_nco.sv"
  vvp "$OUT/tb_nco.vvp" | grep -q "PASS NCO"
  echo "  ok  iverilog functional sim dsp_nco.sv"
  cat >"$OUT/tb_ddc.sv" <<'EOF'
module tb;
  reg clk=0, rst_n=0, valid_in=1;
  reg signed [15:0] x_in=16'sd16384, lo_cos=16'sd16384, lo_sin=16'sd16384;
  wire valid_out;
  wire signed [15:0] i_out, q_out;
  ddc_iq_mixer dut(.clk(clk),.rst_n(rst_n),.valid_in(valid_in),.x_in(x_in),.lo_cos(lo_cos),.lo_sin(lo_sin),.valid_out(valid_out),.i_out(i_out),.q_out(q_out));
  always #5 clk = ~clk;
  initial begin
    #12 rst_n = 1;
    repeat (4) @(posedge clk);
    #1;
    if (!valid_out || i_out < 7000 || i_out > 9000 || q_out > -7000 || q_out < -9000) begin
      $display("FAIL DDC valid=%0d i=%0d q=%0d", valid_out, i_out, q_out); $fatal(1);
    end
    $display("PASS DDC i=%0d q=%0d", i_out, q_out);
    $finish;
  end
endmodule
EOF
  iverilog -g2012 -o "$OUT/tb_ddc.vvp" "$OUT/dsp_ddc.sv" "$OUT/tb_ddc.sv"
  vvp "$OUT/tb_ddc.vvp" | grep -q "PASS DDC"
  echo "  ok  iverilog functional sim dsp_ddc.sv"
  iverilog -g2012 -o "$OUT/tb_rv32i.vvp" "$OUT/cpu_rv32i_core.sv" "$OUT/cpu_tb_rv32i.sv"
  vvp "$OUT/tb_rv32i.vvp" | grep -q "PASS RV32I x3=55 dmem0=55"
  echo "  ok  iverilog functional sim cpu_rv32i_core.sv (sum 1..10 = 55)"
  node "$ROOT/scripts/test-cpu.cjs" "$OUT"
  node "$ROOT/scripts/test-gpu.cjs" "$OUT" | tail -1
else
  echo "  skip iverilog (not installed)"
fi

echo "verify-exports.sh: OK"
