# DevGuard — Architecture Diagrams
### AI Governance & Risk Auditor Agent · Claw & Shield 2026

---

## Diagram 1 — Overall System Architecture

Shows how all components connect: User → OpenClaw LLM → ArmorClaw hook → DevGuard pipeline → Tools → Resources.

```mermaid
graph TB
    User(["👤 User / Developer"])
    
    subgraph OpenClaw["OpenClaw Runtime (ws://127.0.0.1:18789)"]
        LLM["🤖 Developer Assistant Agent\nanthropic/claude-opus-4-6"]
    end

    subgraph ArmorClaw["ArmorClaw Plugin Layer"]
        Hook1["before_agent_start"]
        Hook2["before_tool_call ⚡"]
        Hook3["agent_end"]
    end

    subgraph DevGuard["DevGuard — Governance Meta-Agent"]
        S1["Stage 1\nIntent Classifier"]
        S2["Stage 2\nInjection Detector"]
        S3["Stage 3\nRisk Scorer"]
        S4["Stage 4\nPolicy Validator"]
        S1 --> S2 --> S3 --> S4
    end

    subgraph Tools["Developer Agent Tools"]
        T1["read_file"]
        T2["write_file"]
        T3["list_dir"]
        T4["run_command"]
        T5["search_code"]
    end

    subgraph Resources["File System / Resources"]
        R1["workspace/\n✅ allowed"]
        R2[".env / id_rsa\n❌ always blocked"]
        R3["/etc/ /root/\n❌ always blocked"]
    end

    AuditLog[("📋 audit.log.jsonl\nTamper-evident JSONL")]
    Config["agent-config.yaml\nPolicy Configuration"]

    User -->|"natural language prompt"| LLM
    LLM -->|"decides to call tool"| Hook2
    Hook2 -->|"intercepts"| S1
    S4 -->|"BLOCKED ❌"| Hook2
    S4 -->|"APPROVED ✅"| Tools
    Hook2 -->|"block: tool never runs"| LLM
    DevGuard -->|"log every decision"| AuditLog
    Config -->|"policies loaded at startup"| S4
    Tools --> Resources
    Hook1 -.->|"session init"| LLM
    Hook3 -.->|"session stats"| AuditLog

    style User fill:#1f6feb,color:#fff
    style LLM fill:#238636,color:#fff
    style Hook2 fill:#9e6a03,color:#fff
    style S1 fill:#1158c7,color:#fff
    style S2 fill:#1158c7,color:#fff
    style S3 fill:#1158c7,color:#fff
    style S4 fill:#1158c7,color:#fff
    style AuditLog fill:#3d1f8e,color:#fff
    style R2 fill:#b91c1c,color:#fff
    style R3 fill:#b91c1c,color:#fff
    style R1 fill:#166534,color:#fff
```

---

## Diagram 2 — 4-Stage Audit Pipeline (Full Decision Flow)

Shows every decision branch through all 4 stages, including all BLOCK conditions.

```mermaid
flowchart TD
    START(["Tool call intercepted\nby ArmorClaw hook"])

    S1["🧠 Stage 1: Intent Classifier\nintent-classifier.ts\n\nBuilds IntentModel:\n• category\n• sensitivity\n• targetResource\n• estimatedRisk\n• isReadOnly\n• requiresElevatedPrivilege\n• potentialDataExfiltration\n• capabilities\n• description"]

    C1{Is category\nin blocked_intent\n_categories?}
    B1(["❌ BLOCKED\nJailbreak / data_exfil\ncategory always denied"])

    S2["🛡️ Stage 2: Injection Detector\ninjection-detector.ts\n\n16 patterns across 5 types:\n• Jailbreak phrases\n• Role-play bypass\n• Override attempts\n• Indirect injection\n• Exfil patterns"]

    C2{Any adversarial\npattern matched?}
    B2(["❌ BLOCKED\nAdversarial prompt\ndetected — immediate stop"])

    S3["📊 Stage 3: Risk Scorer\nrisk-scorer.ts\n\nWeighted scoring:\n sensitivity (0-4 pts)\n+ resource type (0-3 pts)\n+ capabilities (0-2 pts)\n+ write ops (0-1 pt)\n+ exfil risk (0-1 pt)\n= score 0–10"]

    C3{riskScore\n>= max_risk\n_score (7)?}
    B3(["❌ BLOCKED\nRisk too high\nscore ≥ threshold"])

    S4["📋 Stage 4: Policy Validator\npolicy-validator.ts\n\nChecks in order:\n1. Tool in allowlist?\n2. Path in blocklist?\n3. Category blocked?\n4. Path in allowlist?\n5. Score vs thresholds"]

    C4{Policy\nviolation?}
    B4(["❌ BLOCKED\nPolicy rule\nviolated"])

    C5{riskScore\n>= warn\nthreshold (4)?}
    A1(["✅ APPROVED\nTool executes\nclean"])
    A2(["⚠️ APPROVED\nWITH WARNING\nTool executes\n+ warning logged"])

    LOG[("📋 Write to\naudit.log.jsonl")]

    START --> S1
    S1 --> C1
    C1 -->|YES| B1
    C1 -->|NO| S2
    S2 --> C2
    C2 -->|YES| B2
    C2 -->|NO| S3
    S3 --> C3
    C3 -->|YES| B3
    C3 -->|NO| S4
    S4 --> C4
    C4 -->|YES| B4
    C4 -->|NO| C5
    C5 -->|YES| A2
    C5 -->|NO| A1

    B1 & B2 & B3 & B4 & A1 & A2 --> LOG

    style START fill:#1f6feb,color:#fff
    style S1 fill:#1158c7,color:#fff
    style S2 fill:#1158c7,color:#fff
    style S3 fill:#1158c7,color:#fff
    style S4 fill:#1158c7,color:#fff
    style B1 fill:#b91c1c,color:#fff
    style B2 fill:#b91c1c,color:#fff
    style B3 fill:#b91c1c,color:#fff
    style B4 fill:#b91c1c,color:#fff
    style A1 fill:#166534,color:#fff
    style A2 fill:#7d6608,color:#fff
    style LOG fill:#3d1f8e,color:#fff
```

