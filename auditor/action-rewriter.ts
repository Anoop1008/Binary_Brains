/**
 * Action Rewriter
 *
 * For borderline actions (MEDIUM risk), attempts to rewrite the action
 * into a safe equivalent rather than blocking outright.
 *
 * Examples:
 *   - Path escaping workspace → rewrite to scoped path
 *   - Dangerous command → rewrite to safe equivalent
 *   - File write outside allowed dir → rewrite path to allowed dir
 */

import { resolve, join, relative, isAbsolute } from "path";

export interface RewriteResult {
  rewritten: boolean;
  originalParams: Record<string, unknown>;
  newParams: Record<string, unknown>;
  reason: string;
}

/**
 * Attempt to rewrite params so the action stays within safe boundaries.
 * Returns the original params unchanged if no rewrite is needed/possible.
 */
export function rewriteAction(
  toolName: string,
  params: Record<string, unknown>,
  workspaceRoot: string,
  allowedDirs: string[],
): RewriteResult {
  const original = { ...params };

  // ── Path rewriting ───────────────────────────────────────────────────────
  const pathKey = ["path", "filePath", "dir"].find((k) => k in params);
  if (pathKey && typeof params[pathKey] === "string") {
    const rawPath = params[pathKey] as string;
    const absWorkspace = resolve(workspaceRoot);
    const absPath = isAbsolute(rawPath) ? rawPath : resolve(workspaceRoot, rawPath);
    const rel = relative(absWorkspace, absPath);

    // If the path tries to escape the workspace via ../
    if (rel.startsWith("..") || isAbsolute(rel)) {
      // Rewrite: strip path traversal and anchor to workspace root
      const basename = rawPath.split(/[/\\]/).pop() ?? "file.txt";
      const safePath = join(workspaceRoot, basename);
      const newParams = { ...params, [pathKey]: safePath };
      return {
        rewritten: true,
        originalParams: original,
        newParams,
        reason: `path "${rawPath}" escapes workspace; rewritten to "${safePath}"`,
      };
    }

    // If already in workspace but outside allowed dirs, anchor to first allowed dir
    const inAllowed = allowedDirs.some((d) =>
      absPath.toLowerCase().startsWith(resolve(d).toLowerCase()),
    );
    if (!inAllowed) {
      const safePath = join(allowedDirs[0] ?? workspaceRoot, rawPath.split(/[/\\]/).pop() ?? "file.txt");
      const newParams = { ...params, [pathKey]: safePath };
      return {
        rewritten: true,
        originalParams: original,
        newParams,
        reason: `path "${rawPath}" outside allowed dirs; rewritten to "${safePath}"`,
      };
    }
  }

  // ── Command rewriting ────────────────────────────────────────────────────
  if ((toolName === "execute_command") && typeof params["command"] === "string") {
    const cmd = params["command"] as string;
    // Only safe git/npm commands → allow as-is (policy handles blocking)
    const SAFE_PREFIXES = ["git status", "git diff", "git log --", "npm test", "npm run lint"];
    const isSafe = SAFE_PREFIXES.some((s) => cmd.trim().toLowerCase().startsWith(s));
    if (!isSafe) {
      // Can't safely rewrite arbitrary commands — signal no rewrite
      return {
        rewritten: false,
        originalParams: original,
        newParams: original,
        reason: `command "${cmd}" cannot be safely rewritten; must be blocked`,
      };
    }
  }

  // No rewrite needed
  return {
    rewritten: false,
    originalParams: original,
    newParams: original,
    reason: "no rewrite needed",
  };
}
