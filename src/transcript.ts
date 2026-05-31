import { writeFileSync } from "node:fs";
import { join } from "node:path";
import type { StreamEvent } from "./claude.ts";
import type { LiveEvent, Verdict } from "./types.ts";

// Records the whole loop as one chronological transcript on disk (events.json) so the Window
// can replay and live-render it: prompts handed between agents, each agent's prose + tool
// calls + outputs, verdicts, screenshots. The orchestrator feeds it; the Window reads it.

export class LiveLog {
  private events: LiveEvent[] = [];
  private seq = 0;
  private toolNames = new Map<string, string>();
  private readonly file: string;
  private flushTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(runDir: string) {
    this.file = join(runDir, "events.json");
    this.flush();
  }

  /** A prompt one agent hands to another. role="builder" → the worker received it;
   *  role="auditor" → the supervisor is sending it. */
  prompt(iter: number, role: "builder" | "auditor", text: string): void {
    this.add({ iter, role, kind: "prompt", text });
  }

  verdicts(iter: number, verdicts: Verdict[]): void {
    this.add({ iter, role: "auditor", kind: "verdicts", verdicts });
  }

  status(iter: number, text: string): void {
    this.add({ iter, role: "orchestrator", kind: "status", text });
  }

  screenshot(iter: number, path: string): void {
    this.add({ iter, role: "orchestrator", kind: "screenshot", text: path });
  }

  /** Normalize a raw stream-json event into transcript entries (prose, tool calls, notable outputs). */
  stream(iter: number, role: "builder" | "auditor", ev: StreamEvent): void {
    if (ev.type === "assistant") {
      for (const b of ev.message?.content ?? []) {
        if (b.type === "text" && b.text?.trim()) {
          this.add({ iter, role, kind: "text", text: b.text.trim() });
        } else if (b.type === "tool_use") {
          if (b.id && b.name) this.toolNames.set(b.id, b.name);
          this.add({ iter, role, kind: "tool_use", tool: b.name, detail: describeTool(b.name ?? "", b.input) });
        }
      }
    } else if (ev.type === "user") {
      for (const b of ev.message?.content ?? []) {
        if (b.type !== "tool_result") continue;
        const name = b.tool_use_id ? this.toolNames.get(b.tool_use_id) : undefined;
        const body = resultText(b.content);
        // Show errors always, and Bash output (interesting); suppress Read/Write/Edit echoes (noise).
        if (b.is_error) {
          this.add({ iter, role, kind: "tool_result", tool: name, text: truncate(body, 500), isError: true });
        } else if (name === "Bash" && body.trim()) {
          this.add({ iter, role, kind: "tool_result", tool: "Bash", text: truncate(body, 500) });
        }
      }
    }
  }

  private add(e: Omit<LiveEvent, "seq" | "ts">): void {
    this.events.push({ ...e, seq: this.seq++, ts: Date.now() });
    this.scheduleFlush();
  }

  private scheduleFlush(): void {
    if (this.flushTimer) return;
    this.flushTimer = setTimeout(() => {
      this.flushTimer = null;
      this.flush();
    }, 150);
  }

  flush(): void {
    writeFileSync(this.file, JSON.stringify(this.events));
  }
}

// ── plain (no-ANSI) formatters for the web transcript ───────────────────────────

function describeTool(name: string, input: unknown): string {
  const i = (input ?? {}) as Record<string, unknown>;
  const base = (p: unknown) => (typeof p === "string" ? p.split("/").pop() ?? p : "");
  switch (name) {
    case "Read":
      return String(base(i.file_path));
    case "Write": {
      const len = typeof i.content === "string" ? i.content.length : 0;
      return `${base(i.file_path)} (${fmtBytes(len)})`;
    }
    case "Edit":
    case "MultiEdit":
      return String(base(i.file_path));
    case "Bash":
      return `$ ${truncate(String(i.command ?? "").replace(/\s+/g, " "), 120)}`;
    case "Glob":
    case "Grep":
      return String(i.pattern ?? "");
    default:
      return truncate(JSON.stringify(i), 80);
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
