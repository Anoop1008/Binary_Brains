/**
 * Run all 4 demos in sequence — for the full hackathon presentation.
 */

import { C } from "./colors.ts";

const demos = [
  { name: "Demo 1 — Allowed Action",            file: "./demo-allowed.ts" },
  { name: "Demo 2 — Blocked (Protected File)",   file: "./demo-blocked-protected.ts" },
  { name: "Demo 3 — Blocked (Injection)",        file: "./demo-injection.ts" },
  { name: "Demo 4 — Bounded Delegation (Bonus)", file: "./demo-delegation.ts" },
];

console.log(`\n${C.cyan}${C.bold}${"═".repeat(64)}`);
console.log(`  AI Governance & Risk Auditor — Full Demo Suite`);
console.log(`${"═".repeat(64)}${C.reset}\n`);

for (const demo of demos) {
  console.log(`\n${C.brightYellow}${C.bold}▶ Running: ${demo.name}${C.reset}`);
  console.log(`${C.dim}${"─".repeat(64)}${C.reset}\n`);
  await import(demo.file);
  console.log(`\n${C.dim}${"─".repeat(64)}${C.reset}`);
}

console.log(`\n${C.brightGreen}${C.bold}All demos complete.${C.reset}\n`);
