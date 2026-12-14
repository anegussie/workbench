#!/usr/bin/env node
// Fast regression suite for headless AI, CLI, MCP, synthesizer, co-designer, and diagnostics scripts.
// Usage: node scripts/test-ai.cjs
'use strict';

const assert = require('assert');
const { execFileSync } = require('child_process');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const { runCommand } = require('./ic-cli.cjs');
const { selectTopology } = require('./ic-review.cjs');
const { generateDataset } = require('./ic-dataset.cjs');
const { diagnoseHardwareLog } = require('./diagnose.cjs');
const { synthesizeCircuit } = require('./studio-ai.cjs');
const { codesignSystem } = require('./sys-agent.cjs');
const { runEval } = require('./llm-eval.cjs');
const { createBridgeServer } = require('./wb-bridge.cjs');
const { executeTool, TOOL_DEFS } = require('./local-agent.cjs');
const { mimeFor } = require('./pdf-to-ic.cjs');

let passed = 0, failed = 0;
function check(name, cond, detail = '') {
  if (cond) { passed++; console.log('  ok  ', name); }
  else { failed++; console.error('  FAIL', name, detail); }
}

(async () => {
  console.log('AI, CLI & MCP regression suite');

  // 1. Headless CLI & multi-domain physics
  const ev = runCommand('evaluate', { spec: 'SKY130 Miller OTA 60 dB 40 MHz 60 deg 2 pF 400 uW' });
  check('ic-cli evaluates SKY130 Miller OTA', ev.node === 'sky130' && ev.metrics.gainDb > 50 && ev.metrics.gbwMhz > 10);

  const pvt = runCommand('pvt', { spec: 'SKY130 Miller OTA 65 dB 40 MHz 60 deg 3 pF 350 uW' });
  check('ic-cli runs 45-corner PVT and Sensitivity Fix Advisor', pvt.margins.length === 5 && pvt.fixes.length >= 1);

  const opt = runCommand('optimize', { node: 'GF180', spec: 'GF180 Folded OTA 60 dB 35 MHz 60 deg 2 pF 900 uW', ota: { extra_llm_field: 'ignored' } });
  check('ic-opt optimizes 8 continuous variables across 45 corners (with node normalization)', opt.gap === 0 && opt.pareto.length >= 2);

  const cu = runCommand('element', { symbol: 'Cu' });
  const si = runCommand('silicon', { node: 'sky130' });
  const pcb = runCommand('pcb-z0', { w: 0.2, h: 0.1, er: 4.2 });
  const rf = runCommand('rf-patch', { fGhz: 2.45, er: 4.4, hMm: 1.6 });
  check('multi-domain CLI tools return accurate physics',
    cu.z === 29 && si.silicon.eg > 1.0 && si.interconnects.length === 4 &&
    pcb.z0Ohm > 40 && pcb.z0Ohm < 55 && rf.widthMm > 35 && rf.lengthMm > 27);

  // 2. Topology critic & dataset generator
  const rev = selectTopology({ spec: '28 nm OTA 50 dB 100 MHz 60 deg 1 pF 250 uW' });
  check('ic-review ranks topologies and flags 28 nm telescopic headroom',
    ['miller', 'folded'].includes(rev.recommended) && rev.warnings.some(w => /Telescopic/i.test(w)));

  const ds = generateDataset(4);
  check('ic-dataset generates valid grounded JSONL records',
    ds.length === 4 && ds.every(r => r.instruction && r.output?.ota && r.output?.margins?.length === 5));

  // 3. Unified log diagnostics
  const dNg = diagnoseHardwareLog({ kind: 'ngspice', text: 'doAnalyses: TRAN: Timestep too small; check node n_flt' });
  const dSta = diagnoseHardwareLog({ kind: 'sta', text: 'Startpoint: u1/Q\nEndpoint: u2/D\nPath Group: clk\nPath Type: max\n-0.15 slack (VIOLATED)\n' });
  const dRf = diagnoseHardwareLog({ kind: 'touchstone', text: '# GHz S RI R 50\n2.40 0.45 0.20\n2.45 0.10 0.0\n' });
  check('diagnose handles ngspice, OpenSTA, and Touchstone logs',
    dNg.issueCount === 2 && dSta.violations === 1 && !dRf.healthy && dRf.worstMatch.fGhz === 2.4);

  // 4. NL-to-Schematic synthesizer & Cross-domain co-designer
  const syn = synthesizeCircuit('2nd-order Sallen-Key low-pass filter at 10 kHz');
  check('studio-ai synthesizes ERC-clean Sallen-Key LPF with SPICE and KiCad',
    syn.ercFaults.length === 0 && syn.verified.dcOutV === 1 && syn.spice.includes('.ac') && syn.kicadSchPreview.includes('kicad_sch'));

  const sys = codesignSystem('12-bit 48 kS/s sensor node, 6 kHz AAF, 50 ohm FR-4, 2.45 GHz patch');
  check('sys-agent co-designs all 5 domains with allChecksPass',
    sys.allChecksPass && sys.checks.length === 5 && Math.abs(sys.pcbTrace.z0Ohm - 50) < 0.5);

  // 5. LLM eval harness (dry-run baseline)
  const evalRes = await runEval({ dryRun: true, limit: 3 });
  check('llm-eval dry-run baseline achieves 100% valid JSON and Pass@1',
    evalRes.jsonValidRatePct === 100 && evalRes.passAt1Pct === 100);

  // 6. MCP stdio server (initialize + tools/list + tools/call)
  const mcpReq = [
    JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }),
    JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' }),
    JSON.stringify({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'codesign_system', arguments: { spec: '12-bit 48 kS/s sensor node, 6 kHz AAF, 50 ohm FR-4, 2.45 GHz patch' } } })
  ].join('\n') + '\n';
  const mcpOut = execFileSync(process.execPath, [path.join(ROOT, 'scripts', 'ic-mcp.cjs')], { input: mcpReq, encoding: 'utf8' })
    .trim().split('\n').map(l => JSON.parse(l));
  check('ic-mcp serves initialize, all 16 tools, and codesign_system call',
    mcpOut.length === 3 && mcpOut[1].result.tools.length === 16 && JSON.parse(mcpOut[2].result.content[0].text).allChecksPass === true);

  // 7. Loopback local-EDA bridge (/health and /codesign)
  const srv = createBridgeServer({});
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  try {
    const port = srv.address().port;
    const h = await (await fetch(`http://127.0.0.1:${port}/health`)).json();
    const cs = await (await fetch(`http://127.0.0.1:${port}/codesign`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ spec: '12-bit 48 kS/s sensor node, 6 kHz AAF, 50 ohm FR-4, 2.45 GHz patch' })
    })).json();
    check('wb-bridge serves loopback /health and /codesign', h.ok === true && cs.allChecksPass === true);
  } finally {
    srv.close();
  }

  // 8. Local tool-calling agent dispatcher & multimodal PDF/image MIME resolver
  const tOut = executeTool('pcb_microstrip_z0', { w: 0.2, h: 0.1, er: 4.2 });
  check('local-agent exposes 15 tool defs and executes verified physics tools',
    TOOL_DEFS.length === 15 && tOut.z0Ohm > 40 && tOut.z0Ohm < 55 &&
    mimeFor('datasheet.pdf') === 'application/pdf' && mimeFor('sch.png') === 'image/png');

  // 9. PDK smoke calibration & folded/telescopic STB decks
  const { runPdkSmoke, toBsim4Deck } = require('./pdk-smoke.cjs');
  const pdkRes = runPdkSmoke({ node: 'sky130', topo: 'telescopic', ngspice: '/nonexistent' });
  const bsim = toBsim4Deck('.model nch nmos\n.model pch pmos\nM1 d g s 0 nch w=10u l=0.5u\n', 'sky130', '/pdk/sky130.lib.spice', 'tt');
  check('pdk-smoke evaluates telescopic OTA and rewrites BSIM4 subckt calls',
    pdkRes.ok === true && pdkRes.analytical.gainDb > 60 && bsim.includes('XM1 d g s 0 sky130_fd_pr__nfet_01v8 W=10 L=0.5'));

  console.log('------------------------------------------------------------');
  console.log(`${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
})().catch(err => { console.error(err); process.exit(1); });
