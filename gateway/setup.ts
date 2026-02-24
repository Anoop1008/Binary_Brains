/**
 * Gateway Setup
 *
 * Loads agent.config.json, initialises the audit logger, prints the
 * active configuration, and validates the workspace structure.
 *
 * Run before starting the OpenClaw gateway:
 *   node --import tsx gateway/setup.ts
 */

import { existsSync, mkdirSync } from "fs";
import { resolve } from "path";
import { loadConfig } from "./config-loader.ts";
import { initAuditLogger } from "../auditor/audit-logger.ts";
import { C } from "../demos/colors.ts";

export function setupGateway() {
  // ── Load config ──────────────────────────────────────────────────────────
  const configPath = resolve("agent.config.json");
  const config = loadConfig(configPath);

  // ── Init audit logger ────────────────────────────────────────────────────
  const sessionId = `session-${Date.now()}`;
  mkdirSync(resolve("audit"), { recursive: true });
  initAuditLogger(config.auditLogPath, sessionId);

  // ── Validate workspace ───────────────────────────────────────────────────
  const workspaceExists = existsSync(config.workspaceRoot);

  // ── Print startup banner ─────────────────────────────────────────────────
  const bar = "═".repeat(62);
  console.log(`\n${C.cyan}${C.bold}╔${bar}╗`);
  console.log(`║  AI Governance & Risk Auditor — Claw & Shield 2026        ║`);
  console.log(`╚${bar}╝${C.reset}\n`);

  const row = (label: string, value: string) =>
    console.log(`  ${C.dim}${label.padEnd(24)}${C.reset}${C.brightWhite}${value}${C.reset}`);

  row("Domain", config.domain);
  row("Agent Name", config.agentName);
  row("Agent ID", config.agentId);
  row("Workspace", config.workspaceRoot + (workspaceExists ? ` ${C.brightGreen}✓${C.reset}` : ` ${C.brightRed}✗ NOT FOUND${C.reset}`));
  row("Allowed Dirs", config.allowedDirs.join(", "));
  row("Active Tools", `[${config.activeTools.join(", ")}]`);
  row("Protected Patterns", config.protectedPatterns.slice(0, 4).join(", ") + (config.protectedPatterns.length > 4 ? " …" : ""));
  row("Risk Threshold", `auto-block ≥ ${config.riskThreshold.autoBlock}, warn ≥ ${config.riskThreshold.autoApprove}`);
  row("Delegation", config.delegationEnabled ? `${C.brightGreen}enabled${C.reset}` : `${C.yellow}disabled${C.reset}`);
  row("Audit Log", config.auditLogPath);
  row("Session ID", sessionId);

  console.log(`\n${C.green}${C.bold}  ✓ Auditor pipeline ready. Gateway can start.${C.reset}\n`);

  if (!workspaceExists) {
    console.warn(`  ${C.yellow}⚠ Workspace directory not found — creating sample workspace…${C.reset}`);
    mkdirSync(config.workspaceRoot, { recursive: true });
  }

  return { config, sessionId };
}

// Direct run: node --import tsx gateway/setup.ts
if (process.argv[1]?.replace(/\\/g, "/").endsWith("gateway/setup.ts")) {
  setupGateway();
}
