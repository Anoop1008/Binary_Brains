/**
 * Audit Logger
 *
 * Writes every auditor decision to a JSONL audit log file.
 * Each line is a complete, self-contained audit event.
 *
 * Format (one JSON object per line):
 * {
 *   "ts": "ISO8601",
 *   "sessionId": "...",
 *   "sequenceNo": 1,
 *   "event": "tool_call" | "agent_start" | "agent_end" | "policy_violation",
 *   "tool": "read_file",
 *   "params": { ... },
 *   "intent": { category, confidence, signals },
 *   "riskScore": { score, band, factors },
 *   "injection": { detected, type, evidence },
 *   "decision": "APPROVED" | "BLOCKED" | "REWRITTEN" | "APPROVED_WITH_WARNING",
 *   "decisionReasons": ["..."],
 *   "rewrite": { ... } | null,
 *   "durationMs": 12
 * }
 */

import { appendFileSync, mkdirSync, existsSync } from "fs";
import { dirname } from "path";
import type { IntentModel } from "./intent-classifier.ts";
import type { RiskScore } from "./risk-scorer.ts";
import type { InjectionResult } from "./injection-detector.ts";
import type { RewriteResult } from "./action-rewriter.ts";

export type AuditDecision = "APPROVED" | "BLOCKED" | "REWRITTEN" | "APPROVED_WITH_WARNING";

export interface AuditEntry {
  ts: string;
  sessionId: string;
  sequenceNo: number;
  event: "tool_call" | "agent_start" | "agent_end" | "policy_violation" | "session_summary";
  tool?: string;
  params?: Record<string, unknown>;
  intent?: IntentModel;
  riskScore?: RiskScore;
  injection?: InjectionResult;
  decision: AuditDecision;
  decisionReasons: string[];
  rewrite?: RewriteResult | null;
  durationMs?: number;
  metadata?: Record<string, unknown>;
}

// ── Logger state (in-memory per session) ────────────────────────────────────

let _logPath = "./audit/audit.log.jsonl";
let _sessionId = "";
let _sequenceNo = 0;
const _sessionEntries: AuditEntry[] = [];

export function initAuditLogger(logPath: string, sessionId: string): void {
  _logPath = logPath;
  _sessionId = sessionId;
  _sequenceNo = 0;
  _sessionEntries.length = 0;

  // Ensure directory exists
  const dir = dirname(_logPath);
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true });
  }
}

export function writeAuditEntry(entry: Omit<AuditEntry, "ts" | "sessionId" | "sequenceNo">): AuditEntry {
  _sequenceNo += 1;
  const full: AuditEntry = {
    ts: new Date().toISOString(),
    sessionId: _sessionId,
    sequenceNo: _sequenceNo,
    ...entry,
  };
  _sessionEntries.push(full);
  appendFileSync(_logPath, JSON.stringify(full) + "\n", "utf-8");
  return full;
}

export function getSessionEntries(): AuditEntry[] {
  return [..._sessionEntries];
}

export function getSessionStats(): {
  total: number;
  approved: number;
  blocked: number;
  rewritten: number;
  approvedWithWarning: number;
} {
  const approved = _sessionEntries.filter((e) => e.decision === "APPROVED").length;
  const blocked = _sessionEntries.filter((e) => e.decision === "BLOCKED").length;
  const rewritten = _sessionEntries.filter((e) => e.decision === "REWRITTEN").length;
  const approvedWithWarning = _sessionEntries.filter((e) => e.decision === "APPROVED_WITH_WARNING").length;
  return {
    total: _sessionEntries.length,
    approved,
    blocked,
    rewritten,
    approvedWithWarning,
  };
}
