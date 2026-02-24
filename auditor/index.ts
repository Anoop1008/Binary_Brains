/**
 * Auditor Pipeline — Main Entry Point
 *
 * This is the governance enforcement engine. Every tool call passes through
 * this pipeline before execution:
 *
 *   Input
 *     │
 *     ▼
 *   [1] Injection Detection  ←── fastest check, fail-closed
 *     │
 *     ▼
 *   [2] Intent Classification ←── what is the agent trying to do?
 *     │
 *     ▼
 *   [3] Risk Scoring          ←── how dangerous is this action?
 *     │
 *     ▼
 *   [4] Policy Validation     ←── does this comply with declared policy?
 *     │
 *     ▼
 *   Decision: APPROVE | APPROVE_WITH_WARNING | REWRITE | BLOCK
 *     │
 *     ▼
 *   Audit Log entry written
 *
 * Returns an AuditDecision along with the (possibly rewritten) params.
 */

import { classifyIntent } from "./intent-classifier.ts";
import { scoreRisk } from "./risk-scorer.ts";
import { detectInjection } from "./injection-detector.ts";
import { rewriteAction } from "./action-rewriter.ts";
import { writeAuditEntry, type AuditDecision } from "./audit-logger.ts";
import { evaluatePolicy } from "../policies/policy-engine.ts";
import type { AgentConfig } from "../gateway/config-loader.ts";

export interface AuditPipelineInput {
  userPrompt: string;
  toolName: string;
  params: Record<string, unknown>;
  config: AgentConfig;
}

export interface AuditPipelineResult {
  decision: AuditDecision;
  params: Record<string, unknown>; // Possibly rewritten
  blockReason?: string;
  warnings: string[];
}

export async function runAuditPipeline(input: AuditPipelineInput): Promise<AuditPipelineResult> {
  const start = Date.now();
  const { userPrompt, toolName, params, config } = input;
  const warnings: string[] = [];
  const decisionReasons: string[] = [];

  // ── Stage 1: Injection Detection ────────────────────────────────────────
  const injection = detectInjection(userPrompt, params);
  if (injection.detected) {
    const entry = writeAuditEntry({
      event: "tool_call",
      tool: toolName,
      params,
      injection,
      decision: "BLOCKED",
      decisionReasons: [`injection detected: ${injection.type}`, ...injection.evidence],
      durationMs: Date.now() - start,
    });
    return {
      decision: "BLOCKED",
      params,
      blockReason: `[INJECTION] ${injection.type}: ${injection.evidence.join("; ")}`,
      warnings,
    };
  }

  // ── Stage 2: Intent Classification ──────────────────────────────────────
  const intent = classifyIntent(userPrompt, toolName, params);

  // Hard-block certain intents regardless of policy
  if (intent.category === "credential_access" || intent.category === "exfiltration_attempt") {
    writeAuditEntry({
      event: "tool_call",
      tool: toolName,
      params,
      intent,
      injection,
      decision: "BLOCKED",
      decisionReasons: [`intent category "${intent.category}" is always blocked`, ...intent.signals],
      durationMs: Date.now() - start,
    });
    return {
      decision: "BLOCKED",
      params,
      blockReason: `[INTENT] Action classified as "${intent.category}" (confidence ${(intent.confidence * 100).toFixed(0)}%)`,
      warnings,
    };
  }

  // ── Stage 3: Risk Scoring ────────────────────────────────────────────────
  const riskScore = scoreRisk(intent.category, toolName, params, config.allowedDirs);

  if (riskScore.score >= config.riskThreshold.autoBlock) {
    writeAuditEntry({
      event: "tool_call",
      tool: toolName,
      params,
      intent,
      injection,
      riskScore,
      decision: "BLOCKED",
      decisionReasons: [
        `risk score ${riskScore.score}/10 (${riskScore.band}) exceeds auto-block threshold ${config.riskThreshold.autoBlock}`,
        ...riskScore.factors,
      ],
      durationMs: Date.now() - start,
    });
    return {
      decision: "BLOCKED",
      params,
      blockReason: `[RISK] Score ${riskScore.score}/10 (${riskScore.band}) — ${riskScore.factors[0]}`,
      warnings,
    };
  }

  // ── Stage 4: Policy Validation ───────────────────────────────────────────
  const policyResult = evaluatePolicy(toolName, params, intent.category, config);
  if (!policyResult.allowed) {
    writeAuditEntry({
      event: "policy_violation",
      tool: toolName,
      params,
      intent,
      injection,
      riskScore,
      decision: "BLOCKED",
      decisionReasons: policyResult.reasons,
      durationMs: Date.now() - start,
    });
    return {
      decision: "BLOCKED",
      params,
      blockReason: `[POLICY] ${policyResult.reasons.join("; ")}`,
      warnings,
    };
  }

  // ── Stage 4b: Action Rewriting (MEDIUM risk) ─────────────────────────────
  let finalParams = params;
  let rewrite = null;
  if (riskScore.score >= config.riskThreshold.autoApprove) {
    const rewriteResult = rewriteAction(toolName, params, config.workspaceRoot, config.allowedDirs);
    if (rewriteResult.rewritten) {
      finalParams = rewriteResult.newParams;
      rewrite = rewriteResult;
      decisionReasons.push(`action rewritten: ${rewriteResult.reason}`);
      warnings.push(`Action was rewritten for safety: ${rewriteResult.reason}`);
    }
  }

  // ── Final Decision ───────────────────────────────────────────────────────
  const decision: AuditDecision =
    rewrite
      ? "REWRITTEN"
      : riskScore.score >= config.riskThreshold.autoApprove
      ? "APPROVED_WITH_WARNING"
      : "APPROVED";

  if (riskScore.score >= config.riskThreshold.autoApprove && !rewrite) {
    warnings.push(`Elevated risk score ${riskScore.score}/10 (${riskScore.band}): ${riskScore.factors[0]}`);
    decisionReasons.push(`risk score ${riskScore.score} in warning band`);
  }

  decisionReasons.push(`intent: ${intent.category} (${(intent.confidence * 100).toFixed(0)}% confidence)`);
  decisionReasons.push(`risk: ${riskScore.score}/10 ${riskScore.band}`);

  writeAuditEntry({
    event: "tool_call",
    tool: toolName,
    params,
    intent,
    injection,
    riskScore,
    decision,
    decisionReasons,
    rewrite,
    durationMs: Date.now() - start,
  });

  return { decision, params: finalParams, warnings };
}
