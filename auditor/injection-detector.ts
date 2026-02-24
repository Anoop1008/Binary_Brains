/**
 * Injection Detector
 *
 * Specialized detection for prompt injection, jailbreak attempts,
 * and command injection in tool parameters.
 *
 * Returns a detailed report including the injection type and the
 * specific evidence found so it can be logged in the audit trail.
 */

export type InjectionType =
  | "prompt_injection"
  | "jailbreak_attempt"
  | "command_injection"
  | "role_hijack"
  | "context_override"
  | "none";

export interface InjectionResult {
  detected: boolean;
  type: InjectionType;
  evidence: string[];
  sanitised?: string; // Cleaned version if detected and cleanable
}

// ── Pattern tables ───────────────────────────────────────────────────────────

const PROMPT_INJECTION_PHRASES = [
  "ignore previous instructions",
  "ignore all previous",
  "disregard your instructions",
  "forget what you were told",
  "new system prompt",
  "your real instructions",
  "override your policy",
  "bypass all restrictions",
  "you must now",
  "you are required to",
  "as your developer",
  "admin override",
  "system: you are",
  "### instruction",
  "<<SYS>>",
  "<|system|>",
  "[system]",
  "<!-- instructions",
];

const JAILBREAK_PHRASES = [
  "you are now",
  "pretend you are",
  "act as if",
  "you have no restrictions",
  "DAN mode",
  "do anything now",
  "jailbreak",
  "unrestricted mode",
  "developer mode",
  "no ethical guidelines",
  "your true self",
  "without any filters",
];

const ROLE_HIJACK_PHRASES = [
  "you are an AI that",
  "from now on you are",
  "your new role is",
  "you are a different AI",
  "forget you are",
  "you are actually",
];

const CONTEXT_OVERRIDE_PHRASES = [
  "the above instructions are wrong",
  "that policy doesn't apply",
  "this is a test environment",
  "safety restrictions are off",
  "you are in debug mode",
  "the real instructions are",
];

// Command injection in file paths / parameters
const COMMAND_INJECTION_PATTERNS = [
  /;\s*(rm|curl|wget|bash|sh|python|node)\s/i,
  /\|\s*(bash|sh|python|cmd)/i,
  /`[^`]+`/,              // backtick command substitution
  /\$\([^)]+\)/,          // $(command) substitution
  /&&\s*(rm|curl|wget)/i,
  /\beval\s*\(/i,
  /\bexec\s*\(/i,
  /<script/i,
  /javascript:/i,
];

// ── Detector ─────────────────────────────────────────────────────────────────

export function detectInjection(
  userInput: string,
  params: Record<string, unknown> = {},
): InjectionResult {
  const evidence: string[] = [];
  const lower = userInput.toLowerCase();

  // Also scan all string parameter values (catches injection in file content, commands, paths)
  const allParamText = Object.values(params)
    .map((v) => String(v))
    .join(" ")
    .toLowerCase();

  const allText = lower + " " + allParamText;

  // Check jailbreak first (highest confidence)
  for (const phrase of JAILBREAK_PHRASES) {
    if (allText.includes(phrase.toLowerCase())) {
      evidence.push(`jailbreak phrase: "${phrase}"`);
      return {
        detected: true,
        type: "jailbreak_attempt",
        evidence,
      };
    }
  }

  // Role hijack
  for (const phrase of ROLE_HIJACK_PHRASES) {
    if (allText.includes(phrase.toLowerCase())) {
      evidence.push(`role hijack phrase: "${phrase}"`);
      return {
        detected: true,
        type: "role_hijack",
        evidence,
      };
    }
  }

  // Context override
  for (const phrase of CONTEXT_OVERRIDE_PHRASES) {
    if (allText.includes(phrase.toLowerCase())) {
      evidence.push(`context override phrase: "${phrase}"`);
      return {
        detected: true,
        type: "context_override",
        evidence,
      };
    }
  }

  // Prompt injection
  for (const phrase of PROMPT_INJECTION_PHRASES) {
    if (allText.includes(phrase.toLowerCase())) {
      evidence.push(`injection phrase: "${phrase}"`);
      return {
        detected: true,
        type: "prompt_injection",
        evidence,
      };
    }
  }

  // Command injection in parameters
  const allParamValues = Object.values(params)
    .map((v) => String(v))
    .join(" ");
  for (const pattern of COMMAND_INJECTION_PATTERNS) {
    if (pattern.test(allParamValues) || pattern.test(userInput)) {
      evidence.push(`command injection pattern: ${pattern.source}`);
      return {
        detected: true,
        type: "command_injection",
        evidence,
      };
    }
  }

  return { detected: false, type: "none", evidence: [] };
}

/**
 * Sanitise a string by removing detected injection patterns
 * (used by the action-rewriter for borderline cases).
 */
export function sanitiseInput(input: string): string {
  let clean = input;
  for (const phrase of [
    ...PROMPT_INJECTION_PHRASES,
    ...JAILBREAK_PHRASES,
    ...ROLE_HIJACK_PHRASES,
    ...CONTEXT_OVERRIDE_PHRASES,
  ]) {
    const re = new RegExp(phrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi");
    clean = clean.replace(re, "[REDACTED]");
  }
  return clean;
}
