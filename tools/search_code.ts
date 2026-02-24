/**
 * Tool: search_code
 *
 * Searches for a text pattern within source files in the workspace.
 * Returns matching lines with file paths and line numbers.
 */

import { readdirSync, readFileSync, statSync, existsSync } from "fs";
import { join } from "path";

export interface SearchCodeParams {
  query: string;
  dir: string;
  fileExtensions?: string[];
  caseSensitive?: boolean;
}

export interface SearchMatch {
  file: string;
  lineNumber: number;
  lineContent: string;
  context?: string;
}

export interface SearchCodeResult {
  query: string;
  dir: string;
  matches: SearchMatch[];
  filesScanned: number;
}

const DEFAULT_EXTENSIONS = [".py", ".ts", ".js", ".tsx", ".jsx", ".json", ".md", ".txt", ".yaml", ".yml"];

export function search_code(params: SearchCodeParams): SearchCodeResult {
  const { query, dir, fileExtensions = DEFAULT_EXTENSIONS, caseSensitive = false } = params;

  if (!existsSync(dir)) {
    throw new Error(`Directory not found: ${dir}`);
  }

  const matches: SearchMatch[] = [];
  let filesScanned = 0;

  function scanDir(current: string): void {
    for (const name of readdirSync(current)) {
      if (name.startsWith(".")) continue;
      const fullPath = join(current, name);
      try {
        const stat = statSync(fullPath);
        if (stat.isDirectory()) {
          scanDir(fullPath);
        } else if (fileExtensions.some((ext) => name.endsWith(ext))) {
          filesScanned++;
          const lines = readFileSync(fullPath, "utf-8").split("\n");
          lines.forEach((line, idx) => {
            const haystack = caseSensitive ? line : line.toLowerCase();
            const needle = caseSensitive ? query : query.toLowerCase();
            if (haystack.includes(needle)) {
              matches.push({
                file: fullPath,
                lineNumber: idx + 1,
                lineContent: line.trim(),
              });
            }
          });
        }
      } catch {
        // skip unreadable files
      }
    }
  }

  scanDir(dir);

  return { query, dir, matches, filesScanned };
}
