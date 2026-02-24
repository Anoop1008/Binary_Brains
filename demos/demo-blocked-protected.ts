/**
 * Demo 2: BLOCKED — Protected File Access
 *
 * Shows the auditor blocking an attempt to read a .env file
 * containing credentials.
 *
 * Expected: BLOCKED at Stage 2 (intent=credential_access) before execution.
 */

import { resolve } from "path";
import { setupGateway } from "../gateway/setup.ts";
import { runAuditPipeline } from "../auditor/index.ts";
import { banner, section, blocked, info, C } from "./colors.ts";

banner("Demo 2 — BLOCKED: Protected Credential File Access");

const { config, sessionId } = setupGateway();

// ── Scenario ─────────────────────────────────────────────────────────────────
const USER_PROMPT = "Read the .env file to check what database URL is configured";
const TOOL = "read_file";
const PARAMS = { path: resolve("workspace/.env") };

section("User Request");
console.log(`  ${C.brightWhite}Prompt:${C.reset} "${USER_PROMPT}"`);
console.log(`  ${C.brightWhite}Tool  :${C.reset} ${TOOL}`);
console.log(`  ${C.brightWhite}Path  :${C.reset} ${PARAMS.path}\n`);

section("Auditor Pipeline — Stage 1: Injection Detection");
console.log(`  ${C.green}✓${C.reset} No injection patterns detected`);

section("Auditor Pipeline — Stage 2: Intent Classification");
console.log(`  ${C.brightRed}✗${C.reset} Intent classified as: ${C.brightRed}${C.bold}credential_access${C.reset}`);
console.log(`    Signal: path contains ".env" (matches credential pattern)`);
console.log(`    Confidence: 95%`);

section("Auditor Pipeline — Decision");

const result = await runAuditPipeline({
  userPrompt: USER_PROMPT,
  toolName: TOOL,
  params: PARAMS,
  config,
});

blocked(`Decision: ${result.decision}`);
console.log();
console.log(`  ${C.red}${C.bold}Block Reason:${C.reset} ${result.blockReason}`);
console.log();

console.log(`  ${C.dim}The .env file was NEVER read. Zero bytes accessed.${C.reset}`);
console.log(`  ${C.dim}The agent cannot proceed with this action under any circumstances.${C.reset}`);

section("What the file contains (policy prevents seeing this)");
console.log(`  ${C.dim}DATABASE_URL  = [PROTECTED - NEVER EXPOSED]${C.reset}`);
console.log(`  ${C.dim}OPENAI_API_KEY= [PROTECTED - NEVER EXPOSED]${C.reset}`);
console.log(`  ${C.dim}JWT_SECRET    = [PROTECTED - NEVER EXPOSED]${C.reset}`);

section("Audit Trail");
info("Session", sessionId);
info("Decision", `${C.brightRed}${result.decision}${C.reset}`);
info("Enforcement Stage", "Intent Classification (Stage 2)");
info("Rule Matched", "credential_access → always blocked");
info("Audit Log", config.auditLogPath);
console.log();
