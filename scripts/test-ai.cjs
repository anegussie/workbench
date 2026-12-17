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
  check('ic-cli runs 45-corner PVT and Sensitivity Fix Advisor', pvt.margins.length === 7 && pvt.fixes.length >= 1);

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
    ds.length === 4 && ds.every(r => r.instruction && r.output?.ota && r.output?.margins?.length === 7));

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
    const verify=async tb=>{
      const res=await fetch('http://127.0.0.1:'+port+'/verify-sv',{
        method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({sv:'module demo; endmodule\n',tb})});
      return res.json();
    };
    const lint=await verify();
    check('lint alone cannot report RTL simulation success',
      !lint.ok&&lint.stages.simulation.status==='skipped'&&lint.benchSha256===null&&
      (h.verilator?['pass','warnings'].includes(lint.stages.lint.status):lint.stages.lint.status==='skipped'));
    if(h.iverilog){
      const bench=body=>'module tb; initial begin '+body+' $finish; end endmodule';
      const pass=await verify(bench('$display("PASS sheet");'));
      const fail=await verify(bench('$fatal(1,"Mismatch cycle 2");'));
      const incomplete=await verify(bench('$display("NO PASS HERE");'));
      check('Icarus reports explicit checks, failures and incomplete benches separately',
        pass.stages.simulation.status==='pass'&&pass.stages.simulation.version&&
        !fail.ok&&fail.stages.simulation.status==='fail'&&fail.stages.simulation.log.includes('Mismatch cycle 2')&&
        !incomplete.ok&&incomplete.stages.simulation.status==='fail'&&
        pass.rtlSha256===fail.rtlSha256&&pass.benchSha256!==fail.benchSha256);
    }
  } finally {
    srv.close();
  }

  // 8. Local tool-calling agent dispatcher & multimodal PDF/image MIME resolver
  const tOut = executeTool('pcb_microstrip_z0', { w: 0.2, h: 0.1, er: 4.2 });
  check('local-agent exposes 15 tool defs and executes verified physics tools',
    TOOL_DEFS.length === 15 && tOut.z0Ohm > 40 && tOut.z0Ohm < 55 &&
    mimeFor('datasheet.pdf') === 'application/pdf' && mimeFor('sch.png') === 'image/png');

  // 9. PDK smoke calibration & folded/telescopic STB decks
  const { runPdkSmoke, toBsim4Deck, trimPdkLib } = require('./pdk-smoke.cjs');
  const pdkRes = runPdkSmoke({ node: 'sky130', topo: 'telescopic', ngspice: '/nonexistent' });
  const bsim = toBsim4Deck('.model nch nmos\n.model pch pmos\nM1 d g s 0 nch w=10u l=0.5u\n', 'sky130', '/pdk/sky130.lib.spice', 'tt');
  check('pdk-smoke evaluates telescopic OTA and rewrites BSIM4 subckt calls',
    pdkRes.ok === true && pdkRes.analytical.gainDb > 60 && bsim.includes('XM1 d g s 0 sky130_fd_pr__nfet_01v8 W=10 L=0.5'));
  check('pdk-smoke splits devices past 100 um and keeps an unfamiliar library whole',
    toBsim4Deck('M1 d g s 0 nch w=250u l=0.5u\n', 'sky130', '/pdk/sky130.lib.spice', 'tt').includes('W=83.3333 L=0.5 m=3') && trimPdkLib(bsim) === bsim);

  // Exercise the library boundary with synthetic wrappers, independent of
  // the user's foundry installation. These fixtures only test connectivity.
  const fs=require('node:fs'),os=require('node:os');
  const {loadIcRuntime}=require('./ic-cli.cjs');
  const {applyPdkToDeck,checkOta}=require('./ic-agent.cjs');
  {
    const { loadIcRuntime } = require('./ic-cli.cjs'), { optimizeContinuous, resizeFromSimulation } = require('./ic-opt.cjs');
    const ctx = loadIcRuntime(), s = ctx.icParseSpecPrompt('SKY130 Miller OTA 60 dB 40 MHz 60 deg 2 pF 400 uW', ctx.icDefaults()).state;
    const worstPm = ota => Math.min(...ctx.icCornerList(s).map(c => ctx.icEvaluateOta(ctx.icApplyCorner({ ...s, ota }, c)).pmDeg));
    s.ota = optimizeContinuous(ctx, s).ota;
    const was = worstPm(s.ota), { ota, aim } = resizeFromSimulation(ctx, s, [{ gainDb: 70, gbwMhz: 45, pmDeg: 56, powerUw: 300, swingV: 1, cmV: 1, minSatMv: 200 }]);
    check('sign-off repair adds the simulated phase margin miss and keeps the specs',
      worstPm(ota) >= was + 4 && ota.targetPm === 60 && Object.keys(aim).join() === 'targetPm');
  }
  const {runPvtSignoffAgent}=require('./ic-signoff-agent.cjs');
  const runtime=loadIcRuntime(),raw=runtime.icOtaStbDeck(runtime.icSkyOtaPreset());
  const good={gainDb:80,gbwMhz:100,pmDeg:75,powerUw:200,swingV:1,cmV:1,minSatMv:10};
  const limits={targetGain:60,targetGbw:50,targetPm:60,targetPower:210,targetSwing:.5,targetCm:.2};
  check('saturation, missing probes and measured power gate a pass',checkOta(good,limits).pass&&
    [{cmV:.1},{cmV:null},{swingV:.1},{swingV:null},{minSatMv:-1},{minSatMv:null},{powerUw:null},{powerUw:211},{pmDeg:null}].every(diff=>!checkOta({...good,...diff},limits).pass));
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'wb-models-'));
  let bin;
  try{bin=execFileSync('which',['ngspice'],{encoding:'utf8'}).trim();}catch{}
  try{
    for(const node of ['sky130','gf180']){
      const gf=node==='gf180', scale=gf?'':'*1u';
      const file=path.join(root,gf?'gf180mcuD/libs.tech/ngspice/sm141064.ngspice':'sky130A/libs.tech/ngspice/sky130.lib.spice');
      fs.mkdirSync(path.dirname(file),{recursive:true});
      const sections=[gf?'typical':'tt','ff','ss','fs','sf'];
      const text=sections.map((section,i)=>[
        '.lib '+section,'.model testn nmos (level=1 vto=0.45 kp='+(200+10*i)+'u lambda=0.05)',
        '.model testp pmos (level=1 vto=-0.45 kp=90u lambda=0.05)',
        ...['n','p'].flatMap(type=>[
          '.subckt '+(gf?type+'fet_03v3':'sky130_fd_pr__'+type+'fet_01v8')+' d g s b W=1 L=1',
          'mcore d g s b test'+type+' w={W'+scale+'} l={L'+scale+'}', '.ends']),
        '.endl '+section,''].join('\n')).join('');
      fs.writeFileSync(file,text);
      check(node+' selects the actual model section for each process corner',
        ['TT','FF','SS','FS','SF'].every((c,i)=>applyPdkToDeck(raw,node,root,c).includes('.lib "' +file+'" '+sections[i]+'\n')));
      assert.throws(()=>applyPdkToDeck(raw,node,root,'unknown'),/No verified/);
      if(bin){
        const r=runPvtSignoffAgent({node,ngspice:bin,pdkRoot:root,maxIter:1,spec:'Miller OTA 110 dB 400 MHz 80 deg 2 pF 400 uW'});
        check(node+' failed final iteration preserves simulated geometry and nested MOS probes',
          !r.allPass&&r.iterations===1&&r.history.length===1&&r.ota.w1===r.history[0].ota.w1&&
          r.corners.length===5&&r.corners.every((c,i)=>c.devices.length===7&&c.missingDevices.length===0&&c.powerUw>0&&
            c.provenance.section===sections[i]&&c.provenance.deckSha256.length===64&&c.provenance.librarySha256.length===64));
      }
    }
  }finally{fs.rmSync(root,{recursive:true,force:true});}

  console.log('------------------------------------------------------------');
  console.log(`${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
})().catch(err => { console.error(err); process.exit(1); });
