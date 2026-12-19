#!/usr/bin/env node
// The agent behind the app's Assistant panel: local-agent.cjs with the open design as context, reported step by step.
// The bridge starts it as its own process, so a long tool never blocks the bridge and Stop ends it at once.
// Reads one JSON request on stdin, {prompt, history, design: {kind, args}, url, model, key, effort}, and writes one JSON
// event per line: call, result (with designs the page can preview), then done or error.
'use strict';

const { runLocalAgent } = require('./local-agent.cjs');
const { cpuState } = require('./cpu-tools.cjs');
const { gpuState } = require('./gpu-tools.cjs');
const { analogState, flat, nameOfField, ana, FIELDS, BLOCKS } = require('./analog-tools.cjs');

const SIZES = ['topo', 'w1', 'l1', 'w2', 'l2', 'itail', 'i2', 'cc', 'rz'];
const CPU_FIELDS = ['node', 'isa', 'stages', 'forwarding', 'bpred', 'targetMhz', 'icacheKb', 'dcacheKb', 'ways', 'lineBytes', 'missPenalty', 'adder', 'shifter', 'multiplier', 'replacement'];
const GPU_FIELDS = ['node', 'cus', 'lanes', 'maxWarps', 'regKb', 'smemKb', 'l2Kb', 'mem', 'channels', 'targetMhz', 'fmaDepth', 'matrix', 'kernel', 'policy'];
const KIND = { evaluate_cpu: 'cpu', simulate_cpu_program: 'cpu', synthesize_cpu: 'cpu', evaluate_gpu: 'gpu', simulate_gpu_kernel: 'gpu', optimize_gpu: 'gpu',
  evaluate_analog: 'ana', compare_op_amps: 'ana', evaluate_ota: 'ic', run_pvt_45: 'ic', explain_design: 'ic', run_monte_carlo: 'ic', optimize_ota: 'ic', closed_loop_simulate_and_size: 'ic', run_ngspice_pvt_signoff: 'ic' };
const SIZED = ['evaluate_ota', 'run_pvt_45', 'explain_design', 'run_monte_carlo'];
const pick = (o, keys) => Object.fromEntries(keys.filter(k => o[k] !== undefined).map(k => [k, o[k]]));

// What a call left out comes from the open design, never from a tool default: otherwise the answer describes another chip.
// Returns the arguments to run and the names filled in.
function fillFromDesign(tool, args, design) {
  // A program path is the bridge owner's to choose, not a model's.
  const { ngspice, ...given } = args;
  if (!design || KIND[tool] !== design.kind || given.preset !== undefined) return { args: given, filled: [] };
  if (design.kind === 'ana') {
    // Block by block: a call that changes one value of a block keeps the block's other values.
    const keys = Object.keys(design.args).filter(k => k !== 'block' && (FIELDS[k] || given[k] === undefined));
    // A newly named op-amp brings its own values, and a value given by hand is no longer the open part's.
    const kept = k => { const driven = ana.opAmpFields[k], open = { ...design.args[k] };
      if (driven && given[k]?.part) for (const f of driven) if (ana.opAmps[given[k].part]?.[f] != null) delete open[f];
      if (driven && given[k] && !given[k].part && driven.some(f => given[k][f] !== undefined && given[k][f] !== open[f])) open.part = '';
      return open; };
    const args = { ...given, ...Object.fromEntries(keys.map(k => [k, FIELDS[k] ? { ...kept(k), ...given[k] } : design.args[k]])) };
    return { args, filled: keys };
  }
  let add = {};
  if (design.kind !== 'ic') {
    add = { ...design.args };
    // A setting passed to the search stays fixed, so it gets only the workload and the limits.
    if (tool === 'optimize_gpu') add = pick(add, ['node', 'kernel', 'launch', 'limits', 'matrix', 'policy', ...(given.anyMemory ? [] : ['mem'])]);
    // A launch belongs to one kernel.
    if (given.kernel !== undefined && given.kernel !== design.args.kernel) delete add.launch;
  } else if (given.ota === undefined && (SIZED.includes(tool) || given.spec === undefined)) {
    // With a spec in the call its limits count, so only the sizes are the design's.
    add = { ota: given.spec === undefined ? design.args.ota : pick(design.args.ota, SIZES), ...(given.spec === undefined && design.args.node ? { node: design.args.node } : {}) };
  }
  const filled = Object.keys(add).filter(k => given[k] === undefined);
  return { args: { ...pick(add, filled), ...given }, filled };
}

