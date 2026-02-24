/**
 * DevGuard Governance Auditor — OpenClaw Plugin
 *
 * Registers three hooks with the OpenClaw gateway:
 *
 *   before_agent_start → load config + initialise audit logger
 *   before_tool_call   → run the 4-stage governance pipeline; block if needed
 *   agent_end          → write session-summary audit entry
 *
 * Hook return contract (OpenClawPluginApi):
 *   { block: true, blockReason: "..." }  → OpenClaw prevents tool execution
 *   { params: event.params }             → OpenClaw allows (with possibly modified params)
 *   undefined                            → same as allow with original params
 */

import type { OpenClawPluginApi } from "openclaw/plugin-sdk";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";

// ── Resolve paths relative to this plugin file ──────────────────────────────

const __filename = fileURLToPath(import.meta.url);
const __dir = dirname(__filename);
const AUDITOR_ROOT = resolve(__dir, "..");   // governance-auditor/

// ── Lazy-loaded references (populated on before_agent_start) ────────────────

let _config:       Awaited<ReturnType<typeof loadConfig>>      | null = null;
let _loggerReady = false;

// ── Dynamic imports (governance-auditor is ESM + tsx) ──────────────────────

async function loadConfig() {
  const { loadAgentConfig } = await import(`${AUDITOR_ROOT}/gateway/config-loader.ts`);
  return loadAgentConfig(resolve(AUDITOR_ROOT, "agent.config.json"));
}

async function initLogger(logPath: string, sessionId: string) {
  const { initAuditLogger } = await import(`${AUDITOR_ROOT}/auditor/audit-logger.ts`);
  initAuditLogger(logPath, sessionId);
}

async function writeSummary(decision: string, reasons: string[], metadata?: Record<string, unknown>) {
  const { writeAuditEntry } = await import(`${AUDITOR_ROOT}/auditor/audit-logger.ts`);
  writeAuditEntry({
    event: "session_summary",
    decision: decision as "APPROVED",
    decisionReasons: reasons,
    metadata,
  });
}

async function runPipeline(
  userPrompt: string,
  toolName: string,
  params: Record<string, unknown>,
) {
  const { runAuditPipeline } = await import(`${AUDITOR_ROOT}/auditor/index.ts`);
  if (!_config) throw new Error("DevGuard: config not loaded");
  return runAuditPipeline({ userPrompt, toolName, params, config: _config });
}

// ── Session state ──────────────────────────────────────────────────────────

interface SessionStats {
  sessionId: string;
  startedAt: number;
  totalCalls: number;
  blocked: number;
  approved: number;
  rewritten: number;
  approvedWithWarning: number;
}

let _stats: SessionStats = {
  sessionId: "",
  startedAt: Date.now(),
  totalCalls: 0,
  blocked: 0,
  approved: 0,
  rewritten: 0,
  approvedWithWarning: 0,
};

// ── Plugin registration ────────────────────────────────────────────────────

export default function register(api: OpenClawPluginApi) {

  // ── Hook 1: before_agent_start ──────────────────────────────────────────
  api.on("before_agent_start", async (_event, ctx) => {
    const sessionId = (ctx as Record<string, unknown>)?.sessionKey as string
      ?? randomUUID();

    _stats = {
      sessionId,
      startedAt: Date.now(),
      totalCalls: 0,
      blocked: 0,
      approved: 0,
      rewritten: 0,
      approvedWithWarning: 0,
    };

    try {
      _config = await loadConfig();
    } catch (err) {
      api.logger.error(`[DevGuard] Failed to load agent.config.json: ${err}`);
      // fail-closed: config is required
      return { block: true, blockReason: "DevGuard: failed to load governance config" };
    }

    const logPath = resolve(AUDITOR_ROOT, "audit", "audit.log.jsonl");

    try {
      await initLogger(logPath, sessionId);
      _loggerReady = true;
    } catch (err) {
      api.logger.warn(`[DevGuard] Audit logger init failed: ${err}. Continuing without log.`);
    }

    api.logger.info(
      `[DevGuard] Governance Auditor active. ` +
      `agent=${_config.agentId} workspace=${_config.workspaceRoot} ` +
      `riskThresholds=${JSON.stringify(_config.riskThreshold)} session=${sessionId}`
    );
  });

  // ── Hook 2: before_tool_call ────────────────────────────────────────────
  api.on("before_tool_call", async (event, ctx) => {
    _stats.totalCalls++;

    const toolName = event.toolName;
    const params   = (event.params ?? {}) as Record<string, unknown>;

    // Extract user-level prompt from context (best-effort)
    const userPrompt: string =
      (ctx as Record<string, unknown>)?.intentTokenRaw as string
      ?? (params["prompt"] as string)
      ?? (params["userInput"] as string)
      ?? `tool=${toolName}`;

    // Fail-closed if config not loaded
    if (!_config) {
      api.logger.error("[DevGuard] Config not ready — blocking tool call");
      _stats.blocked++;
      return { block: true, blockReason: "DevGuard: governance config not loaded" };
    }

    let result: Awaited<ReturnType<typeof runPipeline>>;

    try {
      result = await runPipeline(userPrompt, toolName, params);
    } catch (err) {
      // Fail-closed on any unexpected pipeline error
      api.logger.error(`[DevGuard] Pipeline error for tool=${toolName}: ${err}`);
      _stats.blocked++;
      return { block: true, blockReason: `DevGuard: governance pipeline error — ${err}` };
    }

    if (result.decision === "BLOCKED") {
      _stats.blocked++;
      api.logger.warn(
        `[DevGuard] BLOCKED tool=${toolName} reason=${result.blockReason}`
      );
      return { block: true, blockReason: result.blockReason ?? "DevGuard: blocked by governance policy" };
    }

    // Log warnings even for approved/rewritten calls
    if (result.warnings.length > 0) {
      api.logger.warn(
        `[DevGuard] ${result.decision} tool=${toolName} warnings=${result.warnings.join(" | ")}`
      );
    } else {
      api.logger.info(
        `[DevGuard] ${result.decision} tool=${toolName}`
      );
    }

    if (result.decision === "APPROVED") _stats.approved++;
    else if (result.decision === "REWRITTEN") _stats.rewritten++;
    else if (result.decision === "APPROVED_WITH_WARNING") _stats.approvedWithWarning++;

    // Return (possibly rewritten) params
    return { params: result.params };
  });

  // ── Hook 3: agent_end ───────────────────────────────────────────────────
  api.on("agent_end", async (_event, _ctx) => {
    const durationMs = Date.now() - _stats.startedAt;

    api.logger.info(
      `[DevGuard] Session ended. ` +
      `total=${_stats.totalCalls} approved=${_stats.approved} ` +
      `blocked=${_stats.blocked} rewritten=${_stats.rewritten} ` +
      `warnings=${_stats.approvedWithWarning} durationMs=${durationMs}`
    );

    if (_loggerReady) {
      try {
        await writeSummary("APPROVED", ["session_end"], {
          sessionId: _stats.sessionId,
          totalCalls: _stats.totalCalls,
          approved: _stats.approved,
          blocked: _stats.blocked,
          rewritten: _stats.rewritten,
          approvedWithWarning: _stats.approvedWithWarning,
          durationMs,
        });
      } catch (err) {
        api.logger.warn(`[DevGuard] Failed to write session summary: ${err}`);
      }
    }
  });
}
