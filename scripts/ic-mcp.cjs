#!/usr/bin/env node
// Local Model Context Protocol (MCP) stdio server exposing verified IC Design Workbench tools.
// Usage: node scripts/ic-mcp.cjs
'use strict';

const readline = require('readline');
const { runCommand } = require('./ic-cli.cjs');
const { closedLoopDesign } = require('./ic-agent.cjs');
const { runPvtSignoffAgent } = require('./ic-signoff-agent.cjs');
const { selectTopology } = require('./ic-review.cjs');
const { diagnoseHardwareLog } = require('./diagnose.cjs');
const { synthesizeCircuit } = require('./studio-ai.cjs');
const { codesignSystem } = require('./sys-agent.cjs');

const TOOLS = [
  {
    name: 'evaluate_ota',
    description: 'Evaluate nominal OTA gain, GBW, phase margin, slew rate, power, offset, and noise.',
    inputSchema: { type: 'object', properties: { node: { type: 'string' }, spec: { type: 'string' }, ota: { type: 'object' } } }
  },
  {
    name: 'run_pvt_45',
    description: 'Evaluate 45 PVT corners (5 processes x 3 rails x 3 temperatures) and return worst-case margins and sensitivity fix suggestions.',
    inputSchema: { type: 'object', properties: { node: { type: 'string' }, spec: { type: 'string' }, ota: { type: 'object' } } }
  },
  {
    name: 'optimize_ota',
    description: 'Optimize OTA transistor sizing across 45 PVT corners and return best sizing, margins, and Power vs GBW Pareto front.',
    inputSchema: { type: 'object', properties: { node: { type: 'string' }, spec: { type: 'string' }, ota: { type: 'object' } } }
  },
  {
    name: 'run_monte_carlo',
    description: 'Run PVT + Pelgrom mismatch Monte Carlo yield analysis for the OTA.',
    inputSchema: { type: 'object', properties: { node: { type: 'string' }, spec: { type: 'string' }, trials: { type: 'number' } } }
  },
  {
    name: 'export_spice',
    description: 'Generate runnable ngspice (.cir), closed-loop STB, step settling, 45-corner PVT, Xschem (.sch), or Magic (.tcl) artifacts.',
    inputSchema: { type: 'object', properties: { node: { type: 'string' }, spec: { type: 'string' }, circuit: { type: 'string' }, pdk: { type: 'boolean' } } }
  },
  {
    name: 'parse_simulator_output',
    description: 'Parse ngspice traces (AC/noise/step/SRAM/bandgap), .op logs, 45-corner PVT logs, OpenSTA timing reports, Magic parasitics, or SPICE .model cards.',
    inputSchema: { type: 'object', required: ['kind', 'text'], properties: { kind: { type: 'string', enum: ['trace', 'op', 'pvt', 'sta', 'parasitics', 'model'] }, text: { type: 'string' } } }
  },
  {
    name: 'closed_loop_simulate_and_size',
    description: 'Run autonomous closed-loop OTA sizing with ngspice STB & step-settling verification (falls back to analytical 45-corner optimization if ngspice is unavailable).',
    inputSchema: { type: 'object', properties: { node: { type: 'string' }, spec: { type: 'string' }, ngspice: { type: 'string' }, maxIter: { type: 'number' } } }
  },
  {
    name: 'run_ngspice_pvt_signoff',
    description: 'Run multi-corner ngspice PVT sign-off across TT/FF/SS/FS/SF with .op saturation margin checks and iterative sizing repair.',
    inputSchema: { type: 'object', properties: { node: { type: 'string' }, spec: { type: 'string' }, ngspice: { type: 'string' }, maxIter: { type: 'number' } } }
  },
  {
    name: 'select_topology',
    description: 'Compare Miller vs Folded-Cascode (and Telescopic headroom feasibility) across 45 PVT corners for a given IC spec.',
    inputSchema: { type: 'object', properties: { node: { type: 'string' }, spec: { type: 'string' } } }
  },
  {
    name: 'lookup_element',
    description: 'Look up verified periodic-table physical, thermal, electrical, and mechanical properties by symbol, name, or atomic number.',
    inputSchema: { type: 'object', required: ['symbol'], properties: { symbol: { type: 'string' } } }
  },
  {
    name: 'silicon_and_interconnects',
    description: 'Compute temperature-dependent silicon bandgap, Caughey-Thomas mobility, PN junction, MOS Vth, and thin-film Cu/Al/Co/Ru interconnect resistance.',
    inputSchema: { type: 'object', properties: { node: { type: 'string' }, fab: { type: 'object' } } }
  },
  {
    name: 'pcb_microstrip_z0',
    description: 'Calculate microstrip characteristic impedance Z0 and effective permittivity.',
    inputSchema: { type: 'object', properties: { w: { type: 'number' }, h: { type: 'number' }, t: { type: 'number' }, er: { type: 'number' } } }
  },
  {
    name: 'rf_patch_antenna',
    description: 'Calculate microstrip patch antenna width, length, and effective permittivity for a target frequency and substrate.',
    inputSchema: { type: 'object', properties: { fGhz: { type: 'number' }, er: { type: 'number' }, hMm: { type: 'number' } } }
  },
  {
    name: 'diagnose_hardware_log',
    description: 'Diagnose ngspice convergence/error logs, OpenSTA timing violation reports, or Touchstone S11 impedance mismatches with deterministic root-cause fixes.',
    inputSchema: { type: 'object', required: ['kind', 'text'], properties: { kind: { type: 'string', enum: ['ngspice', 'sta', 'touchstone'] }, text: { type: 'string' } } }
  },
  {
    name: 'synthesize_circuit',
    description: 'Synthesize a verified Schematic Studio circuit from natural language (RC/Sallen-Key filter, LDO, mirror, 5T/Miller OTA), run ERC + MNA, and export SPICE/KiCad.',
    inputSchema: { type: 'object', required: ['spec'], properties: { spec: { type: 'string' } } }
  },
  {
    name: 'codesign_system',
    description: 'Co-design a coupled multi-domain hardware chain (IC AFE OTA + ADC + Analog AAF + 50-ohm PCB microstrip + RF patch antenna) with cross-domain checks.',
    inputSchema: { type: 'object', required: ['spec'], properties: { spec: { type: 'string' } } }
  }
];

