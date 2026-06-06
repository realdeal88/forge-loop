import { copyFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import type { StreamEvent } from "./claude.ts";
import { LiveLog } from "./transcript.ts";
import type { RunState } from "./types.ts";

// Seeds a synthetic run (real LiveLog writer, fake content) so the Window can be verified
// without spawning paid agents. Routes through LiveLog to prove the normalization path too.

const ROOT = resolve(import.meta.dir, "..");
const RUNS = join(ROOT, "runs");
const id = "demo-seed";
const runDir = join(RUNS, id);
mkdirSync(join(runDir, "iter-1"), { recursive: true });
mkdirSync(join(runDir, "iter-2"), { recursive: true });

const realShot = join(RUNS, "2026-06-07T22-06-33-762Z/iter-1/screenshot.png");
if (existsSync(realShot)) {
  for (const it of ["iter-1", "iter-2"]) {
    copyFileSync(realShot, join(runDir, it, "desktop.png"));
    copyFileSync(realShot, join(runDir, it, "mobile.png"));
  }
}

const asstText = (text: string): StreamEvent => ({ type: "assistant", message: { content: [{ type: "text", text }] } });
const asstTool = (id: string, name: string, input: unknown): StreamEvent => ({
  type: "assistant",
  message: { content: [{ type: "tool_use", id, name, input }] },
});
const userResult = (tool_use_id: string, content: string, is_error = false): StreamEvent => ({
  type: "user",
  message: { content: [{ type: "tool_result", tool_use_id, content, is_error }] },
});

const live = new LiveLog(runDir);

// ── iteration 1 ──
live.prompt(
  1,
  "builder",
  '<task>\nBuild a premium SaaS landing hero for "Forge" — a developer tool. Dark, high-end, production-grade.\n</task>\n\nBuild this into your working directory as a static site (index.html + any CSS/JS). Premium bar, real working code, no placeholders.',
);
live.stream(1, "builder", asstText("Starting with a dark, premium hero. Single index.html, inline styles, a gradient mesh background and one strong CTA."));
live.stream(1, "builder", asstTool("t1", "Write", { file_path: "/target/index.html", content: "x".repeat(27000) }));
live.stream(1, "builder", asstTool("t2", "Bash", { command: "ls -la && wc -c index.html" }));
live.stream(1, "builder", userResult("t2", "index.html\ntotal 28\n   27000 index.html", false));
live.stream(1, "builder", asstText("Hero built: headline, subhead, primary CTA, a logo strip for social proof. Done with my first pass."));
live.status(1, "builder finished — 5 turns · 312s · $0.58");
live.screenshot(1, "iter-1/desktop.png");
live.status(1, "mechanical checks: 6/7 pass");
live.stream(1, "auditor", asstText("Reading the live screenshot and the diff to judge against the rubric."));
live.stream(1, "auditor", asstTool("a1", "Read", { file_path: "/iter-1/screenshot.png" }));
live.stream(1, "auditor", asstText("Strong structure, but the CTA lacks prominence and there's a console error. Two criteria fail."));
live.verdicts(1, [
  { id: "single-h1", status: "PASS", evidence: "exactly one <h1> present" },
  { id: "cta-present", status: "PASS", evidence: "primary button found above the fold" },
  { id: "no-console-errors", status: "FAIL", evidence: "checks.json shows 1 console error: font preload 404" },
  { id: "premium-dark", status: "PASS", evidence: "dark theme with depth and gradient mesh — reads premium" },
  { id: "prominent-cta", status: "FAIL", evidence: "CTA is low-contrast grey-on-grey; does not draw the eye" },
  { id: "social-proof", status: "PASS", evidence: "logo strip present beneath the hero" },
]);
live.prompt(
  1,
  "auditor",
  "Two criteria still fail — fix exactly these, change nothing else:\n\n<success_criteria>\n1. no-console-errors — remove the failing font preload (404 in checks.json) or point it at a real asset.\n2. prominent-cta — make the primary CTA unmistakable: solid accent fill, higher contrast, larger tap target. It must draw the eye first.\n</success_criteria>\n\nVerify: reload, console clean; the CTA is the most prominent element above the fold. Do not restyle the rest of the page.",
);

// ── iteration 2 ──
live.prompt(
  2,
  "builder",
  "Two criteria still fail — fix exactly these, change nothing else:\n\n<success_criteria>\n1. no-console-errors — remove the failing font preload (404).\n2. prominent-cta — solid accent fill, higher contrast, larger tap target.\n</success_criteria>\n\nVerify: console clean; CTA most prominent above the fold.",
);
live.stream(2, "builder", asstText("Targeted fixes only: dropping the bad preload and giving the CTA a solid accent fill with stronger contrast."));
live.stream(2, "builder", asstTool("t3", "Edit", { file_path: "/target/index.html" }));
live.stream(2, "builder", asstText("Removed the 404 preload and restyled the primary CTA. Untouched everything else."));
live.status(2, "builder finished — 3 turns · 188s · $0.31");
live.screenshot(2, "iter-2/desktop.png");
live.status(2, "mechanical checks: 7/7 pass");
live.stream(2, "auditor", asstTool("a2", "Read", { file_path: "/iter-2/screenshot.png" }));
live.stream(2, "auditor", asstText("Console is clean and the CTA now dominates the fold. All criteria pass."));
live.verdicts(2, [
  { id: "single-h1", status: "PASS", evidence: "one <h1>" },
  { id: "cta-present", status: "PASS", evidence: "primary button above the fold" },
  { id: "no-console-errors", status: "PASS", evidence: "checks.json: 0 console errors" },
  { id: "premium-dark", status: "PASS", evidence: "premium dark aesthetic retained" },
  { id: "prominent-cta", status: "PASS", evidence: "solid accent CTA, high contrast — draws the eye first" },
  { id: "social-proof", status: "PASS", evidence: "logo strip present" },
]);
live.status(2, "■ PASSED — all 6 criteria pass");
live.flush();

const criteria = [
  { id: "single-h1", description: "Exactly one h1", kind: "assert" as const },
  { id: "cta-present", description: "A primary CTA exists", kind: "assert" as const },
  { id: "no-console-errors", description: "No console errors", kind: "assert" as const },
  { id: "premium-dark", description: "Premium dark aesthetic", kind: "visual" as const },
  { id: "prominent-cta", description: "CTA is prominent", kind: "visual" as const },
  { id: "social-proof", description: "Social proof present", kind: "visual" as const },
];
const v2 = [
  { id: "single-h1", status: "PASS" as const, evidence: "one <h1>" },
  { id: "cta-present", status: "PASS" as const, evidence: "primary button above the fold" },
  { id: "no-console-errors", status: "PASS" as const, evidence: "0 console errors" },
  { id: "premium-dark", status: "PASS" as const, evidence: "premium dark aesthetic" },
  { id: "prominent-cta", status: "PASS" as const, evidence: "solid accent CTA" },
  { id: "social-proof", status: "PASS" as const, evidence: "logo strip present" },
];
const state: RunState = {
  id,
  task: "tasks/demo-landing",
  title: "Premium SaaS landing hero",
  status: "passed",
  stopReason: "all 6 criteria pass",
  iterations: [
    {
      n: 1, promptUsed: "", builderSummary: "", builderTurns: 5, builderCostUsd: 0.58, builderMs: 312000,
      auditorCostUsd: 0.41, auditorMs: 44000, screenshot: "iter-1/desktop.png", screenshotMobile: "iter-1/mobile.png", diff: "",
      checks: [], audit: { verdicts: v2.map((v, i) => (i === 2 || i === 4 ? { ...v, status: "FAIL" as const } : v)), allPass: false, summary: "", nextPrompt: "" },
      costUsd: 0.99, ts: Date.now() - 240000,
    },
    {
      n: 2, promptUsed: "", builderSummary: "", builderTurns: 3, builderCostUsd: 0.31, builderMs: 188000,
      auditorCostUsd: 0.38, auditorMs: 39000, screenshot: "iter-2/desktop.png", screenshotMobile: "iter-2/mobile.png", diff: "",
      checks: [], audit: { verdicts: v2, allPass: true, summary: "all pass", nextPrompt: "" },
      costUsd: 0.69, ts: Date.now() - 20000,
    },
  ],
  criteria,
  startedAt: Date.now() - 600000,
  totalCostUsd: 1.68,
  builderModel: "claude-sonnet-4-6",
  auditorModel: "claude-opus-4-8",
};
writeFileSync(join(runDir, "state.json"), JSON.stringify(state, null, 2));
writeFileSync(join(RUNS, "latest.txt"), id);
console.log("seeded synthetic run:", id);
