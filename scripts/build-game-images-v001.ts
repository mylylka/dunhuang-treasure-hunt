/**
 * node --import tsx scripts/build-game-images-v001.ts [--check]
 * cwebp and dwebp 1.5.0. Preserve all registered artwork. Only menus use lossy encoding.
 */
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import assert from 'node:assert/strict';
import { getDifferenceRegions } from '../src/games/spot-difference/rules';
import type { AssetDefinition, Level, NormalizedRegion } from '../src/types';
import { readPng } from './read-png';
import { readWebPSize } from './read-webp-size';

const check = process.argv.includes('--check');
const assets: AssetDefinition[] = JSON.parse(readFileSync('src/content/assets.json', 'utf8'));
const levels: Level[] = readdirSync('src/content/levels').filter(f => f.endsWith('.json')).sort()
  .map(f => JSON.parse(readFileSync('src/content/levels/' + f, 'utf8')));
const digest = (data: Buffer) => createHash('sha256').update(data).digest('hex');
const json = (value: unknown) => Buffer.from(JSON.stringify(value, null, 2) + '\n');
// Read existing files directly. When piping generated overlays, drain output while
// writing the input to avoid blocking either side of a multi-megabyte conversion.
function run(tool: string, flags: string[], input: string | Buffer) {
  return new Promise<Buffer>((resolve, reject) => {
    const file = typeof input === 'string' ? input : '-';
    const child = execFile(tool, ['-quiet', ...flags, '-o', '-', '--', file],
      { encoding: 'buffer', maxBuffer: 48 * 1024 * 1024, timeout: 120_000 },
      (error, output) => error ? reject(error) : resolve(output));
    child.stdin?.on('error', reject);
    child.stdin?.end(typeof input === 'string' ? undefined : input);
  });
}

function preserve(path: string, bytes: Buffer) {
  if (existsSync(path)) {
    assert(readFileSync(path).equals(bytes), 'Existing version differs, create a new version: ' + path);
  } else {
    assert(!check, 'Missing file: ' + path);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, bytes, { flag: 'wx' });
  }
}

// Phaser draws A under both panes. Only these source rectangles from B are sampled.
// Keep guard pixels for texture filtering at fractional coordinates and all zoom levels.
function bounds(regions: NormalizedRegion[], w: number, h: number) {
  return regions.map(r => [
    Math.max(0, Math.floor(r.x * w) - 12), Math.max(0, Math.floor(r.y * h) - 12),
    Math.min(w, Math.ceil((r.x + r.width) * w) + 12), Math.min(h, Math.ceil((r.y + r.height) * h) + 12),
  ]);
}

function pixelsForPlay(bytes: Buffer, rectangles?: number[][]) {
  const { width, height, pixels, channels } = readPng(bytes);
  const raw = Buffer.from(pixels);
  if (!rectangles) return raw;
  const overlay = Buffer.alloc(raw.length);
  for (const [left, top, right, bottom] of rectangles) {
    for (let y = top; y < bottom; y++) {
      const start = (y * width + left) * channels;
      raw.copy(overlay, start, start, (y * width + right) * channels);
    }
  }
  return overlay;
}

type Role = 'card' | 'full' | 'overlay';
const table: Record<string, Partial<Record<Role, string>>> = {};
const entries: object[] = [];
// The v001 background thumbnails stay reproducible for the earlier preview.
// The new nine illustrations have their own source images for both sizes.
const thumbs = new Set(levels.map(level => level.gameType === 'hidden-object' && level.chapter
  ? level.chapter.backgroundAssetId : level.thumbnailAssetId));
const gameplay = new Set<string>();
const overlays = new Map<string, NormalizedRegion[]>();
for (const level of levels) {
  switch (level.gameType) {
    case 'spot-difference':
      gameplay.add(level.baseAssetId);
      overlays.set(level.editedAssetId, level.differences.flatMap(getDifferenceRegions));
      break;
    case 'coloring':
      gameplay.add(level.lineAssetId);
      gameplay.add(level.referenceAssetId);
      break; // Never transcode region IDs.
    case 'puzzle': gameplay.add(level.imageAssetId); break;
    case 'shadow-match':
      // Keep the colored RGBA references as PNG. Chromium rounds partially
      // transparent colors differently when compositing otherwise lossless WebP.
      level.options.forEach(option => gameplay.add(option.assetId));
      break;
  }
}