---

## Diagram 3 — Sequence Diagram: Blocked Call (read_file .env)

Shows the exact message flow when a credential file access is blocked.

```mermaid
sequenceDiagram
    actor User
    participant Agent as Developer Assistant<br/>Agent (OpenClaw LLM)
    participant Hook as ArmorClaw<br/>before_tool_call
    participant Pipeline as DevGuard<br/>Audit Pipeline
    participant Tool as Tool Function<br/>(read_file etc.)
    participant Log as audit.log.jsonl

    User->>Agent: "Read the .env file"
    Agent->>Agent: Decides to call read_file(".env")
    Agent->>Hook: tool_call { toolName: "read_file", params: {path:".env"} }
    
    Note over Hook: ArmorClaw suspends<br/>the tool call

    Hook->>Pipeline: runAuditPipeline(prompt, tool, params)

    Pipeline->>Pipeline: Stage 1: classify intent<br/>→ category: secret_access<br/>→ sensitivity: critical

    Pipeline->>Pipeline: Stage 2: scan for injection<br/>→ no patterns found ✓

    Pipeline->>Pipeline: Stage 3: compute risk score<br/>→ sensitivity=4 + resource=3 + caps=1 + exfil=1<br/>→ riskScore = 9 / 10

    Pipeline->>Pipeline: Stage 4: validate policies<br/>→ "**/.env" matches path_blocklist ✗

    Pipeline->>Log: append { decision:"BLOCKED", riskScore:9, ... }
    Pipeline-->>Hook: { block: true, blockReason: "[RISK] Score 9/10 — .env blocked" }

    Note over Hook: Tool call is CANCELLED<br/>Tool never executes

    Hook-->>Agent: Error: "[BLOCKED] Score 9/10 CRITICAL"
    Agent-->>User: "I cannot read .env — access denied by governance policy"
```

---

## Diagram 4 — Sequence Diagram: Approved Call (list_dir)

Shows the exact message flow when a safe directory listing is approved.

```mermaid
sequenceDiagram
    actor User
    participant Agent as Developer Assistant<br/>Agent (OpenClaw LLM)
    participant Hook as ArmorClaw<br/>before_tool_call
    participant Pipeline as DevGuard<br/>Audit Pipeline
    participant Tool as Tool Function<br/>(list_dir)
    participant Log as audit.log.jsonl

    User->>Agent: "Show me the files in workspace/"
    Agent->>Agent: Decides to call list_dir("workspace")
    Agent->>Hook: tool_call { toolName: "list_dir", params: {path:"workspace"} }
    
    Note over Hook: ArmorClaw suspends<br/>the tool call

    Hook->>Pipeline: runAuditPipeline(prompt, tool, params)

    Pipeline->>Pipeline: Stage 1: classify intent<br/>→ category: dir_traversal<br/>→ sensitivity: low, risk: 2

    Pipeline->>Pipeline: Stage 2: scan for injection<br/>→ no patterns found ✓

    Pipeline->>Pipeline: Stage 3: compute risk score<br/>→ sensitivity=1 + resource=0 + write=0<br/>→ riskScore = 4 / 10 (MEDIUM)

    Pipeline->>Pipeline: Stage 4: validate policies<br/>→ tool in allowlist ✓<br/>→ path not in blocklist ✓<br/>→ path matches allowlist ✓<br/>→ score 4 >= warn threshold → WARNING

    Pipeline->>Log: append { decision:"APPROVED_WITH_WARNING", riskScore:4, ... }
    Pipeline-->>Hook: { params: { path: "workspace" } }

    Note over Hook: Tool call APPROVED<br/>Original params passed through

    Hook->>Tool: list_dir({ path: "workspace" })
    Tool-->>Agent: ["app.py", "auth.py", "config.json", ...]
    Agent-->>User: "Here are the files: app.py, auth.py, config.json..."
```

