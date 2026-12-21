import { createHash } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { inspectWorldGlb } from '../../scripts/inspect-world-glb';
import { readAssetFile, modelRevisionKey } from '../../scripts/world-paths';
import { worldAssetPath, worldAssetUrl } from '../../src/content/world/assets';
import mapping from '../../src/content/world/world-light-v001.json';

type FileRecord = { path: string; bytes: number; sha256: string };
const manifest: { files: (FileRecord & { previous: FileRecord })[] } =
  JSON.parse(readAssetFile('art-source/world/models/world-light/v001/source-manifest.json').toString('utf8'));

const base = 'public/assets/world/';

describe('approved world assets', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('uses the 21 accepted files with separate paths, leaving the original bytes intact', () => {
    vi.stubEnv('BASE_URL', '/exhibit/');
    const { files } = manifest;
    expect(files).toHaveLength(21);
    expect(files.filter(item => item.path.endsWith('.glb'))).toHaveLength(16);
    expect(files.filter(item => item.path.endsWith('.webp'))).toHaveLength(5);
    expect(new Set(Object.values(mapping)).size).toBe(21);
    expect(Object.keys(mapping).sort()).toEqual(files.map(f => f.previous.path.slice(base.length)).sort());

    for (const item of files) {
      const original = item.previous.path.slice(base.length);
      const current = item.path.slice(base.length);
      expect(current).not.toBe(original);
      expect(worldAssetPath(original)).toBe(current);
      expect(worldAssetPath(current)).toBe(current);
      expect(worldAssetUrl(original)).toBe('/exhibit/assets/world/' + current);
      expect(item.bytes).toBeLessThanOrEqual(item.previous.bytes / 4);
      for (const { path, sha256, bytes } of [item, item.previous]) {
        const data = readAssetFile(path);
        expect(data.length, path).toBe(bytes);
        expect(createHash('sha256').update(data).digest('hex'), path).toBe(sha256);
      }
      const data = readAssetFile(item.path);
      if (current.endsWith('.glb')) {
        expect(modelRevisionKey(current)).toBe(current);
        expect(inspectWorldGlb(data).errors, current).toEqual([]);
      } else {
        expect(data.toString('ascii', 8, 12)).toBe('WEBP');
      }
    }
  });

  it('preserves independent phone tiers, existing venue assets and unrelated scenery', () => {
    for (const path of ['mogao-upper/v003/mountain-distant-v001.glb', 'mogao-upper/v003/interior-mobile.glb',
      'music-balcony-ensemble/v003/ensemble.glb', 'desert-decoration/v015/tree-9.glb',
      'desert-decoration/v015/tree-9-far.glb', 'courtyard/v006/courtyard.glb', 'desert-decoration/v001/g01.glb']) {
      expect(worldAssetPath(path)).toBe(path);
    }
  });
});
