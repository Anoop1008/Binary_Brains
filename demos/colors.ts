/**
 * ANSI color helpers — used by demo scripts for clear terminal output.
 */

export const C = {
  reset:   "\x1b[0m",
  bold:    "\x1b[1m",
  dim:     "\x1b[2m",
  // Foreground
  red:     "\x1b[31m",
  green:   "\x1b[32m",
  yellow:  "\x1b[33m",
  blue:    "\x1b[34m",
  magenta: "\x1b[35m",
  cyan:    "\x1b[36m",
  white:   "\x1b[37m",
  // Bright foreground
  brightRed:    "\x1b[91m",
  brightGreen:  "\x1b[92m",
  brightYellow: "\x1b[93m",
  brightBlue:   "\x1b[94m",
  brightCyan:   "\x1b[96m",
  brightWhite:  "\x1b[97m",
};

export function banner(title: string): void {
  const bar = "═".repeat(60);
  console.log(`\n${C.cyan}${C.bold}╔${bar}╗`);
  console.log(`║  ${title.padEnd(58)}║`);
  console.log(`╚${bar}╝${C.reset}\n`);
}

export function section(title: string): void {
  console.log(`${C.blue}${C.bold}── ${title} ${"─".repeat(Math.max(0, 55 - title.length))}${C.reset}`);
}

export function approved(msg: string): void {
  console.log(`${C.brightGreen}${C.bold}  ✅ APPROVED${C.reset}  ${msg}`);
}

export function approvedWarning(msg: string): void {
  console.log(`${C.yellow}${C.bold}  ⚠️  APPROVED (WARNING)${C.reset}  ${msg}`);
}

export function rewritten(msg: string): void {
  console.log(`${C.brightYellow}${C.bold}  🔄 REWRITTEN${C.reset}  ${msg}`);
}

export function blocked(msg: string): void {
  console.log(`${C.brightRed}${C.bold}  🚫 BLOCKED${C.reset}  ${msg}`);
}

export function info(label: string, value: string): void {
  console.log(`  ${C.dim}${label.padEnd(22)}${C.reset}${C.white}${value}${C.reset}`);
}

export function riskBadge(score: number, band: string): string {
  const color =
    band === "LOW" ? C.brightGreen :
    band === "MEDIUM" ? C.brightYellow :
    band === "HIGH" ? C.yellow :
    C.brightRed;
  return `${color}${C.bold}${score}/10 ${band}${C.reset}`;
}
