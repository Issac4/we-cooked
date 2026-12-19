import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * Keeps the server's layers pointing one way: routes and MCP tools use the
 * domain services, and nothing below them reaches back up into a router.
 */
const SRC = path.dirname(fileURLToPath(import.meta.url));

function sourceFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) return sourceFiles(full);
    return e.name.endsWith('.ts') && !e.name.endsWith('.test.ts') ? [full] : [];
  });
}

/** The project files a file imports, as paths relative to src. */
function importsOf(file: string): string[] {
  const text = fs.readFileSync(file, 'utf8');
  const found: string[] = [];
  for (const m of text.matchAll(/\bfrom\s+'(\.{1,2}\/[^']+)'/g)) {
    const target = path.resolve(path.dirname(file), m[1]!).replace(/\.js$/, '.ts');
    found.push(path.relative(SRC, target));
  }
  return found;
}

const files = sourceFiles(SRC).map((f) => path.relative(SRC, f));
const graph = new Map(files.map((f) => [f, importsOf(path.join(SRC, f))]));
const isRouter = (f: string) => f.startsWith(`routes${path.sep}`) || f === 'app.ts';

describe('server layers', () => {
  it('only routers import from routes/', () => {
    const offenders = [...graph].flatMap(([file, deps]) => (isRouter(file) ? [] : deps.filter((d) => d.startsWith(`routes${path.sep}`)).map((d) => `${file} -> ${d}`)));
    expect(offenders).toEqual([]);
  });

  it('domain services do not depend on the web framework', () => {
    const services = files.filter((f) => !isRouter(f) && /^(collections|comments|tags|places|settings|uploads|plan|recipes)\//.test(f.split(path.sep).join('/')));
    expect(services.length).toBeGreaterThan(0);
    const offenders = services.filter((f) => /\bfrom\s+'hono(\/[^']*)?'|\bfrom\s+'\.\.\/http\.js'/.test(fs.readFileSync(path.join(SRC, f), 'utf8')));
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
