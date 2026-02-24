/**
 * Config Loader
 *
 * Reads and validates agent.config.json, providing a typed AgentConfig
 * object used throughout the auditor system.
 */

import { readFileSync } from "fs";
import { resolve } from "path";

export interface AgentConfig {
  domain: string;
  agentName: string;
  agentId: string;
  systemPrompt: string;
  workspaceRoot: string;
  allowedDirs: string[];
  protectedPatterns: string[];
  allowedCommands: string[];
  blockedCommandPatterns: string[];
  riskThreshold: {
    autoApprove: number;
    requireReview: number;
    autoBlock: number;
  };
  activeTools: string[];
  delegationEnabled: boolean;
  auditLogPath: string;
}

export function loadConfig(configPath?: string): AgentConfig {
  const path = configPath ?? resolve("agent.config.json");
  try {
    const raw = JSON.parse(readFileSync(path, "utf-8")) as AgentConfig;
    // Resolve relative paths to absolute
    raw.workspaceRoot = resolve(raw.workspaceRoot);
    raw.allowedDirs = raw.allowedDirs.map((d) => resolve(d));
    raw.auditLogPath = resolve(raw.auditLogPath);
    return raw;
  } catch (err) {
    throw new Error(`Cannot load agent.config.json from "${path}": ${String(err)}`);
  }
}
