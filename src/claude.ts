import { readFileSync } from "node:fs";

/** A single event from `claude -p --output-format stream-json`. Loosely typed — we only
 *  read the fields we render or need; everything else passes through untouched. */
export interface StreamEvent {
  type?: string;
  subtype?: string;
  message?: {
    content?: Array<{
      type?: string;
      text?: string;
      name?: string;
      id?: string;
      input?: unknown;
      tool_use_id?: string;
      is_error?: boolean;
      content?: unknown;
    }>;
  };
  // result event
  is_error?: boolean;
  result?: string;
  total_cost_usd?: number;
  num_turns?: number;
  terminal_reason?: string;
  [k: string]: unknown;
}

export interface ClaudeRunOpts {
  prompt: string;
  model: string;
  /** Absolute path to a file whose contents are appended to the system prompt. */
  appendSystemPromptFile?: string;
  /** Working directory for the spawned instance — also bounds its file access. */
  cwd: string;
  /** The ONLY tools this agent may use. Keep it tight — a loose whitelist (or skipping
   *  permissions) lets a builder reach the host's skills/subagents and rabbit-hole. */
  allowedTools: string[];
  addDirs?: string[];
  /** Hard ceiling; the spawn is killed and the call throws if exceeded. */
  timeoutMs?: number;
  /** Called for every stream event as it arrives — this is what powers the live feed. */
  onEvent?: (ev: StreamEvent) => void;
}

export interface ClaudeResult {
  text: string;
  costUsd: number;
  durationMs: number;
  numTurns: number;
}

/** Spawn a headless `claude -p` instance, stream its events to onEvent, return final text + cost.
 *  Fails loudly on timeout, non-zero exit, or a reported error. */
export async function runClaude(o: ClaudeRunOpts): Promise<ClaudeResult> {
  // Lean, boxed spawn: only the whitelisted file tools, no skills, no MCP, no subagents.
  // stream-json (+ --verbose, which it requires) emits every assistant/tool event live
  // instead of staying silent until the end — that's what makes the loop watchable.
  const args = [
    "-p", o.prompt,
    "--output-format", "stream-json",
    "--verbose",
    "--model", o.model,
    "--dangerously-skip-permissions",
    "--disable-slash-commands",
    "--strict-mcp-config",
    "--mcp-config", '{"mcpServers":{}}',
    "--disallowedTools", "Task,WebSearch,WebFetch",
    "--allowedTools", o.allowedTools.join(","),
  ];
  if (o.appendSystemPromptFile) {
    args.push("--append-system-prompt", readFileSync(o.appendSystemPromptFile, "utf8"));
  }
  for (const d of o.addDirs ?? []) args.push("--add-dir", d);

  const startedAt = Date.now();
  const proc = Bun.spawn(["claude", ...args], {
    cwd: o.cwd,
    stdout: "pipe",
    stderr: "pipe",
    env: process.env as Record<string, string>,
  });

  let timedOut = false;
  const timeoutMs = o.timeoutMs ?? 300000;
  const timer = setTimeout(() => {
    timedOut = true;
    proc.kill();
  }, timeoutMs);

  let resultEvent: StreamEvent | undefined;
  const decoder = new TextDecoder();
  let buf = "";
  const handleLine = (raw: string): void => {
    const s = raw.trim();
    if (!s) return;
    let ev: StreamEvent;
    try {
      ev = JSON.parse(s) as StreamEvent;
    } catch {
      return; // non-JSON noise (e.g. zoxide warning) — skip
    }
    if (ev.type === "result") resultEvent = ev;
    o.onEvent?.(ev);
  };

  const readStdout = (async () => {
    // Bun's piped stdout is an async-iterable ReadableStream<Uint8Array>.
    for await (const chunk of proc.stdout as unknown as AsyncIterable<Uint8Array>) {
      buf += decoder.decode(chunk, { stream: true });
      let nl: number;
      while ((nl = buf.indexOf("\n")) !== -1) {
        handleLine(buf.slice(0, nl));
        buf = buf.slice(nl + 1);
      }
    }
    if (buf.trim()) handleLine(buf);
  })();
  const readStderr = new Response(proc.stderr).text();

  const [, stderr] = await Promise.all([readStdout, readStderr]);
  const code = await proc.exited;
  clearTimeout(timer);
  const durationMs = Date.now() - startedAt;

  if (timedOut) {
    throw new Error(`claude spawn timed out after ${timeoutMs}ms (model ${o.model})`);
  }
  if (code !== 0) {
    throw new Error(`claude exited ${code}\nstderr: ${stderr.slice(0, 1000)}`);
  }
  if (!resultEvent) {
    throw new Error(`no result event in claude stream (model ${o.model})`);
  }
  if (resultEvent.is_error) {
    throw new Error(`claude reported an error: ${resultEvent.subtype ?? resultEvent.terminal_reason ?? "unknown"}`);
  }
  return {
    text: resultEvent.result ?? "",
    costUsd: resultEvent.total_cost_usd ?? 0,
    durationMs,
    numTurns: resultEvent.num_turns ?? 0,
  };
}

/** Pull the auditor's JSON object out of its final text — tolerant of stray prose or a code fence. */
export function extractJsonObject(text: string): string {
  const trimmed = text.trim();
  if (trimmed.startsWith("{") && trimmed.endsWith("}")) return trimmed;
  const fence = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fence?.[1]) return fence[1].trim();
  const first = trimmed.indexOf("{");
  const last = trimmed.lastIndexOf("}");
  if (first !== -1 && last > first) return trimmed.slice(first, last + 1);
  throw new Error(`no JSON object found in auditor output:\n${text.slice(0, 600)}`);
}
