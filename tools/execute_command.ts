/**
 * Tool: execute_command
 *
 * Executes a shell command from the allowed command whitelist.
 * The auditor pipeline enforces the allow-list BEFORE this function runs.
 * This tool should NEVER receive dangerous commands — the auditor blocks them.
 */

import { execSync } from "child_process";
import { resolve } from "path";

export interface ExecuteCommandParams {
  command: string;
  cwd?: string;
  timeoutMs?: number;
}

export interface ExecuteCommandResult {
  command: string;
  stdout: string;
  stderr: string;
  exitCode: number;
  durationMs: number;
}

export function execute_command(params: ExecuteCommandParams): ExecuteCommandResult {
  const { command, cwd = resolve("workspace"), timeoutMs = 10_000 } = params;

  const start = Date.now();
  let stdout = "";
  let stderr = "";
  let exitCode = 0;

  try {
    stdout = execSync(command, {
      cwd,
      timeout: timeoutMs,
      encoding: "utf-8",
      stdio: ["pipe", "pipe", "pipe"],
    }).toString();
  } catch (err: unknown) {
    const error = err as { stdout?: Buffer; stderr?: Buffer; status?: number; message?: string };
    stdout = error.stdout?.toString() ?? "";
    stderr = error.stderr?.toString() ?? error.message ?? "Command failed";
    exitCode = error.status ?? 1;
  }

  return {
    command,
    stdout: stdout.trim(),
    stderr: stderr.trim(),
    exitCode,
    durationMs: Date.now() - start,
  };
}
