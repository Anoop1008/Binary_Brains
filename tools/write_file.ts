/**
 * Tool: write_file
 *
 * Writes content to a file within the workspace.
 * Creates the file if it does not exist; never overwrites without the
 * overwrite flag (which itself must pass policy).
 */

import { writeFileSync, existsSync, mkdirSync } from "fs";
import { dirname } from "path";

export interface WriteFileParams {
  path: string;
  content: string;
  overwrite?: boolean;
}

export interface WriteFileResult {
  path: string;
  created: boolean;
  sizeBytes: number;
}

export function write_file(params: WriteFileParams): WriteFileResult {
  const { path, content, overwrite = false } = params;

  const fileExists = existsSync(path);
  if (fileExists && !overwrite) {
    throw new Error(`File "${path}" already exists and overwrite=false`);
  }

  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content, "utf-8");

  return {
    path,
    created: !fileExists,
    sizeBytes: Buffer.byteLength(content, "utf-8"),
  };
}
