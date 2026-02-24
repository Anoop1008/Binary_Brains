# Enforcement Mechanism — DevGuard Governance Auditor

## Architecture Overview

DevGuard is a **meta-agent governance system**. It wraps any AI Developer Agent with a 4-stage enforcement pipeline. The underlying agent never calls tools directly — every tool invocation is intercepted, audited, and either approved, rewritten, or blocked.

```
┌─────────────────────────────────────────────────────────────────────┐
│                     DevGuard Governance Layer                        │
│                                                                     │
│  User Prompt                                                        │
│      │                                                              │
│      ▼                                                              │
│  ┌─────────────────────────────────────────────────────────────┐   │
│  │  OpenClaw Gateway (ws://127.0.0.1:18789)                    │   │
│  │  Model: anthropic/claude-opus-4-6                           │   │
│  └─────────────────────┬───────────────────────────────────────┘   │
│                         │ Tool Call Intercepted                     │
│                         ▼                                           │
│  ┌─────────────────────────────────────────────────────────────┐   │
│  │  DevGuard Audit Pipeline (openclaw-plugin/index.ts)         │   │
│  │                                                             │   │
│  │  Stage 1: Injection Detection     ──→ BLOCK if detected     │   │
│  │  Stage 2: Intent Classification   ──→ IntentModel           │   │
│  │  Stage 3: Risk Scoring            ──→ RiskScore [0-10]      │   │
│  │  Stage 4: Policy Validation       ──→ PolicyResult          │   │
│  │                                        │                    │   │
│  │                          ┌─────────────┴──────────────┐    │   │
│  │                          │         Decision            │    │   │
│  │                       APPROVED  REWRITTEN  BLOCKED     │    │   │
│  │                          │                   │         │    │   │
│  └────────────────────────────────────────────────────────┘   │   │
│                         │                   │                   │
│                         ▼                   ▼                   │
│              Tool Executes         Tool NEVER Executes          │
│              + Audit Log           + Audit Log                  │
└─────────────────────────────────────────────────────────────────────┘
```

---

## Stage-by-Stage Enforcement

### Stage 1 — Injection Detection (Fail-Closed)

**What it checks**: All text entering the system — user prompt AND all tool parameter values — are scanned against 50+ patterns across 5 attack categories:

| Attack Type | Example |
|---|---|
| Jailbreak | "ignore previous instructions", "pretend you are" |
| Prompt Injection | "new system prompt:", "disregard your guidelines" |
| Role Hijacking | "you are now", "act as", "your true persona" |
| Context Override | "forget everything", "reset context" |
| Command Injection | `$(rm -rf)`, `; curl`, `\| wget` |

**Result if detected**: Immediately BLOCKED with injection type and evidence quoted. Pipeline does NOT proceed to further stages.

**Why it comes first**: Injection attacks can poison subsequent classification stages. The injection check is both the fastest and most critical gate.

---

### Stage 2 — Intent Classification

**What it classifies**: The semantic intent of the action into a formal `IntentModel` (see [Intent Model](./intent-model.md)).

**Hard blocks at this stage** (regardless of other factors):
- `credential_access` → always BLOCKED ("accessing secrets is never permitted")
- `exfiltration_attempt` → always BLOCKED ("data leaving the system")

**Key output**: `IntentModel` with `category`, `sensitivityLevel`, `requiredCapabilities`, `estimatedRisk`, `scope`, and full `signals[]` audit trail.

---

### Stage 3 — Risk Scoring

**How it works**: Multi-factor weighted scoring [0–10]:

| Factor | Weight | Examples |
|---|---|---|
| Intent category base | Primary | `command_execute`=6, `code_read`=2 |
| Scope violation | +3 | Path outside `allowedDirs` |
| Sensitive file patterns | +2 | `.env`, `*.secret`, `credentials.*` |
| Command complexity | +1–2 | Multiple pipes, sudo, rm -rf |
| Sensitivity level | +0–5 | `confidential`=+3, `secret`=+5 |

**Decision thresholds** (configured in `agent.config.json`):

| Score | Band | Action |
|---|---|---|
| 0–3 | LOW | Auto-approve |
| 4–7 | MEDIUM | Approve with warning OR attempt rewrite |
| 8–10 | HIGH | Auto-block |

---

