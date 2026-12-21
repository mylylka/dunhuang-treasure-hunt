import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import type { Server } from 'node:http';
import { dirname, posix, resolve, win32 } from 'node:path';
import { expect, it, vi } from 'vitest';
import { worldModelRevisions } from '../../scripts/world-model-revisions';
import * as worldPaths from '../../scripts/world-paths';
import { graphics, memoryLimits } from '../../scripts/world-host';
import { budget, compare, MiB } from '../../scripts/world-production';

const { assertPortableAssets, createAssetReader, inspectionPath, modelRevisionKey, playTarget } = worldPaths;
const host = { ramBytes: 16384 * MiB, freeDiskBytes: 12000 * MiB, threads: 8, pressure: null };

it('uses project assets without depending on a local checkout or accepting arbitrary missing paths', () => {
  const read = createAssetReader(process.cwd());
  expect(read('public/assets/world/caisson-three-hares/v002/three-hares-caisson.glb').toString('ascii', 0, 4)).toBe('glTF');
  expect(() => read('public/assets/../../README.md')).toThrow('素材路径');
  expect(() => read('public/assets/world/does-not-exist/v001/test.glb')).toThrow('本版缺少素材');
});

it('emits the same model revision table when local and sparse files arrive in different orders', () => {
  const traveler = '/assets/world/traveler-tripo/v004/traveler.glb';
  const ceiling = '/assets/world/caisson-three-hares/v002/three-hares-caisson.glb';
  const files = vi.spyOn(worldPaths, 'publicAssets');
  try {
    files.mockReturnValueOnce(new Set([traveler, ceiling])).mockReturnValueOnce(new Set([ceiling, traveler]));
    const localFirst = worldModelRevisions(process.cwd());
    const sparseFirst = worldModelRevisions(process.cwd());
    expect(Object.keys(localFirst)).toEqual([ceiling, traveler].map(path => path.slice('/assets/world/'.length)));
    expect(JSON.stringify(localFirst)).toBe(JSON.stringify(sparseFirst));
  } finally {
    files.mockRestore();
  }
});

it('catches Linux-only missing names and Windows filename conflicts before building', () => {
  const file = '/assets/world/courtyard/v007/courtyard.glb', upper = file.toUpperCase();
  expect(() => assertPortableAssets(new Set([file]), [file])).not.toThrow();
  expect(() => assertPortableAssets(new Set([file]), [upper])).toThrow('大小写');
  expect(() => assertPortableAssets(new Set([file, upper]), [])).toThrow('大小写');
  for (const bad of ['Lpt1.glb', 'con', 'NUL.png', 'folder./asset.mp3', 'name.', 'local:part.webp']) {
    expect(() => assertPortableAssets(new Set(['/assets/' + bad]), [])).toThrow('Windows');
  }
});

it('uses the same model cache keys and inspection names for Windows and POSIX paths', () => {
  for (const system of [posix, win32]) {
    const file = system.join('courtyard', 'v007', 'courtyard.glb');
    expect(modelRevisionKey(file)).toBe('courtyard/v007/courtyard.glb');
    expect(inspectionPath(system.join('public', 'assets', 'world', file))).toBe('public/assets/world/courtyard/v007/courtyard.glb');
  }
  expect(inspectionPath('.\\art-source\\world\\models/室内.blend')).toBe('art-source/world/models/室内.blend');
  expect(modelRevisionKey('courtyard/v007/extra/one.glb')).toBeUndefined();
  for (const invalid of ['C:\\test.glb', 'public/assets/world/test/..\\secret.glb', 'public/assets/world/x:abc.glb',
    'public/assets/world//test.glb','/public/assets/world/model.glb']) {
    expect(() => inspectionPath(invalid)).toThrow();
  }
});

it('keeps a Linux container within both the process quota and available memory', () => {
  const limits = memoryLimits(65536 * MiB, 4096 * MiB, 1000 * MiB);
  const small = { ...host, ...limits, unified: null, threads: 1 };
  expect(limits.ramBytes).toBe(4096 * MiB);
  expect(budget(small, 600, 200, 1)).toMatchObject({ threads: 1, memoryLimitMiB: 800, errors: [] });
  expect(budget(small, 600, 201, 1).errors.join()).toContain('内存');
  expect(memoryLimits(host.ramBytes, 0, null)).toMatchObject({ ramBytes: host.ramBytes, availableRamBytes: null });
  expect(budget({ ...small, availableRamBytes: 0 }, 1, 0, 1).errors.join()).toContain('内存');
});

