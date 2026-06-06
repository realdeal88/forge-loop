import { runClaude } from "./claude.ts";
import { BUILDER, banner, makeRenderer } from "./stream.ts";

// Cheap end-to-end proof of the live feed: one spawn, a couple of tool calls, rendered live.
banner(BUILDER, "claude-sonnet-4-6", 0);
const r = await runClaude({
  prompt:
    "Read package.json and src/stream.ts, then in ONE sentence tell me what this project does. Do not write any files.",
  model: "claude-sonnet-4-6",
  cwd: process.cwd(),
  allowedTools: ["Read"],
  timeoutMs: 120000,
  onEvent: makeRenderer(BUILDER),
});
console.log(`\n■ done: ${r.numTurns} turns · ${Math.round(r.durationMs / 1000)}s · $${r.costUsd.toFixed(3)}`);
