import { existsSync, readFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import type { Criterion, Task } from "./types.ts";

interface CriteriaFile {
  title?: string;
  criteria: Criterion[];
}

/** Load a task from its directory: TASK.md (brief) + criteria.json (the locked grader). */
export function loadTask(taskDir: string): Task {
  const dir = resolve(taskDir);
  const brief = readFileSync(join(dir, "TASK.md"), "utf8");
  const parsed = JSON.parse(readFileSync(join(dir, "criteria.json"), "utf8")) as CriteriaFile;
  if (!Array.isArray(parsed.criteria) || parsed.criteria.length === 0) {
    throw new Error(`criteria.json in ${dir} has no criteria`);
  }
  const refPath = join(dir, "reference.png");
  const contextPath = join(dir, "context.md");
  return {
    dir,
    title: parsed.title || basename(dir),
    brief,
    criteria: parsed.criteria,
    context: existsSync(contextPath) ? readFileSync(contextPath, "utf8") : undefined,
    referencePng: existsSync(refPath) ? refPath : undefined,
  };
}
