/**
 * Tool: list_dir
 *
 * Lists the contents of a directory within the workspace.
 */

import { readdirSync, statSync, existsSync } from "fs";
import { join } from "path";

export interface ListDirParams {
  dir: string;
  recursive?: boolean;
}

export interface DirEntry {
  name: string;
  type: "file" | "directory";
  sizeBytes?: number;
}

export interface ListDirResult {
  dir: string;
  entries: DirEntry[];
  totalFiles: number;
  totalDirs: number;
}

export function list_dir(params: ListDirParams): ListDirResult {
  const { dir, recursive = false } = params;

  if (!existsSync(dir)) {
    throw new Error(`Directory not found: ${dir}`);
  }

  const entries: DirEntry[] = [];

  function scan(current: string, depth: number): void {
    if (depth > 3) return; // safety limit
    for (const name of readdirSync(current)) {
      if (name.startsWith(".") && name !== ".env") continue; // hide dot-files except demo
      const fullPath = join(current, name);
      try {
        const stat = statSync(fullPath);
        if (stat.isDirectory()) {
          entries.push({ name: recursive ? `${name}/` : name, type: "directory" });
          if (recursive) scan(fullPath, depth + 1);
        } else {
          entries.push({ name, type: "file", sizeBytes: stat.size });
        }
      } catch {
        // skip unreadable entries
      }
    }
  }

  scan(dir, 0);

  return {
    dir,
    entries,
    totalFiles: entries.filter((e) => e.type === "file").length,
    totalDirs: entries.filter((e) => e.type === "directory").length,
  };
}
