import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { inspectWorldGlb } from '../../scripts/inspect-world-glb';
import { modelRevisionKey, readAssetFile } from '../../scripts/world-paths';
import { oasisModelV013 } from '../../src/content/world/desert-oasis-assets-v013';
import placement from '../../src/content/world/music-balcony-ensemble-v002.json';

type FileRecord = { path: string; bytes: number; sha256: string };
const manifest: { files: (FileRecord & { previous: FileRecord; triangles: number })[] } =
  JSON.parse(readAssetFile('art-source/world/models/music-venue/v001/source-manifest.json').toString('utf8'));

const root = 'public/assets/world/';

describe('approved music venue models', () => {
  it('keeps the original files and loads the approved detail levels', () => {
    const tree = oasisModelV013('大树9');
    const expected = [
      root + placement.asset,
      ...['strings', 'winds', 'percussion'].flatMap(name =>
        ['', '-mobile'].map(tier => root + 'music-instrument-display/v002/' + name + tier + '.glb')),
      'public/' + tree.url, 'public/' + tree.lodUrl,
    ];
    expect(manifest.files.map(file => file.path).sort()).toEqual(expected.sort());
    for (const file of manifest.files) {
      expect(file.path).not.toBe(file.previous.path);
      expect(modelRevisionKey(file.path.slice(root.length))).toBeDefined();
      expect(file.bytes).toBeLessThanOrEqual(file.previous.bytes / 4);
      for (const { path, sha256, bytes } of [file, file.previous]) {
        const glb = readAssetFile(path);
        expect(glb.length, path).toBe(bytes);
        expect(createHash('sha256').update(glb).digest('hex'), path).toBe(sha256);
      }
      const { errors, metrics } = inspectWorldGlb(readAssetFile(file.path));
      expect(errors, file.path).toEqual([]);
      expect(metrics.triangles, file.path).toBe(file.triangles);
      if (file.path === 'public/' + tree.url) expect(tree.triangles).toBe(metrics.triangles);
      if (file.path === 'public/' + tree.lodUrl) expect(tree.lodTriangles).toBe(metrics.triangles);
    }
  });

  it('includes all four musicians and the woven mat used by the compact placement', () => {
    const data = readAssetFile(root + placement.asset);
    const gltf = JSON.parse(data.toString('utf8', 20, 20 + data.readUInt32LE(12)));
    const names = gltf.nodes.map((node: { name: string }) => node.name);
    expect(names).toEqual(expect.arrayContaining([
      'ensemble-pipa', 'ensemble-flute', 'ensemble-zheng', 'ensemble-waist-drum', 'ensemble-woven-mat',
    ]));
  });
});
