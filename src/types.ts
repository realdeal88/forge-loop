export type CriterionKind = "assert" | "visual";

export interface Criterion {
  id: string;
  description: string;
  /** "assert" = the orchestrator checks it mechanically; "visual" = the auditor judges it from the screenshot. */
  kind: CriterionKind;
  /** For kind:"assert" — a Playwright check the orchestrator's runner understands (see checks.ts). */
  check?: AssertCheck;
}

/** A mechanical check the orchestrator runs against the live page. */
export type AssertCheck =
  | { type: "selectorExists"; selector: string }
  | { type: "selectorCount"; selector: string; min?: number; max?: number }
  | { type: "textMatches"; selector: string; pattern: string }
  | { type: "noConsoleErrors" }
  | { type: "viewportNoOverflow"; width: number };

export interface Task {
  dir: string;
  title: string;
  /** TASK.md contents — what to build, in prose. */
  brief: string;
  criteria: Criterion[];
  /** context.md contents — the project canon: intent, audience, taste bar, constraints.
   *  This is the supervisor's standard; the builder never sees it directly. */
  context?: string;
  /** Absolute path to a reference design PNG, if the task ships one. */
  referencePng?: string;
}

export interface Verdict {
  id: string;
  status: "PASS" | "FAIL";
  evidence: string;
}

export interface AuditResult {
  verdicts: Verdict[];
  allPass: boolean;
  summary: string;
  nextPrompt: string;
}

export interface CheckResult {
  id: string;
  passed: boolean;
  detail: string;
}

export interface IterationState {
  n: number;
  /** The exact prompt the builder received this iteration (initial brief, or the prior
   *  auditor's engineered re-prompt). Surfaced in the Window to show the chain. */
  promptUsed: string;
  builderSummary: string;
  builderTurns: number;
  builderCostUsd: number;
  builderMs: number;
  auditorCostUsd: number;
  auditorMs: number;
  /** path to the desktop screenshot, relative to the run dir */
  screenshot: string;
  /** path to the 390px mobile screenshot, relative to the run dir */
  screenshotMobile?: string;
  diff: string;
  checks: CheckResult[];
  audit: AuditResult;
  costUsd: number;
  ts: number;
}

/** A single entry in the live conversation transcript the Window renders. The whole loop —
 *  prompts handed between agents, each agent's prose + tool calls + outputs, verdicts,
 *  screenshots — is one chronological stream of these. */
export interface LiveEvent {
  seq: number;
  iter: number;
  /** builder = the worker; auditor = the supervisor; orchestrator = the harness itself. */
  role: "builder" | "auditor" | "orchestrator";
  kind: "prompt" | "text" | "tool_use" | "tool_result" | "verdicts" | "status" | "screenshot";
  /** prose, prompt body, tool output, status line, or screenshot path depending on kind. */
  text?: string;
  tool?: string;
  /** formatted tool input, e.g. "index.html (4.2 KB)" or "$ npx ..." */
  detail?: string;
  isError?: boolean;
  verdicts?: Verdict[];
  ts: number;
}

export interface RunState {
  id: string;
  task: string;
  title: string;
  status: "running" | "passed" | "stopped";
  stopReason?: string;
  iterations: IterationState[];
  criteria: Criterion[];
  referencePng?: string;
  startedAt: number;
  totalCostUsd: number;
  builderModel: string;
  auditorModel: string;
}
