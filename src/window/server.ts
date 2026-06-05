import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

const HERE = import.meta.dir;
const ROOT = resolve(HERE, "../..");
const RUNS = join(ROOT, "runs");
const PORT = 4179;

Bun.serve({
  port: PORT,
  async fetch(req) {
    const path = new URL(req.url).pathname;

    if (path === "/") return new Response(Bun.file(join(HERE, "index.html")));

    if (path === "/api/state") {
      const latest = join(RUNS, "latest.txt");
      if (!existsSync(latest)) return Response.json({ none: true });
      const id = readFileSync(latest, "utf8").trim();
      const stateFile = join(RUNS, id, "state.json");
      if (!existsSync(stateFile)) return Response.json({ none: true });
      return Response.json({ id, state: JSON.parse(readFileSync(stateFile, "utf8")) });
    }

    // The live conversation: run state (header/metrics/criteria) + the full event transcript.
    if (path === "/api/live") {
      const latest = join(RUNS, "latest.txt");
      if (!existsSync(latest)) return Response.json({ none: true });
      const id = readFileSync(latest, "utf8").trim();
      const stateFile = join(RUNS, id, "state.json");
      const eventsFile = join(RUNS, id, "events.json");
      const state = existsSync(stateFile) ? JSON.parse(readFileSync(stateFile, "utf8")) : null;
      const events = existsSync(eventsFile) ? JSON.parse(readFileSync(eventsFile, "utf8")) : [];
      return Response.json({ id, state, events });
    }

    if (path.startsWith("/runs/")) {
      const full = join(RUNS, decodeURIComponent(path.slice("/runs/".length)));
      if (!full.startsWith(RUNS)) return new Response("forbidden", { status: 403 });
      const file = Bun.file(full);
      if (await file.exists()) return new Response(file);
      return new Response("not found", { status: 404 });
    }

    return new Response("not found", { status: 404 });
  },
});

console.log(`✦ Forge Window → http://localhost:${PORT}`);
