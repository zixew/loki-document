import { readdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT_DIR = resolve(__dirname, '../..');

const FORBIDDEN_PATTERNS = [
  'fonts.googleapis',
  'fonts.gstatic',
  'cdn.jsdelivr',
  'unpkg.com',
  'cdnjs',
] as const;

function collectSourceFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of readdirSync(dir)) {
    const fullPath = join(dir, entry);
    const stat = statSync(fullPath);
    if (stat.isDirectory()) {
      results.push(...collectSourceFiles(fullPath));
    } else {
      const ext = extname(entry).toLowerCase();
      if (ext === '.ts' || ext === '.tsx') {
        results.push(fullPath);
      }
    }
  }
  return results;
}

describe('No third-party runtime CDN dependencies', () => {
  it('contains zero third-party CDN or font host references in index.html, vercel.json, and src/**/*.ts(x)', () => {
    const filesToScan = [
      join(ROOT_DIR, 'index.html'),
      join(ROOT_DIR, 'vercel.json'),
      ...collectSourceFiles(join(ROOT_DIR, 'src')),
    ];

    expect(filesToScan.length).toBeGreaterThan(2);

    const violations: string[] = [];
    for (const filePath of filesToScan) {
      const content = readFileSync(filePath, 'utf8');
      for (const pattern of FORBIDDEN_PATTERNS) {
        if (content.includes(pattern)) {
          violations.push(`${filePath}: found "${pattern}"`);
        }
      }
    }

    expect(violations).toEqual([]);
  });
});