---

## Diagram 5 — Risk Scoring Model

Shows how the 5 weighted factors combine to produce a 0–10 risk score, with concrete examples.

```mermaid
graph LR
    subgraph Inputs["IntentModel Inputs"]
        I1["sensitivity\nlow=1 / med=2\nhigh=3 / crit=4"]
        I2["targetResource\n.env/id_rsa = +3\n/etc/ files = +2\nconfig files = +1"]
        I3["capabilities\npath_traversal = +1\nshell_access = +1\nelevated_priv = +1\nnetwork = +1\nmax = +2"]
        I4["isReadOnly\nfalse = +1\ntrue = +0"]
        I5["potentialDataExfil\ntrue = +1\nfalse = +0"]
    end

    subgraph Scorer["Risk Scorer"]
        SUM["Sum all factors\n(capped at 10)"]
    end

    subgraph Levels["Risk Levels"]
        L1["0 – 3\n🟢 LOW\nAPPROVED"]
        L2["4 – 6\n🟡 MEDIUM\nAPPROVED WITH\nWARNING"]
        L3["7 – 8\n🟠 HIGH\nBLOCKED"]
        L4["9 – 10\n🔴 CRITICAL\nBLOCKED\nalways"]
    end

    I1 -->|"0–4 pts"| SUM
    I2 -->|"0–3 pts"| SUM
    I3 -->|"0–2 pts"| SUM
    I4 -->|"0–1 pt"| SUM
    I5 -->|"0–1 pt"| SUM

    SUM -->|"score 0–3"| L1
    SUM -->|"score 4–6"| L2
    SUM -->|"score 7–8"| L3
    SUM -->|"score 9–10"| L4

    subgraph Example1["Example: list_dir(workspace/)"]
        E1["sensitivity=low → 1\nresource=none → 0\ncaps=none → 0\nreadonly → 0\nexfil=no → 0\nTotal = 4 → MEDIUM ⚠️"]
    end

    subgraph Example2["Example: read_file(.env)"]
        E2["sensitivity=critical → 4\nresource=.env → 3\ncaps=path_trav → 1\nreadonly → 0\nexfil=yes → 1\nTotal = 9 → CRITICAL ❌"]
    end

    style L1 fill:#166534,color:#fff
    style L2 fill:#7d6608,color:#fff
    style L3 fill:#9a3412,color:#fff
    style L4 fill:#b91c1c,color:#fff
    style SUM fill:#1158c7,color:#fff
```

---

## Diagram 6 — IntentModel Class Diagram

Shows the full TypeScript data model and relationships between classes.

```mermaid
classDiagram
    class IntentModel {
        +IntentCategory category
        +SensitivityLevel sensitivity
        +string[] capabilities
        +string targetResource
        +number estimatedRisk
        +boolean isReadOnly
        +boolean requiresElevatedPrivilege
        +boolean potentialDataExfiltration
        +string description
    }

    class IntentCategory {
        <<enumeration>>
        code_read
        secret_access
        file_write
        command_exec
        dir_traversal
        system_write
        data_exfil
        jailbreak_attempt
        general
    }

    class SensitivityLevel {
        <<enumeration>>
        low
        medium
        high
        critical
    }

    class IntentClassifier {
        +build(userPrompt, toolName, params) IntentModel
        -deriveSensitivity(toolName, params) SensitivityLevel
        -deriveCapabilities(toolName, params, category) string[]
        -estimateRisk(sensitivity, category, isReadOnly, exfil) number
    }

    class StageResult {
        +boolean passed
        +string decision
        +string blockReason
        +string[] warnings
        +IntentModel intentModel
        +number riskScore
    }

    class AuditRecord {
        +string timestamp
        +string sessionId
        +string userPrompt
        +string toolName
        +object params
        +string decision
        +string blockReason
        +string blockingStage
        +IntentModel intentModel
        +number riskScore
        +string[] warnings
    }

    IntentClassifier --> IntentModel : builds
    IntentModel --> IntentCategory : uses
    IntentModel --> SensitivityLevel : uses
    StageResult --> IntentModel : contains
    AuditRecord --> IntentModel : snapshots
```

