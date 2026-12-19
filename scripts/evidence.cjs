// What each tool result rests on, said the same way everywhere: is it an estimate, a simplified simulation or a
// foundry-model simulation, and how many PVT corners does it cover. An AI that repeats a number should repeat this too.
'use strict';

const PVT45 = '45 PVT corners (5 processes x 3 supplies x 3 temperatures)';
const label = (source, corners, says) => ({ source, corners, says });

// A simulation's label comes from the models ngspice actually loaded, and the corners it actually ran.
function simulated(model, corners) {
  const where = corners === 1 ? 'at the nominal corner only' : corners === 45 ? 'over all ' + PVT45 : `over ${corners} of the 45 PVT corners (the extremes)`;
  return model === 'PDK'
    ? label('foundry-model simulation', corners, `Simulated in ngspice with the foundry BSIM4 models ${where}.`)
    : label('simplified simulation', corners, `Simulated in ngspice with simplified level 1 transistor models, not foundry models, ${where}.`);
}

const NOT_SIMULATED = 'ngspice was not found, so nothing was simulated.';

const EVIDENCE = {
  evaluate_ota: () => label('estimate', 1, 'Estimated with the workbench equations at the nominal corner only. Not simulated.'),
  run_pvt_45: () => label('estimate', 45, `Estimated with the workbench equations over ${PVT45}. Not simulated.`),
  optimize_ota: () => label('estimate', 45, `Estimated with the workbench equations over ${PVT45}, offset at the nominal corner. Not simulated.`),
  explain_design: () => label('estimate', 45, `Causes and fixes from the workbench equations over ${PVT45}, offset at the nominal corner. Not simulated.`),
  run_monte_carlo: (a, r) => label('estimate', 1, `Estimated with the workbench equations over ${r.trials} random trials of process spread and mismatch. Not simulated.`),
  export_spice: () => label('not run', 0, 'A netlist, schematic or layout script only. Nothing was simulated or checked.'),
  parse_simulator_output: () => label('your file', 0, 'Read from the text you gave. The workbench did not produce or check these numbers.'),
  closed_loop_simulate_and_size: (a, r) => r.mode === 'closed-loop-ngspice'
    ? simulated(r.finalSimulated?.provenance?.model, 1)
    : label('estimate', 45, `${NOT_SIMULATED} Estimated with the workbench equations over ${PVT45}.`),
  run_ngspice_pvt_signoff: (a, r) => r.mode === 'ngspice-pvt-signoff'
    ? simulated(r.model, r.coverage)
    : label('estimate', 45, `${NOT_SIMULATED} Estimated with the workbench equations over ${PVT45}.`),
  select_topology: () => label('estimate', 45, `Estimated with the workbench equations over ${PVT45}. Not simulated.`),
  lookup_element: () => label('reference data', 0, 'Handbook values from the built-in element table.'),
  silicon_and_interconnects: () => label('formula', 0, 'Textbook formulas for silicon and thin-film metals. Not measured or simulated.'),
  pcb_microstrip_z0: () => label('formula', 0, 'Closed-form microstrip formula. Not a field-solver result.'),
  rf_patch_antenna: () => label('formula', 0, 'Closed-form patch antenna formula. Not an EM simulation.'),
  diagnose_hardware_log: () => label('pattern match', 0, 'Matched against known error patterns. A likely cause, not a certainty.'),
  synthesize_circuit: () => label('simplified simulation', 1, 'Solved with the Schematic Studio circuit solver using ideal parts at one operating point. Not a foundry-model simulation.'),
  codesign_system: () => label('estimate', 45, `Estimated with formulas, the amplifier over ${PVT45}. Nothing was simulated.`),
  // The dashboard's own line for this core: synthesized before placement at the typical corner, or an estimate.
  evaluate_cpu: a => {
    const { cpu } = require('./cpu-cli.cjs'), proof = cpu.cpuEvidence(require('./cpu-tools.cjs').cpuState(a));
    return label(proof.source === 'synthesized' ? 'synthesis before placement' : 'estimate', 1, proof.says);
  },
  simulate_cpu_program: () => label('cycle simulation', 0, 'Counted cycle by cycle on the workbench pipeline simulator, the same pipeline as the generated RTL (checked against it in Icarus by the test suite), with cache waits from the cache model and no overlap between misses. Not a timing simulation and not a benchmark run.'),
  // The dashboard's own line: on SKY130 and GF180 the clock is the synthesized lane before placement; the rest is an estimate.
  evaluate_gpu: a => {
    const proof = require('./gpu-tools.cjs').gpuEvidenceOf(a);
    return label(proof.source === 'synthesized' ? 'synthesis before placement' : 'estimate', 1, proof.says);
  },
  // Labeled by the weakest clock among the designs returned.
  optimize_gpu: (a, r) => {
    const all = [...r.designs, ...(r.closest ? [r.closest] : [])], d = all.find(x => x.clock.source === 'estimate') || all[0];
    const proof = require('./gpu-tools.cjs').gpuEvidenceOf(d.design);
    return label(proof.source === 'synthesized' ? 'synthesis before placement' : 'estimate', 1, proof.says + ' Found by a search, so a better design may exist.');
  },
  simulate_gpu_kernel: () => label('cycle simulation', 0, 'Counted cycle by cycle on a model of one compute unit\'s warp scheduler with the kernel\'s instruction mix, L2 hit rate and bandwidth share. Not the RTL, and it leaves out bank conflicts, the instruction cache and caches other than the L2.'),
  compare_op_amps: () => label('estimate', 1, 'Estimated with the Analog page\'s equations and datasheet values: limits for offset, drift and bias current where the datasheet gives them, typical values for the rest. Single-pole op-amps, ideal parts. Not simulated.'),
  evaluate_analog: () => label('estimate', 1, 'Estimated with the Analog page\'s equations at nominal values, with ideal parts and single-pole op-amps. Not simulated.'),
  synthesize_cpu: (a, r) => r.synthesized
    ? label('synthesis before placement', 1, `Yosys + OpenSTA on ${r.library}, at one target clock, before placement. Placement and wiring slow a real layout further. Not signed off.`)
    : label('not run', 0, 'Nothing was synthesized: ' + r.error)
};

// The label goes first, so it survives when a long result is shortened. A list result is kept whole under "result".
function withEvidence(tool, args, result) {
  const make = EVIDENCE[tool];
  if (!make || result === null || typeof result !== 'object') return result;
  const evidence = make(args || {}, result), ota = result.ota || result.candidates?.[0]?.ota;
  // An amplifier number says whether layout was counted, since it moves bandwidth and phase margin by 10% or more.
  if (typeof ota?.parasitics === 'boolean' && /estimate|simulation/.test(evidence.source)) evidence.says += ota.parasitics
    ? ' Includes estimated layout capacitance (junctions and wiring), not an extracted layout.' : ' Layout capacitance is left out.';
  if (['closed-loop-ngspice', 'ngspice-pvt-signoff'].includes(result.mode)) evidence.says += ' PSRR and CMRR add an estimated 3-sigma mismatch to the simulated value.';
  return Array.isArray(result) ? { evidence, result } : { evidence, ...result };
}

const CLI_TOOLS = { evaluate: 'evaluate_ota', pvt: 'run_pvt_45', optimize: 'optimize_ota', explain: 'explain_design', mc: 'run_monte_carlo', spice: 'export_spice',
  element: 'lookup_element', silicon: 'silicon_and_interconnects', 'pcb-z0': 'pcb_microstrip_z0', 'rf-patch': 'rf_patch_antenna' };

module.exports = { withEvidence, CLI_TOOLS, EVIDENCE };
