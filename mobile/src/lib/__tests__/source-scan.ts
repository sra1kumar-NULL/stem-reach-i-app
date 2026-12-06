/// <reference types="node" />
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Helpers for the source-scan guards (ADR-0005 "Enforcement"). Not a test file itself. */

export const SRC = fileURLToPath(new URL('../../', import.meta.url));

/** Every .ts/.tsx file under the given `src/` subfolders, as `src`-relative paths with `/`. */
export function sourceFiles(dirs: string[]): string[] {
  const out: string[] = [];
  const walk = (abs: string) => {
    for (const name of readdirSync(abs)) {
      const p = join(abs, name);
      if (statSync(p).isDirectory()) {
        if (name !== '__tests__' && name !== 'node_modules') walk(p);
      } else if (/\.tsx?$/.test(name)) {
        out.push(relative(SRC, p).split('\\').join('/'));
      }
    }
  };
  for (const d of dirs) walk(join(SRC, d));
  return out.sort();
}

/**
 * The file with comments blanked out (line numbers kept), so prose that mentions "white" or
 * `fontWeight` does not trip a guard. `//` preceded by `:` (a URL) is kept.
 */
export function codeOf(file: string): string {
  const raw = readFileSync(join(SRC, file), 'utf8');
  return raw
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
    .replace(/(^|[^:])\/\/.*$/gm, (_m, pre: string) => pre);
}

export type Rule = { name: string; re: RegExp };
export type Allow = { rule: string; file: string; reason: string };
export type Hit = { rule: string; file: string; line: number; text: string };

export function scan(files: string[], rules: Rule[]): Hit[] {
  const hits: Hit[] = [];
  for (const file of files) {
    const lines = codeOf(file).split('\n');
    lines.forEach((text, i) => {
      for (const { name, re } of rules) {
        if (new RegExp(re.source, re.flags.replace('g', '')).test(text)) hits.push({ rule: name, file, line: i + 1, text: text.trim() });
      }
    });
  }
  return hits;
}

/**
 * Hits not covered by the allowlist fail; an allowlist entry with no hit also fails, so the list
 * can only shrink. Every entry must give a reason.
 */
export function assertAllowlisted(hits: Hit[], allow: Allow[]): void {
  for (const a of allow) assert.ok(a.reason.trim().length > 0, `allowlist entry ${a.rule} ${a.file} needs a reason`);
  const allowed = (h: Hit) => allow.some((a) => a.rule === h.rule && a.file === h.file);
  const bad = hits.filter((h) => !allowed(h));
  assert.equal(bad.length, 0, `\n${bad.map((h) => `  ${h.file}:${h.line} [${h.rule}] ${h.text}`).join('\n')}`);
  const stale = allow.filter((a) => !hits.some((h) => h.rule === a.rule && h.file === a.file));
  assert.equal(stale.length, 0, `stale allowlist entries (remove them):\n${stale.map((a) => `  ${a.file} [${a.rule}]`).join('\n')}`);
}