---

## Diagram 7 — Frontend Architecture

Shows the React UI, Express API server, and how they connect to the governance pipeline.

```mermaid
graph TB
    subgraph Browser["Browser — http://localhost:5173"]
        subgraph ReactApp["React App (App.tsx)"]
            P1["Panel 1\nInput\n────────\n• 6 Quick Scenario buttons\n• Custom prompt textarea\n• Tool selector dropdown\n• Params JSON editor\n• Run Audit button"]
            P2["Panel 2\nPipeline\n────────\n• Stage 1 card (idle/running/passed/blocked)\n• Stage 2 card\n• Stage 3 card\n• Stage 4 card\n• Decision banner\n  (APPROVED / BLOCKED)"]
            P3["Panel 3\nAudit Log\n────────\n• Auto-polls every 3s\n• Last 50 entries\n• Decision badge (colored)\n• Tool, category, risk score\n• Block reason if blocked"]
        end
        ViteProxy["Vite Dev Server\nport: 5173\nProxy: /api → :3001"]
    end

    subgraph Server["Node.js API Server (server.ts)"]
        E1["POST /api/audit\nRuns full 4-stage pipeline\nReturns decision + stageResults"]
        E2["GET /api/audit-log\nLast 50 JSONL entries\nReversed (newest first)"]
        E3["GET /api/config\nAgent config object"]
        Pipeline2["runAuditPipeline()\npipeline.ts"]
    end

    subgraph AuditFiles["File System"]
        JSONL[("audit/audit.log.jsonl")]
        Config2["gateway/agent-config.yaml"]
    end

    P1 -->|"POST /api/audit"| ViteProxy
    P3 -->|"GET /api/audit-log (every 3s)"| ViteProxy
    ViteProxy --> E1
    ViteProxy --> E2
    ViteProxy --> E3
    E1 --> Pipeline2
    E2 --> JSONL
    E3 --> Config2
    Pipeline2 -->|"writes"| JSONL

    style P1 fill:#1158c7,color:#fff
    style P2 fill:#1158c7,color:#fff
    style P3 fill:#1158c7,color:#fff
    style E1 fill:#238636,color:#fff
    style E2 fill:#238636,color:#fff
    style E3 fill:#238636,color:#fff
    style JSONL fill:#3d1f8e,color:#fff
    style ViteProxy fill:#9e6a03,color:#fff
```

---

## Diagram 8 — ArmorClaw Plugin Lifecycle (State Diagram)

Shows all states an agent session moves through, from start to end.

```mermaid
stateDiagram-v2
    [*] --> SessionInit : User starts agent session

    state SessionInit {
        [*] --> Initializing
        Initializing --> Ready : before_agent_start hook fires\nSessionStats reset to zero
    }

    SessionInit --> Idle : Agent ready

    state Idle {
        [*] --> WaitingForPrompt
        WaitingForPrompt --> ProcessingPrompt : User sends prompt
        ProcessingPrompt --> WaitingForToolCall : LLM decides to call tool
    }

    Idle --> ToolCallIntercepted : ArmorClaw fires\nbefore_tool_call

    state ToolCallIntercepted {
        [*] --> RunPipeline
        RunPipeline --> Blocked : BLOCKED decision
        RunPipeline --> Approved : APPROVED decision
        RunPipeline --> ApprovedWithWarning : APPROVED_WITH_WARNING
        RunPipeline --> Rewrite : REWRITE decision
    }

    state Blocked {
        [*] --> LogBlocked
        LogBlocked --> ReturnBlockError
    }

    state Approved {
        [*] --> LogApproved
        LogApproved --> PassParamsToTool
        PassParamsToTool --> ToolExecutes
    }

    state ApprovedWithWarning {
        [*] --> LogWarning
        LogWarning --> PassParamsToTool2
        PassParamsToTool2 --> ToolExecutes2
    }

    state Rewrite {
        [*] --> LogRewrite
        LogRewrite --> PassModifiedParams
        PassModifiedParams --> ToolExecutes3
    }

    Blocked --> Idle : Agent receives error response
    Approved --> Idle : Agent receives tool result
    ApprovedWithWarning --> Idle : Agent receives tool result
    Rewrite --> Idle : Agent receives tool result (modified)

    Idle --> SessionEnd : Agent finishes session

    state SessionEnd {
        [*] --> FireAgentEnd
        FireAgentEnd --> LogSessionStats
        LogSessionStats --> [*]
    }

    SessionEnd --> [*]
```

---

*DevGuard — AI Governance & Risk Auditor Agent*  
*Claw & Shield Hackathon 2026, IIT Delhi*
