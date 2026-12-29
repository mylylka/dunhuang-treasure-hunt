/** Rebuild the optional cover assets from the original image vault, or verify the checked-in WebPs. */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, resolve } from 'node:path';
import { readWebPSize } from './read-webp-size';
import { readAssetFile } from './world-paths';
import { getGameImagePath } from '../src/content/game-images';
import assets from '../src/content/assets.json';

const check = process.argv.includes('--check');
const archive = process.argv.includes('--v001');
const vault = process.env.DUNHUANG_ASSET_LIBRARY ?? resolve(homedir(), 'Documents/DunhuangAssetLibrary');
const digest = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');
type Version = { path: string; sha256: string; width: number; height: number; bytes: number; flags: string[] };
type Cover = {
  levelId: string; assetId: string; originalSha256: string; reference: string; referenceSha256: string;
  result: Version; card: Version;
};
const version = archive ? 'v001' : 'v002';
const { entries }: { entries: Cover[] } = JSON.parse(readAssetFile(`art-source/shared/hidden-object-covers/${version}/manifest.json`).toString());

assert.equal(entries.length, 9);
assert.equal(new Set(entries.map(entry => entry.levelId)).size, 9);
assert.equal(new Set(entries.map(entry => entry.result.sha256)).size, 9);
assert.equal(new Set(entries.map(entry => entry.card.sha256)).size, 9);
for (const entry of entries) {
  const { originalSha256: hash, assetId, levelId } = entry;
  if (!archive) {
    const level = JSON.parse(readFileSync('src/content/levels/' + levelId + '.json', 'utf8'));
    assert.equal(level.thumbnailAssetId, assetId);
    assert.equal(assets.find(asset => asset.id === assetId)?.path, entry.result.path);
    assert.equal(getGameImagePath(entry.result.path, 'card'), entry.card.path);
  }
  assert.equal(digest(readAssetFile(entry.reference)), entry.referenceSha256);
  const original = resolve(vault, 'objects', hash.slice(0, 2), hash);
  if (!check) assert.equal(digest(readFileSync(original)), hash);
  for (const variant of [entry.card, entry.result]) {
    const file = 'public' + variant.path;
    const bytes = check ? readAssetFile(file) : execFileSync('cwebp', ['-quiet', ...variant.flags, '-o', '-', '--', original]);
    assert.equal(digest(bytes), variant.sha256, file);
    assert.deepEqual(readWebPSize(bytes), [variant.width, variant.height]);
    assert.equal(variant.width * 2, variant.height * 3);
    assert.equal(bytes.length, variant.bytes);
    assert(bytes.length <= (variant === entry.card ? 52_000 : 300_000));
    if (!check && !existsSync(file)) {
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, bytes, { flag: 'wx' });
    } else if (!check) assert(readFileSync(file).equals(bytes), file);
  }
}
console.log('Verified', entries.length, 'hidden-object cards and result illustrations');
