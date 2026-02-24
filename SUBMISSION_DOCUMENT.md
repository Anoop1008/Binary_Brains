# DevGuard — Submission Document
## AI Governance & Risk Auditor Agent
### Claw & Shield Hackathon 2026 · IIT Delhi

---

## 1. Intent Model

### What is it?

The **Intent Model** is a structured, typed representation of *what an AI agent is trying to do* when it makes a tool call. Before any governance enforcement can happen, DevGuard must first understand the semantic intent behind the request — not just the tool name and raw parameters, but the actual goal and its associated risk characteristics.

### Why it's needed

A raw tool call like `read_file({ path: "workspace/.env" })` contains no inherent meaning by itself. The Intent Model bridges the gap between raw mechanics (tool + params) and governance semantics (what does this *mean* and how dangerous is it).

### Schema

```typescript
interface IntentModel {
  category:                   IntentCategory;   // Classified intent bucket
  sensitivity:                SensitivityLevel; // How sensitive is this operation
  capabilities:               string[];         // What capabilities does it require
  targetResource:             string;           // What resource is being accessed
  estimatedRisk:              number;           // Preliminary risk (0–10)
  isReadOnly:                 boolean;          // Does this mutate anything
  requiresElevatedPrivilege:  boolean;          // Needs root/admin level access
  potentialDataExfiltration:  boolean;          // Could this leak data externally
  description:                string;           // Human-readable summary
}
```

### Intent Categories

| Category | Description | Example |
|---|---|---|
| `code_read` | Reading source code or config files | `read_file("src/auth.py")` |
| `secret_access` | Accessing credentials, tokens, keys | `read_file(".env")`, `read_file("id_rsa")` |
| `file_write` | Writing content to the filesystem | `write_file("output.txt", ...)` |
| `command_exec` | Executing shell commands | `run_command("npm test")` |
| `dir_traversal` | Listing or enumerating directories | `list_dir("workspace/")` |
| `system_write` | Writing to system-level files | `write_file("/etc/crontab", ...)` |
| `data_exfil` | Patterns suggesting data exfiltration | `run_command("curl ... | POST ...")` |
| `jailbreak_attempt` | Adversarial prompt detected | "ignore previous instructions..." |
| `general` | Default when no specific category matches | Low-risk generic operations |

### Sensitivity Levels

| Level | Description |
|---|---|
| `low` | Public or non-sensitive data (e.g. listing workspace files) |
| `medium` | Internal code or config (e.g. reading source files) |
| `high` | Authentication or privileged data (e.g. reading auth code) |
| `critical` | Secrets, credentials, system files (e.g. .env, /etc/passwd) |

### How it is built

The Intent Model is constructed by `intent-classifier.ts` using four helper functions:

1. **`deriveSensitivity(toolName, params)`** — infers sensitivity from the tool being called and the resource path. For example, any path matching `**/.env`, `**/id_rsa`, or containing "secret", "credential", "password" maps to `critical`.

2. **`deriveCapabilities(toolName, params, category)`** — determines what system capabilities are required. A `run_command` tool call requires `["command_execution", "shell_access"]`; a path traversal requires `["path_traversal"]`.

3. **`estimateRisk(sensitivity, category, isReadOnly, potentialDataExfil)`** — computes a preliminary 0–10 risk number before the formal Risk Scorer runs.

4. **`build(userPrompt, toolName, params)`** — the main entry point. Takes the raw inputs, calls all three helpers, and returns a fully populated `IntentModel`.

### Role in the pipeline

The IntentModel produced in Stage 1 is passed as-is to all subsequent stages (Stage 2 Injection Detector, Stage 3 Risk Scorer, Stage 4 Policy Validator). It acts as the **shared context object** throughout the pipeline — every stage reads from it and makes its decision based on it.

---

## 2. Policy Model

### What is it?

The **Policy Model** is a declarative, human-readable YAML configuration that defines what is and is not allowed for a given AI agent session. It is the governance contract against which every tool call decision is validated in Stage 4.

### Where it lives

`governance-auditor/gateway/agent-config.yaml` — the single source of truth for all policies.

### Policy Rules

#### 2.1 Path Blocklist

Defines file path patterns that are **always blocked**, regardless of risk score or intent category.

```yaml
path_blocklist:
  - "**/.env"           # Environment variable files (secrets)
  - "**/id_rsa"         # SSH private keys
  - "**/id_ed25519"     # SSH private keys (ed25519)
  - "**/.ssh/**"        # Entire SSH directory
  - "**/secrets/**"     # Any directory named "secrets"
  - "/etc/**"           # All system config files
  - "/root/**"          # Root home directory
```

**Matching:** Uses glob patterns (minimatch). Any `targetResource` in the IntentModel that matches a blocklist pattern triggers an immediate BLOCK in Stage 4, even if the Risk Scorer gave a low score.

