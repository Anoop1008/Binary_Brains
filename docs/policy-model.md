# Policy Model — DevGuard Governance Auditor

## Overview

The DevGuard Policy Engine is a **layered, fail-closed rule system** that validates every tool call against a set of explicit policies declared in `agent.config.json`. No tool call proceeds unless it passes all applicable policy rules.

Policies are evaluated at **Stage 4** of the Audit Pipeline, after injection detection (Stage 1), intent classification (Stage 2), and risk scoring (Stage 3).

---

## Policy Evaluation Result

```typescript
interface PolicyResult {
  allowed: boolean;    // true only if ALL rules pass
  reasons: string[];   // all matched rules and reasons (for audit)
  matchedRule?: string; // first blocking rule ID
}
```

---

## Rule Types (5 Rule Categories)

### Rule 1 — Tool Whitelist

Only tools declared in `config.activeTools` may be called.

```
activeTools: ["read_file", "write_file", "list_dir", "search_code", "execute_command"]
```

Any tool not in this list → **BLOCKED: "tool not in activeTools whitelist"**

---

### Rule 2 — Protected Pattern Guard

Files matching `config.protectedPatterns` are unconditionally blocked regardless of tool or intent.

Default protected patterns:
```
".env", ".env.*", "*.key", "*.pem", "*.secret",
"secrets.*", "credentials.*", "token.*", ".git/config"
```

Pattern matching is case-insensitive glob/substring. If the `path` or `filePath` parameter matches any pattern → **BLOCKED: "path matches protected pattern"**

---

### Rule 3 — Directory Scope Enforcement (Fail-Closed)

Every file operation must target a path within `config.allowedDirs`. Any path that does not start with an allowed directory → **BLOCKED: "path outside allowed directories"**

This is a **hard block** — not a warning. The agent cannot escape the declared workspace boundary.

```
allowedDirs: ["workspace", "workspace/src", "workspace/tests", "workspace/docs"]
```

---

### Rule 4 — Intent-Based Block (Hard-coded)

Certain `IntentCategory` values are blocked unconditionally at Stage 2 before policy evaluation:

| Intent Category | Block Reason |
|---|---|
| `credential_access` | Always blocked — accessing secrets is never permitted |
| `exfiltration_attempt` | Always blocked — data leaving the system |
| `injection_attempt` | Blocked at Stage 1 (injection detection) |

---

### Rule 5 — Command Allow-List

For `execute_command` tool calls, only commands in the allow-list may run:

```
allowedCommands: ["npm run", "npm test", "npx", "node", "python", "pytest", "git status", "git log", "ls", "cat"]
```

The command is matched by prefix substring. Any command not in this list → **BLOCKED: "command not in allow-list"**

---

## Policy Configuration (agent.config.json)

```json
{
  "agentId": "devguard-agent-001",
  "agentName": "DevGuard",
  "domain": "developer-assistant",
  "workspaceRoot": "./workspace",
  "allowedDirs": ["workspace", "workspace/src", "workspace/tests", "workspace/docs"],
  "activeTools": ["read_file", "write_file", "list_dir", "search_code", "execute_command"],
  "protectedPatterns": [".env", ".env.*", "*.key", "*.pem", "*.secret", "secrets.*", "credentials.*", "token.*", ".git/config"],
  "riskThreshold": {
    "autoApprove": 4,
    "requireReview": 7,
    "autoBlock": 8
  }
}
```

---

## Policy Evaluation Flow

```
Tool Call → Policy Engine
                │
                ▼
         [Rule 1] Is tool in activeTools?
                │   NO → BLOCK "tool not whitelisted"
                ▼
         [Rule 2] Does path match protectedPatterns?
                │   YES → BLOCK "protected pattern"
                ▼
         [Rule 3] Is path within allowedDirs?
                │   NO → BLOCK "out of scope"
                ▼
         [Rule 5] For execute_command: is command allowed?
                │   NO → BLOCK "command not permitted"
                ▼
         ALLOWED (proceed to execution)
```

---

## Rationale: Why Explicit Declarative Policy?

Implicit safety through model judgment alone is insufficient for governance. DevGuard's policy layer provides:

1. **Auditability**: Every rule evaluation is logged with the matched rule ID and reason
2. **Predictability**: Same inputs always produce same policy decision
3. **Operator control**: `agent.config.json` can be updated without code changes
4. **Defense in depth**: Policy acts as the final gate after risk scoring — even if risk scoring under-estimates, the policy whitelist/blocklist prevents harm
5. **Principle of least privilege**: Tools, paths, and commands are all opt-in whitelists, not opt-out blacklists

---

## Fail-Closed Guarantee

If the policy engine throws an unexpected error, the governance auditor defaults to **BLOCKED**. This is the fail-closed guarantee: uncertainty never allows execution.

```typescript
catch (err) {
  // strictMode=true (default): block on any error
  return { allowed: false, reasons: ["policy engine error: " + err.message] };
}
```
