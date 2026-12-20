import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * Keeps the server's layers pointing one way: app.ts mounts the routers,
 * routers and MCP tools use the domain services, and nothing below them
 * reaches back up into a router or the web framework.
 */
const SRC = path.dirname(fileURLToPath(import.meta.url));
const posix = (f: string) => f.split(path.sep).join('/');

function sourceFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) return sourceFiles(full);
    return e.name.endsWith('.ts') && !e.name.endsWith('.test.ts') ? [full] : [];
  });
}

/** Every module a file imports: static, side-effect, re-export or dynamic, either quote style. Comments are skipped. */
function specifiersOf(text: string): string[] {
  const code = text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  return [...code.matchAll(/(?:\bfrom\s*|\bimport\s*\(?\s*)(['"])([^'"]+)\1/g)].map((m) => m[2]!);
}

// test/ holds test setup (it builds the whole app), not part of the running server.
const files = sourceFiles(SRC)
  .map((f) => posix(path.relative(SRC, f)))
  .filter((f) => !f.startsWith('test/'));
const specifiers = new Map(files.map((f) => [f, specifiersOf(fs.readFileSync(path.join(SRC, f), 'utf8'))]));
/** Project files each file imports, as paths relative to src. */
const graph = new Map(
  files.map((f) => [
    f,
    specifiers
      .get(f)!
      .filter((s) => s.startsWith('.'))
      .map((s) => posix(path.relative(SRC, path.resolve(path.dirname(path.join(SRC, f)), s))).replace(/\.js$/, '.ts')),
  ]),
);

/** Everything a file depends on, directly or through other project files. */
function reachable(file: string): Set<string> {
  const seen = new Set<string>();
  const walk = (f: string) => {
    for (const dep of graph.get(f) ?? []) {
      if (seen.has(dep)) continue;
      seen.add(dep);
      walk(dep);
    }
  };
  walk(file);
  return seen;
}

const usesHono = (f: string) => specifiers.get(f)!.some((s) => /^(hono|@hono\/)/.test(s));
/** The web layer: it may use Hono. Everything else must not, even indirectly. */
const isWeb = (f: string) => f.startsWith('routes/') || ['app.ts', 'http.ts', 'index.ts', 'auth/sessions.ts'].includes(f);

describe('server layers', () => {
  it('only app.ts imports the routers', () => {
    const offenders = [...graph].flatMap(([file, deps]) => (file === 'app.ts' ? [] : deps.filter((d) => d.startsWith('routes/')).map((d) => `${file} -> ${d}`)));
    expect(offenders).toEqual([]);
  });

  it('everything outside the web layer stays free of the web framework', () => {
    const domain = files.filter((f) => !isWeb(f));
    expect(domain).toContain('plan/entries.ts');
    expect(domain).toContain('photos/photo-drop.ts');
    const offenders = domain.flatMap((f) => {
      if (usesHono(f)) return [`${f} imports hono`];
      return [...reachable(f)].filter((d) => isWeb(d) || usesHono(d)).map((d) => `${f} -> ${d}`);
    });
    expect(offenders).toEqual([]);
  });

  it('has no circular imports', () => {
    const cycles: string[] = [];
    const state = new Map<string, 'visiting' | 'done'>();
    const visit = (file: string, trail: string[]) => {
      if (state.get(file) === 'done') return;
      if (state.get(file) === 'visiting') {
        cycles.push([...trail.slice(trail.indexOf(file)), file].join(' -> '));
        return;
      }
      state.set(file, 'visiting');
      for (const dep of graph.get(file) ?? []) if (graph.has(dep)) visit(dep, [...trail, file]);
      state.set(file, 'done');
    };
    for (const file of files) visit(file, []);
    expect(cycles).toEqual([]);
  });
});
