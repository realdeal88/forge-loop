# Forge Loop — MVP Spec

## Thesis

A **Builder** agent constructs software toward a locked set of verifiable success
criteria. An independent **Auditor** agent — fresh context, different model — inspects
the *actual output* (code diff, live screenshot, test/lint results), judges it against
the criteria, and then **re-prompts the builder like an expert prompt engineer**. The
loop repeats until every criterion passes or the brakes trip. A live **Window** makes
every move visible.

The single claim this MVP proves:

> A critic grounded in evidence it cannot fake, re-prompting like a prompt engineer,
> can drive a builder to convergence with no human in the loop — and the human can
> watch it and trust it.

## Why this shape (grounded in research)

- **Same-model self-critique doesn't reliably improve and can degrade** (ICLR 2024).
  The fix is external grounding + a *different* role/model for the critic. → Auditor is
  Opus, builder is Sonnet; the auditor judges tests/screenshots, never the builder's claims.
- **Reward-hacking rises with loop length** (~26% → ~58% over 10 → 100 iterations). →
  Criteria are locked outside the builder's reach; the orchestrator owns the grader;
  hard iteration cap.
- **Ralph (Huntley) proves persistence but has no auditor** — it reaches ~90% and needs
  a senior engineer steering. → The Auditor *is* that senior engineer, automated.
- **Visual verification belongs at explicit checkpoints, not buried in the loop.** →
  The Auditor's vision pass on a real screenshot is the checkpoint, made first-class.

## In scope (MVP)

- One Builder (`claude -p`, **Sonnet 4.6**), one Auditor (`claude -p`, **Opus 4.8**).
- One demo task: a premium SaaS landing hero, built into `target/`.
- Orchestrator loop with brakes + per-iteration git snapshot.
- Live Window.
- Anti-gaming: criteria locked, builder scoped to `target/` only.

## Out of scope (deferred, in this order)

1. Telegram phone gate (async taste forks).
2. Autopilot / watchdog integration (always-on, never-stop).
3. Multi-section SaaS pipeline + per-section research **Planner**.
4. The full intake **Interview** → per-project SPEC + taste profile.
5. VPS always-on daemon (API key + `--bare` for clean deterministic spawns).
6. git worktrees / parallel builders.

## Architecture (5 parts)

```
   ┌── tasks/<task>/ ──────────────┐        ┌── target/ (the app) ──┐
   │  TASK.md                      │        │  index.html, styles…  │
   │  criteria.json   (LOCKED)     │        │  (git: per-iter snap) │
   │  reference.png   (optional)   │        └───────────▲───────────┘
   └───────────────┬───────────────┘                    │ edits (scoped)
                   │ criteria (read-only to builder)     │
                   ▼                                      │
   ┌─────────────────────────── ORCHESTRATOR ──────────────────────────┐
   │  1. Builder(prompt)  → claude -p, Sonnet, --add-dir target/        │
   │  2. run target + screenshot (Playwright) + run checks             │
   │  3. Auditor(diff, screenshot, checks, criteria) → claude -p, Opus │
   │  4. feed Auditor.nextPrompt back to Builder                       │
   │  brakes: all-pass | cap 12 | no-progress 3x                       │
   │  writes runs/<id>/state.json + artifacts every iteration          │
   └───────────────────────────────┬───────────────────────────────────┘
                                    │ state.json + screenshots + audits
                                    ▼
                         WINDOW (Bun.serve + polling page)
```

**0 · Task** — `TASK.md` (what to build), `criteria.json` (the LOCKED grader), optional
`reference.png` (design to match).

**1 · Builder** — `claude -p`, Sonnet 4.6, system prompt = `prompts/builder.md`, scoped
with `--add-dir target/`. Sees: the current engineered prompt + the section's stated
success criteria (as goals, not as the grader file). Builds, may run the app to self-check.

**2 · Orchestrator** — owns all ground truth. Runs the target, screenshots it via
Playwright, runs the criteria checks (Playwright assertions + lint/typecheck), snapshots
`target/` in git, computes the diff, then hands everything to the Auditor.

**3 · Auditor** — `claude -p`, Opus 4.8, system prompt = `prompts/auditor.md`. **Two hats:**
- **Judge** — reads the diff, *sees* the screenshot (Opus vision via Read on the PNG),
  reads the check results, and marks each criterion `PASS`/`FAIL` with concrete evidence
  (which assertion, which screenshot region, which file:line).
- **Prompt Engineer** — composes the **next builder prompt**, grounded in established
  prompt-engineering principles: criteria over procedures, evidence pointers, surgical scope,
  taste-as-bans, escalation on repeat. Not a bug list — an engineered prompt (see below).

**4 · Window** — `Bun.serve` + a single live page. An iteration navigator on the left; the
selected round shown as two side-by-side columns — the **worker's** full session (prose, tool
calls, the desktop + mobile renders it produced) and the **supervisor's** session (its
reasoning + the PASS/FAIL verdict table) — with the engineered re-prompt spanning beneath. It
streams every event live via `stream-json`.

## The Auditor as Prompt Engineer (the centerpiece)

Every iteration, the Auditor's `nextPrompt` MUST be engineered, not dictated:

- **Restate the failing criteria *as* the definition of done** — "done = assertions A,B
  pass AND the hero matches the reference in these specific ways."
- **Point at evidence** — file:line for code, the region/element for visual misses.
- **Constrain to surgical change** — name what already passes and forbid touching it.
- **Make it self-verifiable** — tell the builder how to check itself before yielding.
- **Forbid stubs/placeholders explicitly** (Ralph's documented failure mode).
- **Assign role + just-enough context**, use structure (tags), say what TO do not what
  NOT to do, prefer showing the target over describing it.

The exact rule set + template live in `prompts/auditor.md`. The principle, in one line: *the
auditor hands the builder the prompt a senior prompt engineer would have written, derived from
what actually failed.*

## Anti-gaming + brakes

- `criteria.json` lives **outside** `target/`; the builder is `--add-dir`-scoped to
  `target/` and cannot read or edit the grader.
- The **orchestrator** runs the checks — never the builder, never the auditor self-report.
- **Stop conditions:** all criteria PASS · OR iteration cap (12) · OR no net new PASS for
  3 consecutive iterations (anti mode-collapse). Never "the agent says it's done."
- Per-criterion pass/fail is tracked **across** iterations to detect convergence vs. spin.

## How we know the MVP works (the harness's own success criteria)

1. On a demo task whose first build is *designed* to partially fail, the loop runs **≥3
   iterations** and reaches **all-criteria-pass** with zero human input.
2. At least one **ungameable** criterion (a real Playwright assertion) flips FAIL→PASS
   across iterations — proving the auditor drove a real fix, not a vibe.
3. The builder **never modifies `criteria.json`** (verified via git + scoping).
4. The Window renders, live, every iteration's criteria table + screenshot + critique.

## Stack

Bun + TypeScript. Playwright (screenshots + assertions). `Bun.serve` (Window).
`Bun.spawn` (`claude -p`). git inside `target/` for per-iteration snapshots and diffs.
Session auth (no API key) for the MVP.
