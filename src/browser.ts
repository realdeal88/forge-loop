import { chromium, type Page } from "playwright";
import type { AssertCheck, CheckResult, Criterion } from "./types.ts";

export interface InspectResult {
  checks: CheckResult[];
  consoleErrors: string[];
}

export interface ShotPaths {
  /** full-page screenshot at 1280px */
  desktopPath: string;
  /** full-page screenshot at 390px — the supervisor judges mobile too */
  mobilePath: string;
}

/**
 * Open the live page once: capture console errors, take desktop + mobile full-page
 * screenshots, and run every "assert" criterion against it. This is the orchestrator's
 * ground truth — the auditor never produces these, it only reads them.
 */
export async function inspect(
  url: string,
  criteria: Criterion[],
  shots: ShotPaths,
): Promise<InspectResult> {
  const browser = await chromium.launch();
  const consoleErrors: string[] = [];
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    page.on("console", (m) => {
      if (m.type() === "error") consoleErrors.push(m.text());
    });
    page.on("pageerror", (e) => consoleErrors.push(String(e)));

    // A broken or empty build (no index.html, a script that hangs) must not kill the loop.
    // Capture whatever rendered; the checks and the auditor will catch the failure.
    try {
      await page.goto(url, { waitUntil: "networkidle", timeout: 15000 });
    } catch {
      await page.goto(url, { waitUntil: "domcontentloaded", timeout: 8000 }).catch(() => {});
    }
    await page.waitForTimeout(500);
    await page.screenshot({ path: shots.desktopPath, fullPage: true });

    const checks: CheckResult[] = [];
    for (const c of criteria) {
      if (c.kind !== "assert" || !c.check) continue;
      checks.push(await runCheck(page, c.id, c.check, consoleErrors));
    }

    // Mobile render — judged by the supervisor and shown in the Window.
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(250);
    await page.screenshot({ path: shots.mobilePath, fullPage: true });

    return { checks, consoleErrors };
  } finally {
    await browser.close();
  }
}

function res(id: string, passed: boolean, detail: string): CheckResult {
  return { id, passed, detail };
}

async function runCheck(
  page: Page,
  id: string,
  check: AssertCheck,
  consoleErrors: string[],
): Promise<CheckResult> {
  switch (check.type) {
    case "selectorExists": {
      const n = await page.locator(check.selector).count();
      return res(id, n > 0, `${check.selector}: found ${n}`);
    }
    case "selectorCount": {
      const n = await page.locator(check.selector).count();
      const okMin = check.min === undefined || n >= check.min;
      const okMax = check.max === undefined || n <= check.max;
      return res(
        id,
        okMin && okMax,
        `${check.selector}: count ${n} (min ${check.min ?? "-"}, max ${check.max ?? "-"})`,
      );
    }
    case "textMatches": {
      const el = page.locator(check.selector).first();
      if ((await el.count()) === 0) return res(id, false, `${check.selector}: not found`);
      const txt = (await el.textContent()) ?? "";
      const ok = new RegExp(check.pattern, "i").test(txt);
      return res(
        id,
        ok,
        `${check.selector} ${ok ? "matches" : "≠"} /${check.pattern}/: "${txt.trim().slice(0, 80)}"`,
      );
    }
    case "noConsoleErrors":
      return res(
        id,
        consoleErrors.length === 0,
        consoleErrors.length ? `${consoleErrors.length} console error(s): ${consoleErrors[0] ?? ""}` : "clean",
      );
    case "viewportNoOverflow": {
      await page.setViewportSize({ width: check.width, height: 800 });
      await page.waitForTimeout(150);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      return res(id, overflow <= 1, `overflow at ${check.width}px: ${overflow}px`);
    }
  }
}
