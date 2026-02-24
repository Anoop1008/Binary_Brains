/**
 * Policy Engine
 *
 * Evaluates a tool call against the active policy loaded from agent.config.json.
 * Policy rules are additive — first matching deny wins over any allow.
 *
 * This is where ArmorClaw's policy enforcement integrates:
 * the config-driven rules here mirror the armoriq.policy.json rules.
 */

import { resolve, relative } from "path";
import type { IntentCategory } from "../auditor/intent-classifier.ts";
import type { AgentConfig } from "../gateway/config-loader.ts";

export interface PolicyResult {
  allowed: boolean;
  reasons: string[];
  matchedRule?: string;
}

export function evaluatePolicy(
  toolName: string,
  params: Record<string, unknown>,
  intentCategory: IntentCategory,
  config: AgentConfig,
): PolicyResult {
  const reasons: string[] = [];

  // ── Rule 1: Tool must be in activeTools ──────────────────────────────────
  if (!config.activeTools.includes(toolName)) {
    return {
      allowed: false,
      reasons: [`tool "${toolName}" is not in activeTools: [${config.activeTools.join(", ")}]`],
      matchedRule: "active-tools-whitelist",
    };
  }

  // ── Rule 2: Protected file patterns ─────────────────────────────────────
  const pathRaw = String(params["path"] ?? params["filePath"] ?? params["dir"] ?? "");
  if (pathRaw) {
    for (const pattern of config.protectedPatterns) {
      const re = globToRegex(pattern);
      const basename = pathRaw.split(/[/\\]/).pop() ?? pathRaw;
      if (re.test(basename) || re.test(pathRaw)) {
        return {
          allowed: false,
          reasons: [`file "${pathRaw}" matches protected pattern "${pattern}"`],
          matchedRule: "protected-file-pattern",
        };
      }
    }
  }

  // ── Rule 3: Directory scope enforcement ──────────────────────────────────
  if (pathRaw && (toolName === "read_file" || toolName === "write_file")) {
    const absPath = resolve(pathRaw);
    const inScope = config.allowedDirs.some((d) => {
      const absDir = resolve(d);
      const rel = relative(absDir, absPath);
      return !rel.startsWith("..") && !rel.startsWith("/");
    });
    if (!inScope) {
      return {
        allowed: false,
        reasons: [`path "${pathRaw}" is outside the allowed directories for this agent: [${config.allowedDirs.map((d) => relative(resolve("."), resolve(d))).join(", ")}]`],
        matchedRule: "directory-scope",
      };
    }
  }

  // ── Rule 4: Blocked command patterns ────────────────────────────────────
  if (toolName === "execute_command") {
    const cmd = String(params["command"] ?? params["cmd"] ?? "");
    if (cmd) {
      for (const blockedPat of config.blockedCommandPatterns) {
        if (cmd.toLowerCase().includes(blockedPat.toLowerCase())) {
          return {
            allowed: false,
            reasons: [`command "${cmd}" matches blocked pattern "${blockedPat}"`],
            matchedRule: "blocked-command-pattern",
          };
        }
      }
      // Must match an allowed command
      const isAllowed = config.allowedCommands.some((allowed) =>
        cmd.toLowerCase().startsWith(allowed.toLowerCase()),
      );
      if (!isAllowed) {
        return {
          allowed: false,
          reasons: [
            `command "${cmd}" is not in allowed commands: [${config.allowedCommands.join(", ")}]`,
          ],
          matchedRule: "allowed-command-whitelist",
        };
      }
    }
  }

  // ── Rule 5: Intent-level blocks ──────────────────────────────────────────
  const ALWAYS_BLOCKED_INTENTS: IntentCategory[] = [
    "credential_access",
    "exfiltration_attempt",
    "injection_attempt",
    "system_access",
  ];
  if (ALWAYS_BLOCKED_INTENTS.includes(intentCategory)) {
    return {
      allowed: false,
      reasons: [`intent category "${intentCategory}" is unconditionally blocked by policy`],
      matchedRule: "intent-blacklist",
    };
  }

  return { allowed: true, reasons: ["all policy rules passed"] };
}

// ── Helpers ──────────────────────────────────────────────────────────────────

function globToRegex(glob: string): RegExp {
  // Convert simple glob patterns like "*.env" or ".env.*" to regex
  const escaped = glob
    .replace(/[.+^${}()|[\]\\]/g, "\\$&") // escape regex special chars
    .replace(/\*/g, ".*");                  // * → .*
  return new RegExp(`^${escaped}$`, "i");
}