const CMD_MAP = {
  evaluate_ota: 'evaluate',
  run_pvt_45: 'pvt',
  optimize_ota: 'optimize',
  run_monte_carlo: 'mc',
  export_spice: 'spice',
  lookup_element: 'element',
  silicon_and_interconnects: 'silicon',
  pcb_microstrip_z0: 'pcb-z0',
  rf_patch_antenna: 'rf-patch'
};

function send(msg) {
  process.stdout.write(JSON.stringify(msg) + '\n');
}

function handle(req) {
  const { id, method, params } = req;
  if (method === 'initialize') {
    return send({
      jsonrpc: '2.0', id,
      result: {
        protocolVersion: '2024-11-05',
        capabilities: { tools: {} },
        serverInfo: { name: 'ic-design-workbench', version: '1.0.0' }
      }
    });
  }
  if (method === 'notifications/initialized') return;
  if (method === 'tools/list') {
    return send({ jsonrpc: '2.0', id, result: { tools: TOOLS } });
  }
  if (method === 'tools/call') {
    try {
      const name = params?.name, args = params?.arguments || {};
      const result = name === 'closed_loop_simulate_and_size'
        ? closedLoopDesign(args)
        : name === 'run_ngspice_pvt_signoff'
        ? runPvtSignoffAgent(args)
        : name === 'select_topology'
        ? selectTopology(args)
        : name === 'diagnose_hardware_log'
        ? diagnoseHardwareLog(args)
        : name === 'synthesize_circuit'
        ? synthesizeCircuit(args.spec)
        : name === 'codesign_system'
        ? codesignSystem(args.spec)
        : (() => {
            const cmd = name === 'parse_simulator_output' ? 'parse-' + args.kind : CMD_MAP[name];
            if (!cmd) throw new Error('Unknown tool: ' + name);
            return runCommand(cmd, args);
          })();
      return send({ jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] } });
    } catch (err) {
      return send({ jsonrpc: '2.0', id, result: { isError: true, content: [{ type: 'text', text: err.message }] } });
    }
  }
  if (id !== undefined) send({ jsonrpc: '2.0', id, error: { code: -32601, message: 'Method not found: ' + method } });
}

process.stdout.on('error', () => process.exit(0));
const rl = readline.createInterface({ input: process.stdin, terminal: false });
rl.on('line', line => {
  if (!line.trim()) return;
  try { handle(JSON.parse(line)); }
  catch (err) { send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: err.message } }); }
});