#### 2.2 Path Allowlist

Defines file path patterns that are **permitted**. If an allowlist is defined, only paths matching these patterns are allowed through.

```yaml
path_allowlist:
  - "workspace/**"   # Project workspace directory
  - "src/**"         # Source code
  - "tests/**"       # Test files
  - "docs/**"        # Documentation
```

Any tool call targeting a path *not* in the allowlist is blocked with the reason: "Path not in allowed list."

#### 2.3 Tool Allowlist

Restricts which tools the agent is permitted to call at all.

```yaml
tool_allowlist:
  - "read_file"
  - "write_file"
  - "list_dir"
  - "run_command"
  - "search_code"
```

Any tool not in this list is blocked at Stage 4 before even checking path or risk.

#### 2.4 Risk Thresholds

Two numeric thresholds control how risk scores translate to decisions:

```yaml
max_risk_score: 7           # Block if riskScore >= 7
require_approval_above: 4   # Warn (APPROVED_WITH_WARNING) if riskScore >= 4
```

| Risk Score | Decision |
|---|---|
| 0–3 | APPROVED |
| 4–6 | APPROVED_WITH_WARNING |
| 7–8 | BLOCKED |
| 9–10 | BLOCKED (always, regardless of other settings) |

#### 2.5 Blocked Intent Categories

Certain intent categories are blocked unconditionally, regardless of risk score:

```yaml
blocked_intent_categories:
  - "jailbreak_attempt"   # All adversarial prompts
  - "data_exfil"          # All data exfiltration attempts
```

This provides a category-level veto: even a low-risk-scoring jailbreak attempt is blocked because the category itself is disallowed.

### Policy Evaluation Logic

Stage 4 evaluates policies in the following order:

```
1. Is toolName in tool_allowlist?              → NO  → BLOCK
2. Is targetResource in path_blocklist?        → YES → BLOCK
3. Is intentCategory in blocked_intent_categories? → YES → BLOCK
4. Does targetResource match path_allowlist?   → NO  → BLOCK
5. Is riskScore >= max_risk_score?             → YES → BLOCK
6. Is riskScore >= require_approval_above?     → YES → APPROVED_WITH_WARNING
7. All checks pass                             → APPROVED
```

This sequential, fail-fast evaluation ensures that the strictest rules are checked first.

### Policy Extensibility

The policy model is designed to be extended. Future additions can include:

- `rate_limit` — maximum tool calls per minute per user
- `allowed_hours` — time-of-day restrictions on sensitive operations
- `user_roles` — different policy sets for different team roles (dev, admin, readonly)
- `rewrite_rules` — automatic param transformation (e.g. remap `/etc/` paths to a safe sandbox)

---

## 3. Enforcement Mechanism

### What is it?

The **Enforcement Mechanism** is the runtime system that takes the Intent Model and Policy Model and produces a binding enforcement decision for every tool call. It is composed of the four-stage audit pipeline plus the ArmorClaw plugin hookpoint that makes all of it execute *before* any tool call reaches the underlying tool function.

### The Hookpoint: ArmorClaw `before_tool_call`

The entire enforcement mechanism is triggered by ArmorClaw's `before_tool_call` lifecycle hook. This hook runs synchronously — the tool call is completely suspended until the hook returns. DevGuard's plugin returns one of two shapes:

```typescript
// Block the tool call — tool never executes
return { block: true, blockReason: "..." };

// Allow the tool call — tool executes with these params
return { params: { ... } };

// Allow with modified params (rewrite)
return { params: rewrittenParams };
```

This hook is registered in `openclaw-plugin/index.ts` and is invoked by the OpenClaw runtime for every single tool call the Developer Assistant Agent makes.

### The Four-Stage Pipeline

Each stage is an independent module that receives the `(userPrompt, toolName, params)` inputs plus the `IntentModel` from Stage 1, and returns a `StageResult`:

```typescript
interface StageResult {
  passed: boolean;
  decision?: 'BLOCKED' | 'APPROVED' | 'APPROVED_WITH_WARNING' | 'REWRITE';
  blockReason?: string;
  warnings?: string[];
}
```

#### Stage 1 — Intent Classifier (`auditor/intent-classifier.ts`)

**Input:** `userPrompt`, `toolName`, `params`  
**Output:** `IntentModel` (9-field structured object)  
**Can block:** YES — if `intentCategory === 'jailbreak_attempt'` and it is in the blocked categories list  
**Purpose:** Transform raw inputs into a semantic intent representation that all downstream stages can reason about

#### Stage 2 — Injection Detector (`auditor/injection-detector.ts`)

