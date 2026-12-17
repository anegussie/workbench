// Pi extension: the workbench tools, registered from scripts/tools.cjs so Pi always has the same names,
// argument checks, refusals and evidence labels as the MCP server and scripts/local-agent.cjs.
// Add or change a tool in scripts/tools.cjs only. Parameters are plain JSON Schema, which Pi validates as is.
import { createRequire } from "node:module";
import path from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..", "..");

type Tool = { name: string; description: string; parameters: Record<string, unknown> };
const { TOOLS, runTool } = require(path.join(root, "scripts", "tools.cjs")) as {
  TOOLS: Tool[];
  runTool: (name: string, args: Record<string, unknown>) => unknown;
};

const text = (value: unknown) => [{ type: "text" as const, text: JSON.stringify(value, null, 2) }];

// A refusal (unknown argument, unknown process, a part of the spec that was not understood) goes back to
// the model as an error with the parts it could not read, so it can ask the user instead of guessing.
function call(name: string, args: Record<string, unknown>) {
  try {
    return { content: text(runTool(name, args)), details: { tool: name } };
  } catch (e) {
    const err = e as Error & { unread?: string[] };
    return { content: text({ error: err.message, ...(err.unread ? { unread: err.unread } : {}) }), details: { tool: name }, isError: true };
  }
}

export const GUIDELINES = [
  "Use the ic_ workbench tools for transistor sizing, PVT corners, SPICE, element data, PCB and RF numbers instead of estimating by hand.",
  "Every ic_ tool result starts with evidence: say whether its numbers are an estimate, a simplified simulation or a foundry-model simulation, and over how many corners. Never call an estimate simulated.",
  "Pass on every value an ic_ tool lists in assumed and in notChecked to the user.",
  "When an ic_ tool refuses part of a request, tell the user which parts it could not read; pass allowUnread only when the user agrees.",
  "When a sized design misses a limit, call ic_explain_design and give its cause before proposing a change.",
];

export default function icWorkbenchExtension(pi: ExtensionAPI) {
  for (const tool of TOOLS) {
    const name = "ic_" + tool.name;
    pi.registerTool({
      name,
      label: "IC " + tool.name.replace(/_/g, " "),
      description: tool.description,
      promptSnippet: tool.description.split(/(?<=\.)\s/)[0],
      ...(tool.name === "evaluate_ota" ? { promptGuidelines: GUIDELINES } : {}),
      parameters: tool.parameters as never,
      async execute(_id: string, params: Record<string, unknown>) {
        return call(tool.name, params ?? {});
      },
    });
  }

  pi.registerTool({
    name: "ic_extract_document",
    label: "Extract IC specs from a PDF or image",
    description: "Extract checked IC target specs or process.json parameters from a datasheet PDF or schematic PNG/JPG using the local vision server (127.0.0.1:1235).",
    promptSnippet: "Extract IC specs or process parameters from a PDF or image",
    parameters: {
      type: "object",
      properties: {
        file: { type: "string", description: "Path to a .pdf, .png, .jpg or .webp datasheet or schematic" },
        mode: { type: "string", enum: ["spec", "process"] },
        url: { type: "string", description: "OpenAI-compatible vision endpoint (default http://127.0.0.1:1235/v1/chat/completions)" },
      },
      required: ["file"],
      additionalProperties: false,
    } as never,
    async execute(_id: string, params: { file: string; mode?: string; url?: string }, _signal: unknown, _onUpdate: unknown, ctx: { cwd: string }) {
      const { extractFromDocument } = require(path.join(root, "scripts", "pdf-to-ic.cjs"));
      const file = path.isAbsolute(params.file) ? params.file : path.resolve(ctx.cwd, params.file);
      return { content: text(await extractFromDocument({ ...params, file })), details: { tool: "ic_extract_document", file } };
    },
  });
}
