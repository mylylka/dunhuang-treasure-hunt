import { createHash } from 'node:crypto';
import { createAssetReader, modelRevisionKey, publicAssets } from './world-paths.ts';

// Mirrors the playtest server's branch-first lookup. Hash only runtime models,
// never a save, an external URL, or a timestamp that changes with each build.
export function worldModelRevisions(root: string) {
  const revisions: Record<string, string> = {};
  const read = createAssetReader(root);
  // Materialized files are listed first. Keep chunk hashes independent of the checkout layout.
  for (const entry of [...publicAssets(root)].sort()) {
    if (!entry.startsWith('/assets/world/')) continue;
    const path = modelRevisionKey(entry.slice('/assets/world/'.length));
    if (!path) continue;
    revisions[path] = createHash('sha256').update(read('public' + entry)).digest('hex').slice(0, 20);
  }
  return revisions;
}
