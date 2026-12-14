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
    const aaf = StudioExport.buildFromDspAaf({ fs: 48000, fir: { fp: 6000 } });
    const conn = StudioParts.connect(aaf);
    return {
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
      "ic_ota_step.cir": icOtaStepDeck(icSkyOtaPreset()),
      "ic_ota_pvt.cir": icPvtSpiceTb(icSkyOtaPreset(), "ota"),
      "ic_ota.sch": icXschemExport(icSkyOtaPreset(), "ota", false),
      "ic_ota_pdk.sch": icXschemExport(icSkyOtaPreset(), "ota", true),
      "ic_matched_pair.tcl": icMagicExport(icSkyOtaPreset(), "ABBA"),
      ...Object.fromEntries(["folded","telescope","mirror","cmos","ldo","sram","comparator","bandgap","flop","lc"].map(k =>
        [`ic_study_${k}_mos.cir`, icStudyDeck(k, icStudies[k][4], icStudies[k][7], icSkyOtaPreset(), "mos")])),
      "dsp_fir.sv": dspExportCode(dspState, "sv_rtl"),
      "dsp_iir.sv": dspExportCode(dspState, "sv_iir"),
      "dsp_cic.sv": dspExportCode(dspState, "sv_cic"),
      "dsp_nco.sv": dspExportCode(dspState, "sv_dds"),
      "dsp_ddc.sv": dspExportCode(dspState, "sv_ddc"),
      "dsp.sdc": dspExportCode(dspState, "sdc")
    };
  });
  await browser.close();
  for (const [k, v] of Object.entries(files)) {
    if (!v || !v.trim()) throw new Error("Empty export: " + k);
    fs.writeFileSync(path.join(out, k), v, "utf8");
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
  console.log("  ok  extracted", Object.keys(files).length, "external-tool artifacts");
})().catch(e => { console.error(e); process.exit(1); });
' "$OUT" "$ROOT"

if command -v python3 >/dev/null 2>&1; then
  python3 -m py_compile "$OUT/circuit_verify.py" "$OUT/ant_openems.py"
  echo "  ok  python3 -m py_compile circuit_verify.py ant_openems.py"
fi

if command -v ngspice >/dev/null 2>&1; then
  ngspice -b "$OUT/circuit.cir" >/dev/null
  echo "  ok  ngspice -b circuit.cir"
  for cir in "$OUT"/ic_ota_*.cir "$OUT"/ic_study_*_mos.cir "$OUT"/ana_*.cir; do
    (cd "$OUT" && ngspice -b "$(basename "$cir")" >/dev/null 2>&1)
    echo "  ok  ngspice -b $(basename "$cir")"
  done
else
  echo "  skip ngspice (not installed)"
fi

if command -v verilator >/dev/null 2>&1; then
  for sv in "$OUT"/dsp_*.sv; do
    verilator --lint-only -Wno-DECLFILENAME -Wno-WIDTHEXPAND -Wno-WIDTHTRUNC -Wno-UNUSEDPARAM -Wno-UNUSEDSIGNAL -Wno-BLKSEQ "$sv"
    echo "  ok  verilator --lint-only $(basename "$sv")"
  done
else
  echo "  skip verilator (not installed)"
fi

echo "verify-exports.sh: OK"
