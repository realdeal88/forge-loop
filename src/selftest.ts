// Agent-free smoke test of the Playwright inspection layer: serve a deliberately-flawed
// page and confirm the mechanical checks discriminate pass from fail, and the screenshot
// is produced. Run: bun run src/selftest.ts
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { inspect } from "./browser.ts";
import { loadTask } from "./task.ts";

const dir = mkdtempSync(join(tmpdir(), "forge-selftest-"));
// Has h1/p/a (pass), but NO viewport meta and a 120vw element (overflow) -> those fail.
writeFileSync(
  join(dir, "index.html"),
  `<!doctype html><html><head><meta charset="utf8"><title>t</title></head>
   <body style="margin:0">
     <h1>Ship features autonomously</h1>
     <p>Forge lets your team ship production features faster than ever, on autopilot.</p>
     <a href="#">Get started</a>
     <div style="width:120vw;height:8px"></div>
   </body></html>`,
);

const port = 4181;
const server = Bun.serve({
  port,
  async fetch(req) {
    let p = decodeURIComponent(new URL(req.url).pathname);
    if (p.endsWith("/")) p += "index.html";
    const f = Bun.file(join(dir, p));
    return (await f.exists()) ? new Response(f) : new Response("404", { status: 404 });
  },
});

const task = loadTask("tasks/demo-landing");
const desktopPath = join(dir, "desktop.png");
const mobilePath = join(dir, "mobile.png");
const { checks } = await inspect(`http://localhost:${port}`, task.criteria, { desktopPath, mobilePath });
for (const c of checks) console.log(`${c.passed ? "PASS" : "FAIL"}  ${c.id.padEnd(20)} ${c.detail}`);
console.log("\nshots written:", (await Bun.file(desktopPath).exists()) && (await Bun.file(mobilePath).exists()));
server.stop(true);
