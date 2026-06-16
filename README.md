# Forge Loop

**Two agents, one feedback loop.** A builder writes code; an independent supervisor judges the
*actual* output — built source, desktop + mobile screenshots, mechanical checks, the diff —
marks every criterion pass or fail with concrete evidence, then re-prompts the builder like a
prompt engineer. It repeats until everything passes or a brake trips. You watch the whole
thing, live.

![Forge Loop — the live window](docs/screenshot.png)

## Why

Most "autonomous coding" loops let one model grade its own homework. That doesn't converge:
self-critique plateaus, and reward-hacking climbs the longer a single agent runs. Forge Loop
splits the two jobs and grounds the critic in evidence it can't fake.

- A **Builder** (Claude Sonnet) constructs the app toward a locked rubric it never sees directly.
- A **Supervisor** (Claude Opus, with vision) inspects what actually shipped — the source, a
  1280px and a 390px render, the orchestrator's mechanical check results, the code diff, and
  the verdict history — judges each criterion `PASS`/`FAIL` with evidence, then engineers the
  builder's next prompt.
- The loop runs until all criteria pass, or it hits an iteration cap, or it stalls.

Different models, fresh context every round, and a grader the builder can't reach. The critic
drives real fixes instead of vibes — and you get a live view of one agent ruling the other.

## How it converges

- **The grader is out of reach.** `criteria.json` lives outside the build directory; the
  builder is scoped to `target/` and never sees the rubric — it only ever sees the supervisor's
  engineered prompt. It can't teach to the test.
- **The critic is a different model with fresh context.** Same-model self-critique is known to
  plateau; an independent Opus pass on real evidence breaks that.
- **Evidence over self-report.** The orchestrator runs the checks and takes the screenshots.
  The supervisor judges those — never the builder's "it works."
- **Hard brakes.** All-pass, an iteration cap, or no net-new pass for N rounds. Never "the
  agent said it's done."
- **A project canon sets the bar.** `context.md` defines the taste standard and the anti-slop
  bans, so "premium" means something specific the supervisor can hold the build to.

## Quickstart

Requirements: [Bun](https://bun.sh), and the `claude` CLI on your `PATH`, signed in.

```bash
bun install
bun run setup                       # installs the Playwright Chromium build
bun run window                      # live dashboard at http://localhost:4179
bun run watch tasks/demo-landing    # in another terminal — drive the loop
```

The loop builds into `target/`, screenshots each round, and converges on the task's criteria.
Every run is recorded under `runs/<id>/` (state, screenshots, per-iteration evidence).

## Watch it two ways

- **Terminal** — a color-coded live feed: 🔨 builder and ⚖️ supervisor, each turn streaming as
  it happens (prose, tool calls, outputs), with the engineered re-prompt printed at each handoff.
- **Browser** — `http://localhost:4179`: an iteration navigator on the left; the selected round
  as two side-by-side columns (the worker's full session + its renders | the supervisor's
  reasoning + verdict table), with the re-prompt spanning beneath. Updates live.

## Define your own task

A task is a folder under `tasks/`:

```
tasks/<name>/
  TASK.md         the brief — what to build, in prose (the builder sees this)
  criteria.json   the locked grader — mechanical checks + visual criteria (the builder never sees it)
  context.md      the project canon — intent, audience, taste bar, constraints (the supervisor's standard)
  reference.png   optional — a target design for the supervisor to match
```

`criteria.json` mixes two kinds of criteria: `assert` (the orchestrator checks mechanically with
Playwright — selectors, text, console, viewport overflow) and `visual` (the supervisor judges
from the screenshots against `context.md`). Point the loop at it with
`bun run watch tasks/<name>`.

## Architecture

```
prompts/      builder.md, auditor.md — the two agents' system prompts
src/
  orchestrator.ts   the loop: spawn builder → snapshot → check → spawn supervisor → re-prompt
  claude.ts         headless `claude -p` wrapper, streams stream-json events
  browser.ts        Playwright: desktop + mobile screenshots, mechanical checks
  stream.ts         the live terminal renderer (two-color feed + handoff)
  transcript.ts     records the whole run as a chronological event log for the window
  task.ts           loads a task folder
  window/           Bun.serve dashboard + the live single-page UI
tasks/<name>/   a task: TASK.md, criteria.json, context.md, reference.png?
target/         the app the builder builds (ephemeral, its own git for diffs)
runs/<id>/      per-run record: state.json, events.json, per-iteration evidence
```

See [`SPEC.md`](./SPEC.md) for the full design and the research behind it.

## License

[CC BY-ND 4.0](./LICENSE)
