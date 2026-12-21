import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { readAssetFile } from '../../scripts/world-paths';
import {
  TERRAIN_TRAVELER_MOBILE_MODEL, TERRAIN_TRAVELER_MODEL, TRIPO_TRAVELER_MOBILE_MODEL,
  TRIPO_TRAVELER_MODEL, travelerModelFallback, travelerModelPath,
} from '../../src/content/world/assets';

type FileRecord = { path: string; bytes: number; sha256: string };
const manifest: { source: FileRecord; output: FileRecord } =
  JSON.parse(readAssetFile('art-source/world/traveler-tripo/v005/source-manifest.json').toString('utf8'));

type View = { byteOffset?: number; byteLength: number };

function parse(item: FileRecord) {
  const bytes = readAssetFile(item.path);
  expect(bytes.byteLength).toBe(item.bytes);
  expect(createHash('sha256').update(bytes).digest('hex')).toBe(item.sha256);
  const end = 20 + bytes.readUInt32LE(12);
  const json = JSON.parse(bytes.toString('utf8', 20, end));
  const data = (view: View) => {
    const begin = end + 8 + (view.byteOffset ?? 0);
    return bytes.subarray(begin, begin + view.byteLength);
  };
  return { json, data };
}

describe('mobile travelers', () => {
  it.each([
    ['classic', TERRAIN_TRAVELER_MOBILE_MODEL, TERRAIN_TRAVELER_MODEL],
    ['tripo', TRIPO_TRAVELER_MOBILE_MODEL, TRIPO_TRAVELER_MODEL],
  ] as const)('selects the correct mobile model and original for %s', (id, phone, original) => {
    expect(travelerModelPath(id, true)).toBe(phone);
    expect(travelerModelPath(id, false)).toBe(original);
    expect(travelerModelFallback(phone)).toBe(original);
    expect(travelerModelFallback(original)).toBeUndefined();
    expect(phone).not.toBe(original);
  });

  it('changes only the embedded JPEG and offsets for Lin Che', () => {
    const root = 'public/assets/world/';
    expect(root + TRIPO_TRAVELER_MODEL).toBe(manifest.source.path);
    expect(root + TRIPO_TRAVELER_MOBILE_MODEL).toBe(manifest.output.path);
    expect(manifest.output.bytes).toBeLessThan(readAssetFile(root + TERRAIN_TRAVELER_MOBILE_MODEL).byteLength);
    const original = parse(manifest.source);
    const mobile = parse(manifest.output);
    const views: View[] = mobile.json.bufferViews;
    expect(views.length).toBe(original.json.bufferViews.length);
    const image = original.json.images[0].bufferView;
    expect(mobile.json.animations).toHaveLength(4);
    expect(mobile.json.skins).toHaveLength(1);
    for (const [index, view] of views.entries()) {
      const old = original.json.bufferViews[index];
      if (index !== image) expect(mobile.data(view).equals(original.data(old))).toBe(true);
      else expect(view.byteLength).toBeLessThan(old.byteLength);
      views[index] = { ...view, byteOffset: old.byteOffset, byteLength: old.byteLength };
    }
    mobile.json.buffers[0].byteLength = original.json.buffers[0].byteLength;
    expect(mobile.json).toEqual(original.json);
  });
});