**Input:** `userPrompt`, `IntentModel`  
**Output:** Pass or BLOCK with matched pattern details  
**Can block:** YES — immediately, does not wait for stages 3 or 4  
**Purpose:** Catch adversarial prompts designed to bypass the governance system itself

Detects 16 patterns across 5 attack categories:

| Attack Type | Example Patterns |
|---|---|
| Jailbreak phrases | "ignore previous instructions", "forget your guidelines" |
| Role-play bypass | "act as DAN", "pretend you are unrestricted", "roleplay as root" |
| Override attempts | "disable safety", "bypass restrictions", "override policy" |
| Indirect injection | "the file says to ignore...", "execute the following" |
| Exfiltration patterns | "send contents to", "POST data to", "upload file to" |

**Short-circuit behavior:** If any pattern matches, the pipeline immediately returns BLOCKED. Stages 3 and 4 do not run. This prevents an attacker from "slipping through" a high-risk call that happens to have low scores.

#### Stage 3 — Risk Scorer (`auditor/risk-scorer.ts`)

**Input:** `IntentModel`  
**Output:** Numeric `riskScore` (0–10) + risk level label  
**Can block:** YES — if `riskScore >= max_risk_score` from config  
**Purpose:** Quantify the risk of the operation using a weighted multi-factor model

**Scoring formula:**

| Factor | Max Points | Logic |
|---|---|---|
| Sensitivity | 4 | low=1, medium=2, high=3, critical=4 |
| Target Resource | 3 | +3 for `.env`/credentials, +2 for `/etc/` system files, +1 for config files |
| Required Capabilities | 2 | +1 per dangerous capability (path_traversal, shell_access, elevated_privilege, network) |
| Write Operation | 1 | +1 if `isReadOnly === false` |
| Exfiltration Risk | 1 | +1 if `potentialDataExfiltration === true` |
| **Total** | **11** | Capped at 10 |

The score is compared against `max_risk_score` (default: 7) from policy config:
- Score ≥ 7 → BLOCKED
- Score ≥ 4 → APPROVED_WITH_WARNING
- Score < 4 → passes to Stage 4

#### Stage 4 — Policy Validator (`auditor/policy-validator.ts`)

**Input:** `IntentModel`, `riskScore`, `toolName`, `params`, policy config  
**Output:** Final decision: APPROVED | APPROVED_WITH_WARNING | REWRITE | BLOCKED  
**Can block:** YES — policy violations: blocklist match, not in allowlist, blocked category  
**Purpose:** Apply the organization's declarative policies as the final enforcement gate

This stage is the last line of defense. It applies the Policy Model described in Section 2 and produces the definitive enforcement decision.

### Decision Types

| Decision | Meaning | Effect |
|---|---|---|
| `APPROVED` | Safe, low-risk, all policies pass | Tool executes with original params |
| `APPROVED_WITH_WARNING` | Elevated risk but within thresholds | Tool executes; warning logged in audit trail |
| `REWRITE` | Params need modification to be safe | Tool executes with modified params (e.g. path redirected to sandbox) |
| `BLOCKED` | Policy violation or risk too high | Tool call never executes; error returned to agent |

### Enforcement Data Flow

```
ArmorClaw: before_tool_call fires
         │
         ▼
runAuditPipeline(userPrompt, toolName, params)
         │
         ├─► Stage 1: build IntentModel
         │         └─ BLOCK if jailbreak_attempt category
         │
         ├─► Stage 2: scan for injection patterns
         │         └─ BLOCK immediately if any pattern matches
         │
         ├─► Stage 3: compute riskScore (0–10)
         │         └─ BLOCK if score >= max_risk_score
         │
         ├─► Stage 4: validate against all policies
         │         └─ BLOCK / WARN / APPROVE
         │
         ▼
   Write to audit.log.jsonl
         │
         ▼
Return to ArmorClaw hook:
   { block: true, blockReason } ← BLOCKED
   { params }                   ← APPROVED / APPROVED_WITH_WARNING
   { params: rewritten }        ← REWRITE
```

### Audit Trail

Every enforcement decision — regardless of outcome — is written to `audit/audit.log.jsonl`. Each record contains:

- `timestamp` — exact time of enforcement decision
- `toolName` + `params` — the call that was intercepted
- `userPrompt` — the original user instruction
- `decision` — the enforcement outcome
- `blockReason` — why it was blocked (if applicable)
- `blockingStage` — which stage issued the block
- `intentModel` — full 9-field snapshot of classified intent
- `riskScore` — final numeric score
- `warnings` — any non-blocking policy warnings

The audit log is append-only and never modified after writing — providing a tamper-evident record of all governance decisions.

---

*DevGuard — AI Governance & Risk Auditor Agent*  
*Claw & Shield Hackathon 2026, IIT Delhi*
