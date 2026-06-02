import { $ } from "bun";
import { copyFileSync, cpSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { extractJsonObject, runClaude } from "./claude.ts";
import { AUDITOR, BUILDER, banner, makeRenderer, relay } from "./stream.ts";
import { LiveLog } from "./transcript.ts";
import { inspect } from "./browser.ts";
import { loadTask } from "./task.ts";
import type { AuditResult, Criterion, IterationState, RunState, Task, Verdict } from "./types.ts";

const ROOT = resolve(import.meta.dir, "..");
const TARGET = join(ROOT, "target");
const RUNS = join(ROOT, "runs");
const PROMPTS = join(ROOT, "prompts");

const PORT = 4178;
const TARGET_URL = `http://localhost:${PORT}`;
const MODEL_BUILDER = "claude-sonnet-4-6";
const MODEL_AUDITOR = "claude-opus-4-8";
const MAX_ITERS = 12;
const NO_PROGRESS_STOP = 3;

async function main(): Promise<void> {
  const taskDir = process.argv[2];
  if (!taskDir) {
    console.error("usage: bun run src/orchestrator.ts <taskDir>   (e.g. tasks/demo-landing)");
    process.exit(1);
  }
  if (!Bun.which("claude")) {
    console.error(
      "✖ The `claude` CLI was not found on your PATH.\n" +
        "  Install Claude Code, sign in, and make sure `claude` runs, then try again.",
    );
    process.exit(1);
  }
  const task = loadTask(taskDir);

  resetTarget();
  await gitInitTarget();

  const runId = new Date().toISOString().replace(/[:.]/g, "-");
  const runDir = join(RUNS, runId);
  mkdirSync(runDir, { recursive: true });
  if (task.referencePng) copyFileSync(task.referencePng, join(runDir, "reference.png"));
  writeFileSync(join(RUNS, "latest.txt"), runId);

  const state: RunState = {
    id: runId,
    task: taskDir,
    title: task.title,
    status: "running",
    iterations: [],
    criteria: task.criteria,
    referencePng: task.referencePng ? "reference.png" : undefined,
    startedAt: Date.now(),
    totalCostUsd: 0,
    builderModel: MODEL_BUILDER,
    auditorModel: MODEL_AUDITOR,
  };
  writeState(runDir, state);

  const server = serveStatic(TARGET, PORT);
  const live = new LiveLog(runDir);
  log(`▶ run ${runId} — "${task.title}" — ${task.criteria.length} criteria — serving ${TARGET_URL}`);

  let prompt = initialBuilderPrompt(task);
  let bestPassCount = 0;
  let noProgress = 0;

  try {
    for (let n = 1; n <= MAX_ITERS; n++) {
      log(`\n── iteration ${n} ──`);

      const promptUsed = prompt;
      live.prompt(n, "builder", prompt); // the worker receives its instructions
      banner(BUILDER, MODEL_BUILDER, n);
      const renderBuilder = makeRenderer(BUILDER);
      const b = await runClaude({
        prompt,
        model: MODEL_BUILDER,
        appendSystemPromptFile: join(PROMPTS, "builder.md"),
        cwd: TARGET,
        allowedTools: ["Read", "Write", "Edit", "Bash", "Glob", "Grep"],
        timeoutMs: 900000,
        onEvent: (ev) => {
          renderBuilder(ev);
          live.stream(n, "builder", ev);
        },
      });
      log(`  builder done: ${b.numTurns} turns, ${Math.round(b.durationMs / 1000)}s, $${b.costUsd.toFixed(3)}`);
      live.status(n, `builder finished — ${b.numTurns} turns · ${Math.round(b.durationMs / 1000)}s · $${b.costUsd.toFixed(3)}`);

      const diff = await gitSnapshot(n);

      const iterDir = join(runDir, `iter-${n}`);
      mkdirSync(iterDir, { recursive: true });

      // Render desktop + mobile, run the mechanical checks.
      const desktopPath = join(iterDir, "desktop.png");
      const mobilePath = join(iterDir, "mobile.png");
      const { checks } = await inspect(TARGET_URL, task.criteria, { desktopPath, mobilePath });
      log(`  checks: ${checks.filter((c) => c.passed).length}/${checks.length} pass`);
      live.screenshot(n, `iter-${n}/desktop.png`);
      live.status(n, `mechanical checks: ${checks.filter((c) => c.passed).length}/${checks.length} pass`);

      // Assemble the supervisor's evidence bundle in iterDir: the canon, the FULL built source
      // (read, not a clipped diff), screenshots, mechanical truth, the diff, and history.
      cpSync(TARGET, join(iterDir, "build"), {
        recursive: true,
        filter: (src) => !/(^|\/)\.git(\/|$)/.test(src),
      });
      if (task.context) writeFileSync(join(iterDir, "context.md"), task.context);
      writeFileSync(join(iterDir, "checks.json"), JSON.stringify(checks, null, 2));
      writeFileSync(join(iterDir, "diff.txt"), diff || "(no changes)");
      writeFileSync(join(iterDir, "history.txt"), historyText(state));
      if (task.referencePng) copyFileSync(task.referencePng, join(iterDir, "reference.png"));

      banner(AUDITOR, MODEL_AUDITOR, n);
      const renderAuditor = makeRenderer(AUDITOR);
      const a = await runClaude({
        prompt: auditorPrompt(task),
        model: MODEL_AUDITOR,
        appendSystemPromptFile: join(PROMPTS, "auditor.md"),
        cwd: iterDir,
        allowedTools: ["Read"],
        timeoutMs: 420000,
        onEvent: (ev) => {
          renderAuditor(ev);
          live.stream(n, "auditor", ev);
        },
      });
      // The auditor is instructed to emit strict JSON; if it ever doesn't, stop cleanly
      // with the raw output saved for inspection rather than crashing the run.
      let audit: AuditResult;
      try {
        audit = parseAudit(a.text, task.criteria);
      } catch (err) {
        writeFileSync(join(iterDir, "auditor-raw.txt"), a.text);
        log(`  ✖ auditor output was not valid JSON (saved to auditor-raw.txt) — stopping.`);
        live.status(n, "auditor returned unparseable output — stopped");
        state.status = "stopped";
        state.stopReason = "auditor returned unparseable output (see auditor-raw.txt)";
        break;
      }
      const passCount = audit.verdicts.filter((v) => v.status === "PASS").length;
      log(`  auditor done: ${passCount}/${task.criteria.length} PASS — ${Math.round(a.durationMs / 1000)}s ($${a.costUsd.toFixed(3)})`);
      relay(audit, task.criteria);
      live.verdicts(n, audit.verdicts);
      if (!audit.allPass && audit.nextPrompt) {
        live.prompt(n, "auditor", audit.nextPrompt); // the supervisor re-prompts the worker
      }

      const iter: IterationState = {
        n,
        promptUsed,
        builderSummary: b.text.slice(-800),
        builderTurns: b.numTurns,
        builderCostUsd: b.costUsd,
        builderMs: b.durationMs,
        auditorCostUsd: a.costUsd,
        auditorMs: a.durationMs,
        screenshot: `iter-${n}/desktop.png`,
        screenshotMobile: `iter-${n}/mobile.png`,
        diff: diff.slice(0, 12000),
        checks,
        audit,
        costUsd: b.costUsd + a.costUsd,
        ts: Date.now(),
      };
      state.iterations.push(iter);
      state.totalCostUsd += iter.costUsd;
      writeState(runDir, state);

      // brakes
      if (audit.allPass) {
        state.status = "passed";
        state.stopReason = `all ${task.criteria.length} criteria pass`;
        break;
      }
      if (passCount > bestPassCount) {
        bestPassCount = passCount;
        noProgress = 0;
      } else {
        noProgress++;
      }
      if (noProgress >= NO_PROGRESS_STOP) {
        state.status = "stopped";
        state.stopReason = `no new PASS for ${NO_PROGRESS_STOP} iterations`;
        break;
      }
      if (n === MAX_ITERS) {
        state.status = "stopped";
        state.stopReason = `hit iteration cap ${MAX_ITERS}`;
        break;
      }

      if (!audit.nextPrompt) {
        state.status = "stopped";
        state.stopReason = "auditor returned no next prompt while criteria still failing";
        break;
      }
      prompt = audit.nextPrompt;
    }
  } finally {
    live.status(state.iterations.length, `■ ${state.status.toUpperCase()} — ${state.stopReason ?? ""}`);
    live.flush();
    writeState(runDir, state);
    server.stop(true);
  }

  log(`\n■ ${state.status.toUpperCase()} — ${state.stopReason ?? ""} — $${state.totalCostUsd.toFixed(2)} total over ${state.iterations.length} iterations`);
}

// ── prompts ──────────────────────────────────────────────────────────────────

function initialBuilderPrompt(task: Task): string {
  // The builder works from the brief only — NOT the explicit criteria. The auditor holds
  // the rubric and reveals/enforces it through engineered re-prompts, round by round. This
  // is the faithful model of the real workflow (describe in prose; a reviewer enforces the
  // bar) and it's what actually exercises the auditor instead of letting the builder
  // pre-satisfy a handed-over checklist.
  return [
    `<task>`,
    task.brief.trim(),
    `</task>`,
    ``,
    `Build this into your working directory as a static site — an index.html plus any CSS/JS it needs, openable directly with no build step. Hold yourself to a premium, production-grade bar. Real, working code; no placeholders, no TODOs. You'll get specific, evidence-based feedback after this pass — make your strongest first attempt now.`,
  ].join("\n");
}

function auditorPrompt(task: Task): string {
  const view = task.criteria.map((c) => ({ id: c.id, description: c.description, kind: c.kind }));
  return [
    `<task_brief>`,
    task.brief.trim(),
    `</task_brief>`,
    ``,
    `<criteria>`,
    JSON.stringify(view, null, 2),
    `</criteria>`,
    ``,
    `Files in your working directory — Read them ALL before judging:`,
    task.context ? `- context.md — the PROJECT CANON: intent, audience, and the concrete taste bar. This is your standard.` : ``,
    `- build/ — the FULL built source that shipped this iteration (e.g. build/index.html). Open it; markup doesn't lie.`,
    `- desktop.png — the live render at 1280px. Look at it; you have vision.`,
    `- mobile.png — the live render at 390px. Mobile is not optional — judge it too.`,
    task.referencePng ? `- reference.png — the target design to match. Look at it.` : ``,
    `- checks.json — mechanical check results from the orchestrator (ground truth; you cannot override these).`,
    `- diff.txt — the code changes made this iteration.`,
    `- history.txt — prior iterations' verdicts and what the builder already tried.`,
    ``,
    `Judge every criterion by its id against the canon and criteria, then output ONLY the JSON object defined in your output contract.`,
  ]
    .filter(Boolean)
    .join("\n");
}

// ── audit parsing (defense in depth: don't trust a bare allPass) ──────────────

function parseAudit(text: string, criteria: Criterion[]): AuditResult {
  const obj = JSON.parse(extractJsonObject(text)) as Partial<AuditResult>;
  const verdicts: Verdict[] = Array.isArray(obj.verdicts) ? obj.verdicts : [];
  const everyCriterionPass =
    criteria.length > 0 &&
    criteria.every((c) => verdicts.find((v) => v.id === c.id)?.status === "PASS");
  return {
    verdicts,
    allPass: obj.allPass === true && everyCriterionPass,
    summary: obj.summary ?? "",
    nextPrompt: obj.nextPrompt ?? "",
  };
}

// ── target lifecycle + git ────────────────────────────────────────────────────

function resetTarget(): void {
  rmSync(TARGET, { recursive: true, force: true });
  mkdirSync(TARGET, { recursive: true });
}

async function gitInitTarget(): Promise<void> {
  await $`git -C ${TARGET} init -q`.quiet();
  await $`git -C ${TARGET} config user.email forge@local`.quiet();
  await $`git -C ${TARGET} config user.name forge`.quiet();
}

async function gitSnapshot(n: number): Promise<string> {
  await $`git -C ${TARGET} add -A`.quiet();
  await $`git -C ${TARGET} commit -q --allow-empty -m ${`iter ${n}`}`.quiet();
  const count = (await $`git -C ${TARGET} rev-list --count HEAD`.text()).trim();
  const diff =
    count === "1"
      ? await $`git -C ${TARGET} show --no-color HEAD`.text()
      : await $`git -C ${TARGET} diff --no-color HEAD~1 HEAD`.text();
  return diff.slice(0, 60000);
}

// ── static server (local, trusted) ────────────────────────────────────────────

function serveStatic(dir: string, port: number) {
  return Bun.serve({
    port,
    async fetch(req) {
      let p = decodeURIComponent(new URL(req.url).pathname);
      if (p.endsWith("/")) p += "index.html";
      const full = join(dir, p);
      if (!full.startsWith(dir)) return new Response("forbidden", { status: 403 });
      const file = Bun.file(full);
      if (await file.exists()) return new Response(file);
      return new Response("not found", { status: 404 });
    },
  });
}

// ── helpers ───────────────────────────────────────────────────────────────────

function writeState(runDir: string, state: RunState): void {
  writeFileSync(join(runDir, "state.json"), JSON.stringify(state, null, 2));
}

function historyText(state: RunState): string {
  if (state.iterations.length === 0) return "(none — this is iteration 1)";
  return state.iterations
    .map((it) => `iter ${it.n}: ${it.audit.verdicts.map((v) => `${v.id}=${v.status}`).join(", ")}`)
    .join("\n");
}

function firstLine(s: string): string {
  return s.split("\n")[0] ?? "";
}

function log(s: string): void {
  console.log(s);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