function otaNode(args) {
  const m = /sky130|gf180|\b65 ?nm|\bn65\b|\b28 ?nm|\bn28\b/i.exec(args.node || args.spec || '');
  return m ? { s: 'sky130', g: 'gf180', 6: 'n65', 2: 'n28' }[m[0].toLowerCase().replace(/^n/, '')[0]] : '';
}
// Designs in a result that the page can show beside the open one.
function proposalsOf(tool, args, result, design) {
  if (!result || result.error) return [];
  if (tool === 'optimize_gpu') return [...(result.designs || []), ...(result.closest ? [result.closest] : [])].slice(0, 4)
    .map(d => ({ kind: 'gpu', label: d.best ? d.best.join(', ') : 'Closest design', fields: pick(d.design, GPU_FIELDS) }));
  if (tool === 'evaluate_gpu') return [{ kind: 'gpu', label: 'Design the assistant evaluated', fields: pick(gpuState(args), GPU_FIELDS) }];
  if (tool === 'evaluate_cpu') return [{ kind: 'cpu', label: 'Core the assistant evaluated', fields: pick(cpuState(args), CPU_FIELDS) }];
  if (tool === 'evaluate_analog') {
    // Only what differs from the open design, so applying one change never takes back another.
    const open = design?.kind === 'ana' ? flat(analogState(design.args)) : flat(analogState()), now = flat(analogState(args));
    const fields = pick(now, Object.keys(now).filter(k => now[k] !== open[k]));
    return Object.keys(fields).length ? [{ kind: 'ana', label: 'Change the assistant checked', fields, names: Object.fromEntries(Object.keys(fields).map(k => [k, nameOfField(k)])) }] : [];
  }
  const ota = tool === 'explain_design' ? result.afterFixPath?.ota : ['optimize_ota', 'closed_loop_simulate_and_size', 'run_ngspice_pvt_signoff'].includes(tool) ? result.ota : null;
  const fixed = tool === 'explain_design', missed = fixed ? result.afterFixPath?.stillMissed?.length > 0 : result.gap > 0 || (result.margins || []).some(m => m.meets === false);
  return ota ? [{ kind: 'ic', slot: fixed ? 'fixes' : 'sized', label: (fixed ? 'Sizes after the suggested fixes' : missed ? 'Closest sizes found' : 'Sizes the assistant found') + (missed ? ', limits still missed' : ''), node: otaNode(args), load: ota.cl, fields: pick(ota, SIZES) }] : [];
}

// The panel is narrow, and a local model takes seconds for every line it writes.
const PANEL = 'Your answer is read in a narrow side panel. Start with the verdict in one or two sentences, then give the cause and the next step, in 120 words or fewer, with at most one table of up to 4 columns. ' +
  'In it list only the limits that miss or are closest to missing, and say in words that the others are met. Say once whether the numbers are estimated or simulated, and over how many corners. Leave out the json block: the page shows the sizes.';
function contextOf(design) {
  if (!design) return PANEL;
  const name = { ic: 'OTA on the IC page', cpu: 'RISC-V core on the CPU page', gpu: 'GPU on the GPU page', ana: 'board analog design on the Analog page' }[design.kind];
  // One block of the analog design is on screen: its values are enough to talk about it, and a call still gets them all.
  const block = design.kind === 'ana' && BLOCKS.includes(design.args.block) && design.args.block, shown = block ? { block, [block]: design.args[block], ...(block === 'chain' ? { stages: design.args.stages } : {}) } : design.args;
  return `The user has this design open, the ${name}, given as tool arguments: ${JSON.stringify(shown)}. "It", "this" and "my design" mean this one. ` +
    'Arguments you leave out are filled from it, and the result lists them in filledFromOpenDesign. You cannot change the design: the page shows the user each design you evaluate or find, to preview and apply. ' + PANEL;
}

async function runAssistant(req, emit) {
  const design = req.design && ['ic', 'cpu', 'gpu', 'ana'].includes(req.design.kind) && req.design.args ? req.design : null;
  const history = (Array.isArray(req.history) ? req.history : []).filter(m => ['user', 'assistant'].includes(m?.role) && typeof m.content === 'string').slice(-6);
  const r = await runLocalAgent({ url: req.url, model: req.model, key: req.key, effort: req.effort, maxTurns: 8, prompt: String(req.prompt || ''), history, context: contextOf(design),
    open: design && { ic: 'amplifier', cpu: 'cpu', gpu: 'gpu', ana: 'analog' }[design.kind],
    prepare: (tool, args) => fillFromDesign(tool, args, design),
    onCall: (tool, args) => emit({ type: 'call', tool, args }),
    onResult: (tool, args, out) => emit({ type: 'result', tool, ok: !out?.error, ...(out?.error ? { error: out.error } : {}), evidence: out?.evidence?.says || '', proposals: proposalsOf(tool, args, out, design) }) });
  emit({ type: 'done', model: r.model, reply: r.reply || 'The model stopped without an answer. Ask again, or ask something narrower.' });
}

if (require.main === module) {
  const emit = e => process.stdout.write(JSON.stringify(e) + '\n');
  let text = '';
  process.stdin.setEncoding('utf8').on('data', d => { text += d; }).on('end', () => {
    Promise.resolve().then(() => runAssistant(JSON.parse(text), emit)).catch(e => { emit({ type: 'error', message: e.cause?.code === 'ECONNREFUSED' ? 'No model server answered at that address. Start it and try again.' : e.message }); });
  });
}
module.exports = { runAssistant, fillFromDesign, proposalsOf };
