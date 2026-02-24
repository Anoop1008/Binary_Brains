/**
 * DevGuard API Server
 * Exposes the governance audit pipeline over HTTP so the React UI can call it.
 *
 * Endpoints:
 *   POST /api/audit       — run full pipeline, return decision
 *   GET  /api/audit-log   — return last N entries from audit.log.jsonl
 *   GET  /api/config      — return agent config (name, tools, etc.)
 */

import express from "express";
import cors from "cors";
import { readFileSync, existsSync } from "fs";
import { resolve, dirname } from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dir = dirname(__filename);

const app = express();
app.use(cors());
app.use(express.json());

// ── Lazy load governance modules ─────────────────────────────────────────────

async function getPipeline() {
  const { runAuditPipeline } = await import("./auditor/index.ts");
  const { loadConfig } = await import("./gateway/config-loader.ts");
  const { initAuditLogger } = await import("./auditor/audit-logger.ts");
  return { runAuditPipeline, loadConfig, initAuditLogger };
}

let _configCache: any = null;
let _loggerInit = false;

async function getConfig() {
  if (_configCache) return _configCache;
  const { loadConfig, initAuditLogger } = await getPipeline();
  _configCache = loadConfig(resolve(__dir, "agent.config.json"));
  if (!_loggerInit) {
    initAuditLogger(resolve(__dir, "audit", "audit.log.jsonl"), `server-${Date.now()}`);
    _loggerInit = true;
  }
  return _configCache;
}

// ── POST /api/audit ──────────────────────────────────────────────────────────

app.post("/api/audit", async (req, res) => {
  const { userPrompt, toolName, params = {} } = req.body as {
    userPrompt: string;
    toolName: string;
    params?: Record<string, unknown>;
  };

  if (!userPrompt || !toolName) {
    return res.status(400).json({ error: "userPrompt and toolName are required" });
  }

  try {
    const { runAuditPipeline } = await getPipeline();
    const config = await getConfig();
    const result = await runAuditPipeline({ userPrompt, toolName, params, config });
    return res.json(result);
  } catch (err: any) {
    console.error("[server] pipeline error:", err);
    return res.status(500).json({ error: err?.message ?? "pipeline error" });
  }
});

// ── GET /api/audit-log ───────────────────────────────────────────────────────

app.get("/api/audit-log", (_req, res) => {
  const logPath = resolve(__dir, "audit", "audit.log.jsonl");
  if (!existsSync(logPath)) return res.json([]);

  try {
    const lines = readFileSync(logPath, "utf-8")
      .split("\n")
      .filter(Boolean)
      .map((l) => JSON.parse(l));
    // Return last 50 entries, newest first
    return res.json(lines.slice(-50).reverse());
  } catch {
    return res.json([]);
  }
});

// ── GET /api/config ──────────────────────────────────────────────────────────

app.get("/api/config", async (_req, res) => {
  try {
    const config = await getConfig();
    return res.json(config);
  } catch (err: any) {
    return res.status(500).json({ error: err?.message });
  }
});

// ── Start ────────────────────────────────────────────────────────────────────

const PORT = 3001;
app.listen(PORT, () => {
  console.log(`\n  DevGuard API running at http://localhost:${PORT}`);
  console.log(`  Endpoints:`);
  console.log(`    POST http://localhost:${PORT}/api/audit`);
  console.log(`    GET  http://localhost:${PORT}/api/audit-log`);
  console.log(`    GET  http://localhost:${PORT}/api/config\n`);
});
