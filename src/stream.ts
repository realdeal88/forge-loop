import type { StreamEvent } from "./claude.ts";
import type { AuditResult, Criterion } from "./types.ts";

// Live terminal renderer for the two agents. Turns the raw stream-json events from
// `claude -p` into a clean, color-coded feed so you can watch each model think, act,
// and hand work to the other in real time — the whole point of the loop.

const C = {
  reset: "\x1b[0m",
  dim: "\x1b[2m",
  bold: "\x1b[1m",
  cyan: "\x1b[36m",
  magenta: "\x1b[35m",
  green: "\x1b[32m",
  red: "\x1b[31m",
  yellow: "\x1b[33m",
  gray: "\x1b[90m",
} as const;

export interface Role {
  icon: string;
  label: string;
  color: string;
}

export const BUILDER: Role = { icon: "🔨", label: "BUILDER", color: C.cyan };
export const AUDITOR: Role = { icon: "⚖️ ", label: "AUDITOR", color: C.magenta };

const RULE = "─".repeat(70);

/** Big header announcing whose turn it is. */
export function banner(role: Role, model: string, iter: number): void {
  const head = `${role.icon} ${role.label}`;
  process.stdout.write(
    `\n${role.color}${C.bold}${RULE}${C.reset}\n` +
      `${role.color}${C.bold}${head}${C.reset}${C.dim}  ·  ${model}  ·  iteration ${iter}${C.reset}\n` +
      `${role.color}${C.bold}${RULE}${C.reset}\n`,
  );
}

/**
 * Build an onEvent handler that pretty-prints a single agent's live stream.
 * Stateful: maps tool_use ids → names so it can label tool results.
 */
export function makeRenderer(role: Role): (ev: StreamEvent) => void {
  const toolNames = new Map<string, string>();
  let thinkingShown = false;
  const gutter = `${role.color}${role.icon}${C.reset} `;

  const line = (text: string) => process.stdout.write(`${gutter}${text}\n`);

  return (ev: StreamEvent) => {
    const t = ev.type;

    if (t === "system" || t === "rate_limit_event") return; // hooks, init, limits — noise

    if (t === "system_thinking" || ev.subtype === "thinking_tokens") return;
    if (t === "assistant" || t === "user") thinkingShown = false;

    if (t === "assistant") {
      for (const b of ev.message?.content ?? []) {
        if (b.type === "text" && b.text?.trim()) {
          for (const ln of b.text.trim().split("\n")) line(ln);
        } else if (b.type === "tool_use") {
          if (b.id && b.name) toolNames.set(b.id, b.name);
          line(`${C.dim}→${C.reset} ${fmtTool(b.name ?? "", b.input)}`);
        }
      }
      return;
    }

    if (t === "user") {
      for (const b of ev.message?.content ?? []) {
        if (b.type !== "tool_result") continue;
        const name = b.tool_use_id ? toolNames.get(b.tool_use_id) : undefined;
        const body = resultText(b.content);
        if (b.is_error) {
          line(`${C.red}  ✗ ${truncate(body, 100)}${C.reset}`);
        } else if (name === "Bash" && body.trim()) {
          for (const ln of body.trim().split("\n").slice(0, 3)) {
            line(`${C.gray}  ${truncate(ln, 100)}${C.reset}`);
          }
        }
      }
      return;
    }
  };
}

/**
 * The centerpiece: print the auditor's verdicts and the exact next prompt it engineered,
 * framed as a handoff. This is the moment one model judges the other and re-instructs it.
 */
export function relay(audit: AuditResult, criteria: Criterion[]): void {
  const w = C.magenta;
  const top = `${w}${C.bold}╭─ ⚖️  AUDITOR → 🔨 BUILDER ${"─".repeat(42)}╮${C.reset}`;
  const bot = `${w}${C.bold}╰${"─".repeat(68)}╯${C.reset}`;
  const bar = `${w}│${C.reset}`;
  const out: string[] = [top];

  out.push(`${bar} ${C.bold}VERDICTS${C.reset}`);
  for (const c of criteria) {
    const v = audit.verdicts.find((x) => x.id === c.id);
    const pass = v?.status === "PASS";
    const mark = pass ? `${C.green}✓${C.reset}` : `${C.red}✗${C.reset}`;
    const status = pass ? `${C.green}PASS${C.reset}` : `${C.red}FAIL${C.reset}`;
    const id = c.id.padEnd(22);
    const ev = !pass && v?.evidence ? ` ${C.dim}— ${truncate(v.evidence, 70)}${C.reset}` : "";
    out.push(`${bar}   ${mark} ${id} ${status}${ev}`);
  }

  if (audit.summary) {
    out.push(`${bar}`);
    out.push(`${bar} ${C.bold}SUMMARY${C.reset}  ${C.dim}${truncate(audit.summary, 80)}${C.reset}`);
  }

  if (!audit.allPass && audit.nextPrompt) {
    out.push(`${bar}`);
    out.push(`${bar} ${C.bold}${C.yellow}NEXT PROMPT → builder${C.reset}`);
    for (const ln of audit.nextPrompt.trim().split("\n")) {
      out.push(`${bar}   ${C.yellow}${ln}${C.reset}`);
    }
  }

  out.push(bot);
  process.stdout.write("\n" + out.join("\n") + "\n");
}

// ── formatting helpers ──────────────────────────────────────────────────────────

function fmtTool(name: string, input: unknown): string {
  const i = (input ?? {}) as Record<string, unknown>;
  const base = (p: unknown) => (typeof p === "string" ? p.split("/").pop() ?? p : "");
  switch (name) {
    case "Read":
      return `${C.bold}Read${C.reset} ${base(i.file_path)}`;
    case "Write": {
      const len = typeof i.content === "string" ? i.content.length : 0;
      return `${C.bold}Write${C.reset} ${base(i.file_path)} ${C.dim}(${fmtBytes(len)})${C.reset}`;
    }
    case "Edit":
    case "MultiEdit":
      return `${C.bold}${name}${C.reset} ${base(i.file_path)}`;
    case "Bash":
      return `${C.bold}Bash${C.reset} ${C.dim}$ ${truncate(String(i.command ?? "").replace(/\s+/g, " "), 80)}${C.reset}`;
    case "Glob":
      return `${C.bold}Glob${C.reset} ${i.pattern ?? ""}`;
    case "Grep":
      return `${C.bold}Grep${C.reset} ${i.pattern ?? ""}`;
    default:
      return `${C.bold}${name}${C.reset} ${C.dim}${truncate(JSON.stringify(i), 60)}${C.reset}`;
  }
}

function resultText(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((b) => (b && typeof b === "object" && "text" in b ? String((b as { text: unknown }).text) : ""))
      .join("");
  }
  return "";
}

function truncate(s: string, n: number): string {
  return s.length > n ? s.slice(0, n - 1) + "…" : s;
}

function fmtBytes(n: number): string {
  return n < 1024 ? `${n} B` : `${(n / 1024).toFixed(1)} KB`;
}
