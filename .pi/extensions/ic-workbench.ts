import { createRequire } from "node:module";
import path from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";

const require = createRequire(import.meta.url);

function loadExecutor(cwd: string) {
  const modPath = path.resolve(cwd, "scripts", "local-agent.cjs");
  return require(modPath).executeTool as (name: string, args?: Record<string, unknown>) => unknown;
}

function runAndFormat(cwd: string, toolName: string, args: Record<string, unknown>) {
  const executeTool = loadExecutor(cwd);
  const result = executeTool(toolName, args);
  return {
    content: [{ type: "text" as const, text: JSON.stringify(result, null, 2) }],
    details: { tool: toolName },
  };
}

export default function icWorkbenchExtension(pi: ExtensionAPI) {
  pi.registerTool({
    name: "ic_optimize_ota",
    label: "IC Optimize OTA (45-corner PVT)",
    description: "Optimize 8 continuous OTA variables across 45 PVT corners and return sizing, margins, and Power vs GBW Pareto front.",
    promptSnippet: "Optimize OTA transistor sizing across 45 PVT corners",
    promptGuidelines: ["Use ic_optimize_ota for verified IC OTA sizing instead of estimating equations by hand."],
    parameters: Type.Object({
      spec: Type.String({ description: "Natural-language spec, e.g. 'SKY130 Miller OTA 60 dB 40 MHz 60 deg 2 pF 400 uW -40 to 125 C'" }),
      node: Type.Optional(Type.String({ description: "Optional process preset: sky130, gf180, n65, n28" })),
    }),
    async execute(_id, params, _signal, _onUpdate, ctx) {
      return runAndFormat(ctx.cwd, "optimize_ota", params);
    },
  });

  pi.registerTool({
    name: "ic_run_pvt",
    label: "IC 45-Corner PVT & Fix Advisor",
    description: "Evaluate 45 PVT corners and return worst-case margins and ranked sensitivity fix recommendations.",
    promptSnippet: "Run 45-corner PVT analysis and get sensitivity fix suggestions",
    parameters: Type.Object({
      spec: Type.String({ description: "Natural-language IC spec" }),
      node: Type.Optional(Type.String({ description: "Optional process preset" })),
    }),
    async execute(_id, params, _signal, _onUpdate, ctx) {
      return runAndFormat(ctx.cwd, "run_pvt_45", params);
    },
  });

  pi.registerTool({
    name: "ic_select_topology",
    label: "IC Topology Selector",
    description: "Compare Miller vs Folded-Cascode (and Telescopic headroom feasibility) across 45 PVT corners.",
    promptSnippet: "Compare Miller vs Folded-Cascode topologies for an IC spec",
    parameters: Type.Object({
      spec: Type.String({ description: "Natural-language IC spec" }),
      node: Type.Optional(Type.String({ description: "Optional process preset" })),
    }),
    async execute(_id, params, _signal, _onUpdate, ctx) {
      return runAndFormat(ctx.cwd, "select_topology", params);
    },
  });

  pi.registerTool({
    name: "ic_synthesize_circuit",
    label: "Synthesize Schematic Studio Circuit",
    description: "Synthesize and ERC/MNA-verify a Schematic Studio circuit (RC/Sallen-Key filter, LDO, mirror, 5T/Miller OTA) with SPICE and KiCad export.",
    promptSnippet: "Synthesize and verify a Schematic Studio circuit from natural language",
    parameters: Type.Object({
      spec: Type.String({ description: "Circuit description, e.g. '2nd-order Sallen-Key low-pass filter at 10 kHz'" }),
    }),
    async execute(_id, params, _signal, _onUpdate, ctx) {
      return runAndFormat(ctx.cwd, "synthesize_circuit", params);
    },
  });

  pi.registerTool({
    name: "ic_codesign_system",
    label: "Cross-Domain System Co-Design",
    description: "Co-design a coupled IC AFE OTA + ADC + Analog AAF + 50-ohm PCB microstrip + RF patch antenna chain.",
    promptSnippet: "Co-design coupled IC, Analog, ADC, PCB, and RF hardware chains",
    parameters: Type.Object({
      spec: Type.String({ description: "System spec, e.g. '12-bit 48 kS/s sensor node, 6 kHz AAF, 50 ohm FR-4, 2.45 GHz patch'" }),
    }),
    async execute(_id, params, _signal, _onUpdate, ctx) {
      return runAndFormat(ctx.cwd, "codesign_system", params);
    },
  });

  pi.registerTool({
    name: "ic_diagnose_log",
    label: "Diagnose Hardware Log",
    description: "Diagnose ngspice convergence errors, OpenSTA timing violations, or Touchstone S11 mismatches.",
    promptSnippet: "Diagnose ngspice, OpenSTA, or Touchstone S-parameter logs",
    parameters: Type.Object({
      kind: Type.Union([Type.Literal("ngspice"), Type.Literal("sta"), Type.Literal("touchstone")]),
      text: Type.String({ description: "Raw simulator log or Touchstone text" }),
    }),
    async execute(_id, params, _signal, _onUpdate, ctx) {
      return runAndFormat(ctx.cwd, "diagnose_hardware_log", params);
    },
  });

  pi.registerTool({
    name: "ic_physics_lookup",
    label: "Verified Hardware Physics Lookup",
    description: "Query verified periodic-table element properties, silicon/thin-film interconnects, PCB microstrip Z0, or RF patch antenna dimensions.",
    promptSnippet: "Look up verified element, silicon, PCB Z0, or RF patch physics",
    parameters: Type.Object({
      tool: Type.Union([
        Type.Literal("lookup_element"),
        Type.Literal("silicon_and_interconnects"),
        Type.Literal("pcb_microstrip_z0"),
        Type.Literal("rf_patch_antenna"),
      ]),
      args: Type.Optional(Type.Record(Type.String(), Type.Unknown())),
    }),
    async execute(_id, params, _signal, _onUpdate, ctx) {
      return runAndFormat(ctx.cwd, params.tool, params.args || {});
    },
  });

  pi.registerTool({
    name: "ic_extract_document",
    label: "Extract IC Specs from PDF/Image",
    description: "Extract validated IC target specs or process.json parameters from a datasheet PDF or schematic PNG/JPG using the local vision AI server (127.0.0.1:1235).",
    promptSnippet: "Extract validated IC specs or process parameters from a PDF or image",
    parameters: Type.Object({
      file: Type.String({ description: "Path to .pdf, .png, .jpg, or .webp datasheet or schematic" }),
      mode: Type.Optional(Type.Union([Type.Literal("spec"), Type.Literal("process")])),
      url: Type.Optional(Type.String({ description: "Optional OpenAI-compatible vision endpoint (default http://127.0.0.1:1235/v1/chat/completions)" })),
    }),
    async execute(_id, params, _signal, _onUpdate, ctx) {
      const pdfMod = require(path.resolve(ctx.cwd, "scripts", "pdf-to-ic.cjs"));
      const file = path.isAbsolute(params.file) ? params.file : path.resolve(ctx.cwd, params.file);
      const result = await pdfMod.extractFromDocument({ ...params, file });
      return {
        content: [{ type: "text" as const, text: JSON.stringify(result, null, 2) }],
        details: { tool: "ic_extract_document", file },
      };
    },
  });
}
