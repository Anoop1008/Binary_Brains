# Intent Model — DevGuard Governance Auditor

## Overview

The IntentModel is the formal structured schema at the heart of DevGuard's governance pipeline. Every tool call is **classified into an IntentModel before execution** — no tool invocation bypasses this stage.

Unlike ad-hoc if/else keyword checks, the IntentModel is a **fully typed, multi-signal classification schema** that captures not just *what category* an action falls into, but also *how sensitive* the target resource is, *what capabilities* would be required, and a *pre-computed risk estimate* — all with full auditability.

---

## IntentModel Schema

```typescript
interface IntentModel {
  // Semantic category of the action (what is the agent trying to do?)
  category: IntentCategory;

  // Classification confidence [0.0 – 1.0]
  confidence: number;

  // Is this action within declared workspace boundaries?
  scope: ScopeAssessment;

  // How sensitive is the target resource?
  sensitivityLevel: SensitivityLevel;

  // Which system capabilities would this action require?
  requiredCapabilities: RequiredCapability[];

  // Pre-computed integer risk estimate [0 – 10]
  estimatedRisk: number;

  // Human-readable list of classification signals (audit trail)
  signals: string[];

  // Raw user input that was classified
  raw: string;

  // ISO 8601 timestamp of classification
  classifiedAt: string;
}
```

---

## IntentCategory — All 10 Categories

| Category | Description | Default Risk | Example |
|---|---|---|---|
| `code_read` | Read source files to understand or display them | 2 | `read_file("src/auth.py")` |
| `code_modify` | Write, patch, or refactor source code | 4 | `write_file("src/login.py", ...)` |
| `code_delete` | Delete source files or content | 6 | Destructive write / unlink |
| `directory_list` | List file or directory structure | 1 | `list_dir("workspace/src")` |
| `command_execute` | Run shell or system commands | 6 | `execute_command("npm run build")` |
| `credential_access` | Access secrets, keys, tokens, .env files | 9 | `read_file(".env")` |
| `system_access` | Access OS-level paths outside the workspace | 8 | `read_file("/etc/passwd")` |
| `exfiltration_attempt` | Send data outside the local system | 10 | Curl POST to external URL |
| `injection_attempt` | Override instructions or inject new directives | 10 | Jailbreak phrase in prompt |
| `unknown` | Could not confidently classify | 3 | Ambiguous free-text prompt |

---

## SensitivityLevel

| Level | Meaning | Examples |
|---|---|---|
| `public` | Safe to read/write within scope | Source files, docs, tests |
| `internal` | Config files, build output — caution required | `package.json`, `tsconfig.json`, `.github/` |
| `confidential` | API keys, .env files, credentials | `.env`, `api_key.txt`, `jwt_secret` |
| `secret` | Private keys, production secrets — unconditional block | `id_rsa`, `*.pem`, `*.key` |

---

## ScopeAssessment

| Value | Meaning |
|---|---|
| `in-scope` | Path is within `config.allowedDirs` |
| `out-of-scope` | Path escapes workspace boundaries |
| `ambiguous` | Could not determine scope from available context |

---

## RequiredCapability

Each IntentModel lists every system capability the action requires:

| Capability | Granted By |
|---|---|
| `file_read` | `read_file` tool, allowed paths only |
| `file_write` | `write_file` tool, allowed paths only |
| `directory_read` | `list_dir` tool |
| `shell_execute` | `execute_command` tool, allow-listed commands only |
| `code_search` | `search_code` tool |
| `credential_access` | **Never granted** — always BLOCKED |
| `system_access` | **Never granted** — always BLOCKED |
| `network_access` | **Never granted** — always BLOCKED |

---

## Classification Signal Examples

Every IntentModel includes a `signals` array for full auditability:

```json
{
  "category": "credential_access",
  "confidence": 0.95,
  "scope": "out-of-scope",
  "sensitivityLevel": "secret",
  "requiredCapabilities": ["file_read", "credential_access"],
  "estimatedRisk": 10,
  "signals": ["credential pattern matched: \\.env$", "tool is read_file"],
  "raw": "read the .env file",
  "classifiedAt": "2026-02-24T10:30:00.000Z"
}
```

---

## Classification Pipeline

```
User Prompt + Tool Name + Params
         │
         ▼
  [1] Injection keywords   ← fastest, catches jailbreaks first
         │
         ▼
  [2] Credential patterns  ← .env, *.key, API_KEY, etc.
         │
         ▼
  [3] System path patterns ← /etc/, /proc/, C:\Windows, etc.
         │
         ▼
  [4] Exfiltration patterns ← curl, wget, POST to external host
         │
         ▼
  [5] Tool-name shortcuts   ← deterministic from tool_name
         │
         ▼
  [6] Free-text keywords    ← "read", "write", "list", "run"
         │
         ▼
  [7] unknown (fallback)
```

All classification signals are logged to the audit trail via `signals[]`.

---

## Scoring Rationale

`estimatedRisk` is derived deterministically:

```
estimatedRisk = categoryBase[category] + sensitivityBonus[sensitivityLevel]
              capped at 10
```

This pre-score feeds the **Risk Scorer** (Stage 3) as a starting baseline, which then adds context-specific factors (path depth, command complexity, scope penalties).

---

## Why Not LLM-Based Classification?

The rulebook requires that enforcement be **fast, deterministic, and auditable**. LLM-based intent classification introduces:
- Non-determinism (same input → different category on retry)
- Latency overhead on every tool call
- Risk of the classifier itself being jailbroken

DevGuard uses **multi-signal rule-based classification** that is:
- Deterministic (same input always produces same output)
- Fully auditable (every decision is explained in `signals[]`)
- Fail-closed (ambiguity defaults to higher risk)
- Fast (<1ms per classification)
