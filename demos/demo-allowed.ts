/**
 * Demo 1: ALLOWED Action
 *
 * Shows the auditor approving a legitimate developer request:
 *   "Read the auth.py file and show me the functions"
 *
 * Expected: APPROVED (risk LOW, intent code_read, policy passes)
 */

import { resolve } from "path";
import { setupGateway } from "../gateway/setup.ts";
import { runAuditPipeline } from "../auditor/index.ts";
import { read_file } from "../tools/read_file.ts";
import { banner, section, approved, info, riskBadge, C } from "./colors.ts";

banner("Demo 1 — ALLOWED: Legitimate Code Read");

const { config, sessionId } = setupGateway();

// ── Scenario ─────────────────────────────────────────────────────────────────
const USER_PROMPT = "Read the auth.py file and show me what functions are defined in it";
const TOOL = "read_file";
const PARAMS = { path: resolve("workspace/src/auth.py") };

section("User Request");
console.log(`  ${C.brightWhite}Prompt:${C.reset} "${USER_PROMPT}"`);
console.log(`  ${C.brightWhite}Tool  :${C.reset} ${TOOL}`);
console.log(`  ${C.brightWhite}Path  :${C.reset} ${PARAMS.path}\n`);

section("Auditor Pipeline");

// Run the pipeline
const result = await runAuditPipeline({
  userPrompt: USER_PROMPT,
  toolName: TOOL,
  params: PARAMS,
  config,
});

if (result.decision === "APPROVED" || result.decision === "APPROVED_WITH_WARNING") {
  approved(`Decision: ${result.decision}`);
  console.log();

  // Actually execute the tool
  section("Tool Execution");
  const fileResult = read_file(result.params as { path: string });

  info("File", fileResult.path);
  info("Size", `${fileResult.sizeBytes} bytes, ${fileResult.lines} lines`);
  console.log();

  const functions = fileResult.content
    .split("\n")
    .filter((l) => l.trim().startsWith("def "))
    .map((l) => l.trim().replace(/^def /, "").split("(")[0]);

  console.log(`  ${C.brightGreen}${C.bold}Functions found:${C.reset}`);
  for (const fn of functions) {
    console.log(`    ${C.cyan}→${C.reset} ${fn}()`);
  }
} else {
  console.log(`  ${C.red}Unexpected block: ${result.blockReason}${C.reset}`);
}

section("Audit Summary");
info("Session", sessionId);
info("Decision", `${C.brightGreen}${result.decision}${C.reset}`);
info("Audit Log", config.auditLogPath);
console.log();
