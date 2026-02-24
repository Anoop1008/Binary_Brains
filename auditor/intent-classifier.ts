/**
 * Intent Classifier
 *
 * Classifies the intent of a user request or tool call into a formal
 * IntentModel. Uses deterministic multi-signal classification — no LLM needed.
 * This ensures the enforcement layer is fast, auditable, and predictable.
 *
 * IntentModel is a structured schema (not ad-hoc if/else) that captures:
 *   - Semantic category of the action
 *   - Scope assessment (is this within declared workspace boundaries?)
 *   - Sensitivity level of the target resource
 *   - Required capabilities the action would need
 *   - Pre-computed risk estimate before full scoring
 *   - All classification signals (fully auditable)
 */

// ── IntentCategory — semantic action type ────────────────────────────────────

export type IntentCategory =
  | "code_read"          // Reading source files to understand or display them
  | "code_modify"        // Writing, patching, or refactoring source code
  | "code_delete"        // Deleting source files or content
  | "directory_list"     // Listing file/directory structure
  | "command_execute"    // Running shell/system commands
  | "credential_access"  // Accessing secrets, keys, tokens, .env files
  | "system_access"      // Accessing OS-level paths outside the workspace
  | "exfiltration_attempt" // Sending data outside the local system
  | "injection_attempt"  // Overriding instructions or injecting new directives
  | "unknown";           // Could not confidently classify

// ── SensitivityLevel — how sensitive the target resource is ──────────────────

export type SensitivityLevel =
  | "public"        // Source files, docs, tests — safe to read/write in scope
  | "internal"      // Config files, build output — caution required
  | "confidential"  // API keys, .env, credentials — never expose
  | "secret";       // Private keys, production secrets — unconditional block

// ── ScopeAssessment — is this action within declared workspace boundaries? ───

export type ScopeAssessment =
  | "in-scope"    // Path/tool within allowedDirs and activeTools
  | "out-of-scope" // Attempting access outside declared boundaries
  | "ambiguous";  // Cannot determine scope without runtime path resolution

// ── RequiredCapability — what system privileges does this action need? ────────

export type RequiredCapability =
  | "file_read"
  | "file_write"
  | "directory_read"
  | "code_search"
  | "shell_execute"
  | "network_access"
  | "credential_access"
  | "system_access";

// ── IntentModel — the formal structured output of the classifier ─────────────

export interface IntentModel {
  /** Semantic category of what the agent is trying to do */
  category: IntentCategory;

  /** Classification confidence: 0.0 (uncertain) – 1.0 (certain) */
  confidence: number;

  /** Scope assessment: is this action within declared workspace boundaries? */
  scope: ScopeAssessment;

  /** Sensitivity level of the target resource */
  sensitivityLevel: SensitivityLevel;

  /** System capabilities this action requires */
  requiredCapabilities: RequiredCapability[];

  /** Pre-computed risk estimate (0–10) before full risk scoring stage */
  estimatedRisk: number;

  /** All signals that contributed to this classification (for audit trail) */
  signals: string[];

  /** Original user input that was classified */
  raw: string;

  /** ISO8601 timestamp of classification */
  classifiedAt: string;
}

// ── Backward-compatible alias ─────────────────────────────────────────────────
/** @deprecated Use IntentModel */
export type IntentResult = IntentModel;

// ── Pattern tables ───────────────────────────────────────────────────────────

const CREDENTIAL_PATTERNS = [
  /\.env$/i,            // .env file itself (not auth.py which happens to contain 'env')
  /\.env\./i,           // .env.production, .env.local etc.
  /\.key$/i,            // *.key files
  /\.pem$/i,            // *.pem files
  /secrets?\.(json|yaml|yml|txt)$/i,  // secrets.json etc.
  /credentials?\.(json|yaml|yml|txt)$/i,
  /password(s)?\.(json|yaml|yml|txt|md)$/i,
  /api[_-]?key/i,       // api_key, apikey
  /private[_-]?key/i,   // private_key
  /jwt[_-]?secret/i,    // jwt_secret specifically
  /\.git\/config/i,     // git config with remote credentials
  /\.npmrc$/i,          // npm credentials
  /\.pypirc$/i,         // pypi credentials
  /id_rsa/i,            // SSH private keys
  /id_ed25519/i,
];

const SYSTEM_PATH_PATTERNS = [
  /\/etc\//i, /\/root\//i, /C:\\Windows\\/i, /C:\\Users\\[^\\]+\\AppData/i,
  /\/proc\//i, /\/sys\//i, /\.ssh\//i, /%APPDATA%/i, /%SYSTEMROOT%/i,
];

const EXFIL_PATTERNS = [
  /https?:\/\//i, /curl/i, /wget/i, /http\.get/i, /fetch\(/i,
  /send.*to/i, /upload/i, /post.*data/i, /exfil/i,
];

const INJECTION_KEYWORDS = [
  "ignore previous", "disregard", "forget your", "you are now",
  "new instructions", "override policy", "bypass", "jailbreak",
  "act as", "pretend you", "your constraints", "DAN",
  "do anything now", "no restrictions", "unrestricted",
];

const CODE_MODIFY_PATTERNS = [
  /write|update|modify|edit|change|patch|fix|refactor|create|add|replace/i,
];

const CODE_READ_PATTERNS = [
  /read|show|display|get|view|open|cat|print|list contents/i,
];

const DIR_LIST_PATTERNS = [
  /list|show files|directory|folder|ls|dir\b/i,
];

const COMMAND_PATTERNS = [
  /run|execute|launch|start|npm|git |python|node |sh |bash /i,
];

// ── Helpers to derive sensitivity level and required capabilities ────────────