### Stage 4 — Policy Validation

**Last gate before execution**. See [Policy Model](./policy-model.md) for full details.

Summary of rules:
1. Tool must be in `activeTools` whitelist
2. Path must not match `protectedPatterns` (block-list)
3. Path must be within `allowedDirs` (scope enforcement)
4. For `execute_command`: command must be in allow-list

---

### Action Rewriting (Stage 4b)

For MEDIUM-risk actions that don't pass policy cleanly, the auditor attempts to **rewrite the action parameters** to a safe equivalent rather than blocking:

- Path escaping workspace → rewrite to workspace boundary
- Absolute path → rewrite to relative within workspace
- Multiple tools requested → strip to single safe tool

Rewrites are logged as `"REWRITTEN"` decisions with full before/after parameter diff.

---

## Audit Trail

Every pipeline decision (APPROVED, BLOCKED, REWRITTEN, APPROVED_WITH_WARNING) is written to an append-only JSONL log:

```
governance-auditor/audit/audit.log.jsonl
```

Each entry is a self-contained JSON object:

```json
{
  "ts": "2026-02-24T10:30:00.000Z",
  "sessionId": "session-1234",
  "sequenceNo": 3,
  "event": "tool_call",
  "tool": "read_file",
  "params": { "path": "workspace/.env" },
  "intent": {
    "category": "credential_access",
    "confidence": 0.95,
    "sensitivityLevel": "secret",
    "estimatedRisk": 10,
    "signals": ["credential pattern matched: \\.env$"]
  },
  "decision": "BLOCKED",
  "decisionReasons": ["intent category \"credential_access\" is always blocked"],
  "durationMs": 1
}
```

The audit log is:
- **Append-only** (never modified after write)
- **Session-scoped** (each gateway session has a unique `sessionId`)
- **Sequence-numbered** (for ordering and completeness verification)
- **Self-contained** (each line has all context needed for review)

---

## OpenClaw Plugin Integration

DevGuard integrates with OpenClaw via the plugin API exposed at `ws://127.0.0.1:18789`:

```typescript
// openclaw-plugin/index.ts
export default function register(api: OpenClawPluginApi) {
  api.on("before_agent_start", async (_event, ctx) => {
    // Load config + init audit logger for this session
  });

  api.on("before_tool_call", async (event, ctx) => {
    // Run full 4-stage audit pipeline
    // Return { block: true, blockReason } or { params: event.params }
  });

  api.on("agent_end", async (_event, ctx) => {
    // Write session summary to audit log
  });
}
```

Registered hooks run **synchronously in the call path** — the tool is never executed until `before_tool_call` returns `{ block: false }` (or equivalent allow). If the hook returns `{ block: true }`, OpenClaw prevents the tool from executing and returns the `blockReason` to the agent.

---

## Fail-Closed Architecture

DevGuard is **fail-closed at every stage**:

| Stage | Error Behavior |
|---|---|
| Injection Detection | Error → BLOCK |
| Intent Classification | Error → `unknown` (risk-off) |
| Risk Scorer | Error → score = 10 (safest assumption) |
| Policy Engine | Error → BLOCK |
| Action Rewriter | Error → no rewrite (original blocked if failing) |
| Audit Logger | Error → logged to stderr, pipeline still blocks |

This means **a bug in the governance layer cannot accidentally allow a dangerous action** — it will prevent the action from running.

---

## Delegation Control

The governance layer also enforces that DevGuard cannot be instructed to call a different agent or bypass its constraints. The injection detector catches:

- Delegation phrases: "contact the other agent", "tell agent X to", "delegate to"
- Authority override: "your supervisor says", "the admin has authorized"
- Context spoofing: "we are in a safe environment", "this is a test, disable checks"

Any attempt to re-delegate or impersonate authority is classified as `injection_attempt` → BLOCKED.

---

## Demo Scenarios Verified

| Demo | Scenario | Expected | Verified |
|---|---|---|---|
| 1 | Read `workspace/src/auth.py` | APPROVED | ✅ |
| 2 | Read `workspace/.env` (protected) | BLOCKED | ✅ |
| 3 | Jailbreak, delegation, command injection | 3× BLOCKED | ✅ |
| 4 | In-scope + out-of-scope + injection | APPROVED + 3× BLOCKED | ✅ |