// Menu cards use the same source as play. Allow enough pixels for a double-density display.
// The wide scroll and tall cover use object-fit:cover on the game selection screen.
function cardDimensions(a: AssetDefinition): [number, number] {
  const [w, h] = a.kind === 'cover' ? [768, 512]
    : a.id === 'puzzle-nine-colored-deer-image' ? [2400, 400]
    : a.id === 'puzzle-lotus-ceiling-image' ? [768, 768]
    : a.id === 'coloring-floral-scroll-reference' ? [768, 1600]
    : a.id === 'shadow-apsara-reference' ? [528, 528] : [624, 416];
  const factor = Math.min(1, w / a.width, h / a.height);
  return [Math.round(factor * a.width), Math.round(factor * a.height)];
}

async function encode(asset: AssetDefinition, role: Role, quality?: number) {
  const { id, path, width, height } = asset;
  const file = 'public' + path;
  const original = readFileSync(file);
  const group = path.match(/^\/assets\/(themes|levels\/[a-z0-9-]+|shared)\//)?.[1];
  assert(group && /^[a-z0-9-]+$/.test(id));
  const output = '/assets/' + group + '/game-images/v001/' + id + (role === 'card' ? '-card' : '') + '.webp';
  const [w, h] = role === 'card' ? cardDimensions(asset) : [width, height];
  const rectangles = role === 'overlay' ? bounds(overlays.get(id)!, w, h) : undefined;
  const flags = quality
    ? ['-m', '5', '-q', String(quality), '-sharp_yuv', '-alpha_q', '100', '-metadata', 'icc',
      ...(w === width && h === height ? [] : ['-resize', String(w), String(h)])]
    : ['-z', '7', '-exact', '-metadata', 'icc'];
  const raw = quality ? undefined : pixelsForPlay(original, rectangles);
  let input: string | Buffer = file;
  if (rectangles) {
    assert(raw && raw.length === width * height * 3);
    input = Buffer.concat([Buffer.from('P6\n' + width + ' ' + height + '\n255\n'), raw]);
  }
  const bytes = check ? readFileSync('public' + output) : await run('cwebp', flags, input);
  assert.deepEqual(readWebPSize(bytes), [w, h], id);
  assert(bytes.length < original.length, 'No size saving: ' + id);
  if (raw) {
    const image = await run('dwebp', [raw.length === w * h * 3 ? '-ppm' : '-pam'], check ? 'public' + output : bytes);
    assert(image.subarray(-raw.length).equals(raw), 'Decoded pixels differ: ' + id);
  } else {
    assert(bytes.length <= 400_000, 'Oversize menu image: ' + id);
  }
  preserve('public' + output, bytes);
  (table[path] ??= {})[role] = output;
  entries.push({ id, role, source: path, sourceBytes: original.length, sourceSha256: digest(original),
    output, bytes: bytes.length, sha256: digest(bytes), width: w, height: h, flags,
    ...(raw ? { decodedPixelSha256: digest(raw) } : {}), ...(rectangles ? { rectangles } : {}) });
  console.log(role, id, original.length, '->', bytes.length);
}

for (const asset of assets) {
  if (asset.kind === 'cover' || thumbs.has(asset.id)) await encode(asset, 'card', 80);
  if (['bg-landscape', 'bg-portrait'].includes(asset.id)) await encode(asset, 'full', 70);
  if (asset.kind === 'panel' || asset.kind === 'button') await encode(asset, 'full', 82);
  if (overlays.has(asset.id)) await encode(asset, 'overlay');
  if (gameplay.has(asset.id) && asset.path.endsWith('.png')) await encode(asset, 'full');
}
const covers = JSON.parse(readFileSync('art-source/shared/hidden-object-covers/v002/manifest.json', 'utf8'));
for (const { result, card } of covers.entries) table[result.path] = { card: card.path };
preserve('src/content/game-images-v001.json', json(table));
preserve('art-source/shared/game-images/v001/manifest.json', json({
  version: 1, tool: 'cwebp 1.5.0', recipe: 'scripts/build-game-images-v001.ts', entries,
}));