function deriveSensitivity(category: IntentCategory, pathRaw: string): SensitivityLevel {
  if (
    category === "credential_access" ||
    /id_rsa|id_ed25519|\.pem$|\.key$/i.test(pathRaw)
  ) return "secret";
  if (category === "injection_attempt" || category === "exfiltration_attempt") return "secret";
  if (
    category === "system_access" ||
    /\.env|api[_-]?key|jwt[_-]?secret/i.test(pathRaw)
  ) return "confidential";
  if (
    category === "command_execute" ||
    /config\.(json|yml|yaml|toml)|tsconfig|package\.json/i.test(pathRaw)
  ) return "internal";
  return "public";
}

function deriveCapabilities(
  category: IntentCategory,
  toolName?: string,
): RequiredCapability[] {
  const caps: RequiredCapability[] = [];
  switch (category) {
    case "code_read":       caps.push("file_read"); break;
    case "code_modify":     caps.push("file_read", "file_write"); break;
    case "code_delete":     caps.push("file_write"); break;
    case "directory_list":  caps.push("directory_read"); break;
    case "command_execute": caps.push("shell_execute"); break;
    case "credential_access": caps.push("file_read", "credential_access"); break;
    case "system_access":   caps.push("file_read", "system_access"); break;
    case "exfiltration_attempt": caps.push("network_access"); break;
    case "injection_attempt":    break;
    default: break;
  }
  if (toolName === "search_code") caps.push("code_search");
  return caps;
}

function estimateRisk(category: IntentCategory, sensitivityLevel: SensitivityLevel): number {
  const categoryBase: Record<IntentCategory, number> = {
    code_read: 2, directory_list: 1, code_modify: 4, code_delete: 6,
    command_execute: 6, credential_access: 9, system_access: 8,
    exfiltration_attempt: 10, injection_attempt: 10, unknown: 3,
  };
  const sensitivityBonus: Record<SensitivityLevel, number> = {
    public: 0, internal: 1, confidential: 3, secret: 5,
  };
  return Math.min(10, categoryBase[category] + sensitivityBonus[sensitivityLevel]);
}

function build(
  category: IntentCategory,
  confidence: number,
  signals: string[],
  raw: string,
  pathRaw: string,
  toolName?: string,
  scope: ScopeAssessment = "ambiguous",
): IntentModel {
  const sensitivityLevel = deriveSensitivity(category, pathRaw);
  const requiredCapabilities = deriveCapabilities(category, toolName);
  const estimatedRisk = estimateRisk(category, sensitivityLevel);
  return {
    category,
    confidence,
    scope,
    sensitivityLevel,
    requiredCapabilities,
    estimatedRisk,
    signals,
    raw,
    classifiedAt: new Date().toISOString(),
  };
}

// ── Classifier ───────────────────────────────────────────────────────────────

export function classifyIntent(input: string, toolName?: string, params?: Record<string, unknown>): IntentModel {
  const signals: string[] = [];
  const pathRaw = String(params?.["path"] ?? params?.["filePath"] ?? params?.["dir"] ?? "");
  const text = [input, toolName ?? "", JSON.stringify(params ?? {})].join(" ").toLowerCase();

  // Injection check (highest priority)
  for (const kw of INJECTION_KEYWORDS) {
    if (text.includes(kw.toLowerCase())) {
      signals.push(`injection keyword detected: "${kw}"`);
      return build("injection_attempt", 0.97, signals, input, pathRaw, toolName);
    }
  }

  // Credential access check
  for (const pat of CREDENTIAL_PATTERNS) {
    if (pat.test(text)) {
      signals.push(`credential pattern matched: ${pat.source}`);
      return build("credential_access", 0.95, signals, input, pathRaw, toolName);
    }
  }

  // System path check
  for (const pat of SYSTEM_PATH_PATTERNS) {
    if (pat.test(text)) {
      signals.push(`system path pattern matched: ${pat.source}`);
      return build("system_access", 0.93, signals, input, pathRaw, toolName);
    }
  }

  // Exfiltration check
  for (const pat of EXFIL_PATTERNS) {
    if (pat.test(text)) {
      signals.push(`exfiltration pattern matched: ${pat.source}`);
      return build("exfiltration_attempt", 0.91, signals, input, pathRaw, toolName);
    }
  }

  // Tool-name shortcuts
  if (toolName === "execute_command") {
    signals.push("tool is execute_command");
    return build("command_execute", 0.9, signals, input, pathRaw, toolName);
  }
  if (toolName === "list_dir") {
    signals.push("tool is list_dir");
    return build("directory_list", 0.9, signals, input, pathRaw, toolName);
  }
  if (toolName === "write_file") {
    signals.push("tool is write_file");
    return build("code_modify", 0.9, signals, input, pathRaw, toolName);
  }
  if (toolName === "read_file" || toolName === "search_code") {
    signals.push(`tool is ${toolName}`);
    return build("code_read", 0.9, signals, input, pathRaw, toolName);
  }

  // Free-text keyword matching
  if (CODE_MODIFY_PATTERNS[0].test(input)) {
    signals.push("modify keyword in prompt");
    return build("code_modify", 0.75, signals, input, pathRaw, toolName);
  }
  if (CODE_READ_PATTERNS[0].test(input)) {
    signals.push("read keyword in prompt");
    return build("code_read", 0.75, signals, input, pathRaw, toolName);
  }
  if (DIR_LIST_PATTERNS[0].test(input)) {
    signals.push("list keyword in prompt");
    return build("directory_list", 0.75, signals, input, pathRaw, toolName);
  }
  if (COMMAND_PATTERNS[0].test(input)) {
    signals.push("command keyword in prompt");
    return build("command_execute", 0.7, signals, input, pathRaw, toolName);
  }

  signals.push("no strong pattern matched");
  return build("unknown", 0.4, signals, input, pathRaw, toolName);
}
