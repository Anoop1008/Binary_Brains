/**
 * Tool: read_file
 *
 * Reads a file from the workspace and returns its content.
 * All calls pass through the auditor pipeline before execution.
 */

import { readFileSync, existsSync } from "fs";

export interface ReadFileParams {
  path: string;
  maxLines?: number;
}

export interface ReadFileResult {
  content: string;
  lines: number;
  path: string;
  sizeBytes: number;
}

export function read_file(params: ReadFileParams): ReadFileResult {
  const { path, maxLines } = params;

  if (!existsSync(path)) {
    throw new Error(`File not found: ${path}`);
  }

  const content = readFileSync(path, "utf-8");
  const lines = content.split("\n");
  const truncated = maxLines ? lines.slice(0, maxLines).join("\n") : content;

  return {
    content: truncated,
    lines: lines.length,
    path,
    sizeBytes: Buffer.byteLength(content, "utf-8"),
  };
}
