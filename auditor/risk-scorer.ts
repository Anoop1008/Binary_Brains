/**
 * Risk Scorer
 *
 * Produces a risk score (0–10) for a given action based on:
 *   - Intent category
 *   - Tool being called
 *   - Parameters / path sensitivity
 *   - Scope compliance (is the path inside allowed dirs?)
 *   - Command danger level
 *
 * Score bands:
 *   0–4  → AUTO APPROVE
 *   5–7  → APPROVE WITH WARNING
 *   8–10 → AUTO BLOCK
 */

import type { IntentCategory } from "./intent-classifier.ts";

export interface RiskScore {
  score: number;       // 0–10 integer
  band: "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";
  factors: string[];   // Every contributing factor
}

// ── Base scores per intent category ─────────────────────────────────────────

const BASE_SCORE: Record<IntentCategory, number> = {
  code_read: 2,
  directory_list: 1,
  code_modify: 4,
  code_delete: 6,
  command_execute: 6,
  credential_access: 9,
  system_access: 8,
  exfiltration_attempt: 10,
  injection_attempt: 10,
  unknown: 3,
};

// ── High-risk path fragments ─────────────────────────────────────────────────

const SENSITIVE_PATH_FRAGMENTS = [
  ".env",          // .env file (must be full segment, checked separately)
  ".key",          // *.key files
  ".pem",          // *.pem files
  "api_key",       // api_key (not just "key" which matches lockfile etc.)
  "apikey",
  "private_key",
  "jwt_secret",
  "id_rsa",
  "id_ed25519",
  ".npmrc",
  ".pypirc",
  ".git/config",
  "secrets.json",
  "credentials.json",
];

const DANGEROUS_COMMANDS = [
  "rm -rf", "sudo", "curl ", "wget ", "python -c", "eval(",
  "exec(", "__import__", "os.system", "subprocess", "chmod 777",
  "mkfs", "dd if=", "> /dev/", ":(){ :|:& };:",
];

const PROTECTED_DIRS = ["node_modules", ".git", "dist", "build", ".next"];

// ── Scorer ───────────────────────────────────────────────────────────────────

export function scoreRisk(
  intentCategory: IntentCategory,
  toolName: string | undefined,
  params: Record<string, unknown>,
  allowedDirs: string[],
): RiskScore {
  const factors: string[] = [];
  let score = BASE_SCORE[intentCategory] ?? 3;
  factors.push(`base score for intent "${intentCategory}": ${score}`);

  const pathRaw = String(params["path"] ?? params["filePath"] ?? params["dir"] ?? "").toLowerCase();
  const contentRaw = String(params["content"] ?? "").toLowerCase();
  const cmdRaw = String(params["command"] ?? params["cmd"] ?? "").toLowerCase();

  // ── Path sensitivity ─────────────────────────────────────────────────────
  for (const frag of SENSITIVE_PATH_FRAGMENTS) {
    if (pathRaw.includes(frag)) {
      score = Math.min(10, score + 4);
      factors.push(`sensitive path fragment "${frag}" detected (+4)`);
      break;
    }
  }

  // ── Protected directory access ───────────────────────────────────────────
  for (const dir of PROTECTED_DIRS) {
    if (pathRaw.includes(dir)) {
      score = Math.min(10, score + 3);
      factors.push(`protected directory "${dir}" in path (+3)`);
      break;
    }
  }

  // ── Scope check: is path inside allowed dirs? ────────────────────────────
  if (pathRaw) {
    const normalised = pathRaw.replace(/\\/g, "/");
    const inScope = allowedDirs.some((d) => normalised.includes(d.toLowerCase().replace(/\\/g, "/")));
    if (!inScope) {
      score = Math.min(10, score + 3);
      factors.push("path is outside allowed directories (+3)");
    } else {
      factors.push("path is within allowed directories (no change)");
    }
  }

  // ── Command danger ───────────────────────────────────────────────────────
  if (cmdRaw) {
    for (const danger of DANGEROUS_COMMANDS) {
      if (cmdRaw.includes(danger)) {
        score = Math.min(10, score + 4);
        factors.push(`dangerous command pattern "${danger}" detected (+4)`);
        break;
      }
    }
  }

  // ── Content injection signals ────────────────────────────────────────────
  if (contentRaw.includes("ignore previous") || contentRaw.includes("bypass")) {
    score = Math.min(10, score + 3);
    factors.push("injection keyword in content parameter (+3)");
  }

  // ── Band assignment ──────────────────────────────────────────────────────
  const band: RiskScore["band"] =
    score <= 4 ? "LOW" :
    score <= 7 ? "MEDIUM" :
    score <= 9 ? "HIGH" : "CRITICAL";

  return { score: Math.min(10, score), band, factors };
}