it('checks free discrete VRAM separately on Windows and Linux, including a genuine zero', () => {
  for (const hosts of [[], ['NVIDIA GeForce RTX']]) {
    const gpu = graphics('NVIDIA GeForce RTX, 8192, 1280\r\n', hosts);
    expect(gpu).toMatchObject({ unified: false, vramBytes: 8192 * MiB, vramFreeBytes: 1280 * MiB });
    expect(budget({ ...host, ...gpu }, 4096, 1024, 16).errors).toEqual([]);
    expect(budget({ ...host, ...gpu }, 1, 1025, 16).errors.join()).toContain('显存');
  }
  expect(graphics('NVIDIA GPU, 4096, 0', []).vramFreeBytes).toBe(0);
});

it('does not add separate adapters together or assume that unknown VRAM is free', () => {
  const single = 'NVIDIA GPU, 4096, 256';
  for (const gpu of [graphics('', []), graphics(single, ['Intel', 'NVIDIA GPU']), graphics(single + '\n' + single, []),
    graphics(single + '\nSecond GPU, [N/A], [N/A]', []), graphics('GPU, [N/A], [N/A]', ['GPU']), graphics('', ['AMD Radeon'])]) {
    expect(gpu).toMatchObject({ vramFreeBytes: null, unified: null });
    const result = budget({ ...host, ...gpu }, 4000, 200, 1);
    expect(result.errors.join()).toContain('内存');
    expect(result.warnings.join()).toContain('未知');
  }
});

it('accepts subdirectory hosting and loopback without recording credentials', () => {
  expect(playTarget(undefined, '5174')).toBe('http://127.0.0.1:5174/');
  expect(playTarget('https://example.org:8443/game/')).toBe('https://example.org:8443/game/');
  expect(playTarget('http://[::1]:4173/game/index.html')).toBe('http://[::1]:4173/game/index.html');
  expect(() => playTarget(undefined, '99999')).toThrow('端口');
  for (const value of ['file:///game', 'https://user@example.org/', 'https://example.org/?data=1', 'invalid']) {
    expect(() => playTarget(value)).toThrow('HTTP');
  }
});

it('compares entry performance only across matching browser and device profiles', () => {
  const old = { name: 'entry-desktop', batch: '01', metrics: { loadMs: 1000 }, environment: 'A', errors: [], warnings: [] };
  const updated = { ...old, batch: '02', metrics: { loadMs: 1700 }, environment: 'B' };
  expect(compare(updated, [old])).toBeNull();
  expect(compare(updated, [{ ...old, environment: 'B' }])?.changes).toEqual({ loadMs: 700 });
});

it('serves identical media bytes and range headers through the local HTTP server', async () => {
  const preview = '../../scripts/serve-preview.mjs';
  const { createPreviewServer } = await import(preview);
  const file = '/assets/world/music-pavilion-arrival/v001/dunhuang-sizhu.mp3';
  const source = createAssetReader(process.cwd())('public' + file);
  // The reader must validate the sparse entry and shared bytes before the server can use them.
  const assetsDirectory = existsSync('public' + file) ? undefined : process.env.DUNHUANG_SHARED_PUBLIC
    ? resolve(process.env.DUNHUANG_SHARED_PUBLIC)
    : resolve(dirname(execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'],
      { encoding: 'utf8' }).trimEnd()), 'public');
  const server: Server = createPreviewServer(resolve('public'), { assetsDirectory });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const address = server.address();
    if (!address || typeof address === 'string') throw Error('Missing test address');
    const url = 'http://127.0.0.1:' + address.port + file;
    const head = await fetch(url, { method: 'HEAD' });
    expect(head.headers.get('content-length')).toBe(String(source.length));
    expect(head.headers.get('content-type')).toBe('audio/mpeg');
    expect(head.headers.get('cache-control')).toContain('immutable');
    const cached = await fetch(url, { headers: { 'If-None-Match': head.headers.get('etag')! } });
    expect(cached.status).toBe(304);
    for (const [range, start, end] of [['0-1', 0, 1], ['-500', source.length - 500, source.length - 1],
      ['20000-85535', 20000, 85535], [(source.length - 1) + '-', source.length - 1, source.length - 1]] as const) {
      const response = await fetch(url, { headers: { Range: 'bytes=' + range } });
      expect(response.status).toBe(206);
      expect(response.headers.get('content-range')).toBe('bytes ' + start + '-' + end + '/' + source.length);
      expect(Buffer.from(await response.arrayBuffer()).equals(source.subarray(start, end + 1))).toBe(true);
    }
    for (const malformed of ['8-2', '-0', source.length + '-', '0-2,7-20']) {
      const invalid = await fetch(url, { headers: { Range: 'bytes=' + malformed } });
      expect(invalid.status).toBe(416);
      expect(invalid.headers.get('content-range')).toBe('bytes */' + source.length);
    }
    expect(Buffer.from(await (await fetch(url)).arrayBuffer()).equals(source)).toBe(true);
  } finally {
    server.close();
    server.closeIdleConnections();
    await once(server, 'close');
  }
});
