import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';

// Mirrors the playtest server's branch-first lookup. Hash only runtime models,
// never a save, an external URL, or a timestamp that changes with each build.
export function worldModelRevisions(root: string) {
  const revisions: Record<string, string> = {};
  const roots = [resolve(root, 'public'), process.env.DUNHUANG_SHARED_PUBLIC ?? resolve(root, '../../public')];
  for (const base of roots) {
    const world = resolve(base, 'assets/world');
    if (!existsSync(world)) continue;
    for (const path of readdirSync(world, { recursive: true, encoding: 'utf8' })) {
      if (!/^[a-z0-9-]+\/v\d{3}\/[^/]+\.glb$/i.test(path) || revisions[path]) continue;
      revisions[path] = createHash('sha256').update(readFileSync(resolve(world, path))).digest('hex').slice(0, 20);
    }
  }
  return revisions;
}
