import { expect, it } from 'vitest';
import { crc32, deflateSync } from 'node:zlib';
import { budget, canReuse, checkFrames, compare, MiB, type Sample } from '../../scripts/world-production';

const mac = { ramBytes: 16384 * MiB, unified: true, freeDiskBytes: 11 * 1024 * MiB, threads: 8, pressure: 1 };

it('counts the GPU once in the unified pool and reserves output space before starting', () => {
  expect(budget(mac, 3072, 1024, 1024)).toMatchObject({ jobs: 1, threads: 2, memoryLimitMiB: 4096, errors: [] });
  expect(budget(mac, 3073, 1024, 1024).errors.join()).toContain('内存');
  expect(budget(mac, 2048, 1024, 1025).errors.join()).toContain('磁盘');
  expect(budget({ ...mac, unified: false }, 3073, 1024, 0).warnings.join()).toContain('显存');
  expect(() => budget(mac, 0, -1, 0)).toThrow('非负');
});

it('pauses under pressure and distinguishes missing counters from exhausted memory', () => {
  expect(budget({ ...mac, pressure: 2 }, 1, 0, 1).errors.join()).toContain('压力');
  expect(budget({ ...mac, pressure: null, threads: 1 }, 1, 0, 1)).toMatchObject({ threads: 1, errors: [] });
  expect(budget({ ...mac, pressure: null }, 1, 0, 1).warnings.length).toBe(1);
});

function asset(name: string, batch = '01'): Sample {
  return { name, batch, metrics: { triangles: 100, loadMs: 4 }, warnings: [], errors: [] };
}

it('compares only matching assets to the last successful check and keeps regressions advisory', () => {
  const current = asset('world/roof/v003/hall.glb', '04');
  current.metrics = { triangles: 130, loadMs: 9 };
  const old = asset('world/roof/v002/hall.glb', '02');
  const history = [asset('world/roof/v004/hall.glb'), asset('world/roof/v002/hall.blend'),
    asset('world/arch/v002/hall.glb'), { ...current, errors: ['failed'] }];
  expect(compare(current, history)).toBeNull();
  expect(compare(current, [...history, old, asset('world/roof/v001/hall.glb')]))
    .toMatchObject({ batch: '02', name: old.name, changes: { triangles: 30, loadMs: 5 } });
  expect(current.errors).toEqual([]);
  expect(current.warnings).toEqual([expect.stringContaining('triangles')]);
  expect(compare(current, [old, asset(current.name, '01'), asset(current.name, '03')])?.batch).toBe('03');
});

it('flags a frame-time regression below the loading-time noise floor', () => {
  const old = asset('entry-desktop'), current = asset(old.name, '02');
  old.metrics.frameP95Ms = 16.7;
  current.metrics.frameP95Ms = 33.3;
  compare(current, [old]);
  expect(current.warnings).toEqual([expect.stringContaining('frameP95Ms')]);
});

it('reuses only successful self-contained inspections with the same input and tool', () => {
  const s = { ...asset('roof.blend'), sha256: 'abc', inspector: 'b1' };
  s.metrics = { externalFiles: 0, heavyModifiers: 0, uncachedSimulations: 0, particles: 0 };
  expect(canReuse(s, s.name, 'abc', 'b1')).toBe(true);
  expect(canReuse(s, s.name, 'def', 'b1')).toBe(false);
  expect(canReuse(s, s.name, 'abc', 'b2')).toBe(false);
  expect(canReuse({ ...s, errors: ['failed'] }, s.name, 'abc', 'b1')).toBe(false);
  s.metrics.externalFiles = 1;
  expect(canReuse(s, s.name, 'abc', 'b1')).toBe(false);
});

function png(width: number) {
  const chunk = (kind: string, bytes: Buffer) => {
    const data = Buffer.alloc(bytes.length + 12);
    data.writeUInt32BE(bytes.length);
    data.write(kind, 4);
    bytes.copy(data, 8);
    data.writeUInt32BE(crc32(data.subarray(4, -4)), data.length - 4);
    return data;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width);
  header.writeUInt32BE(1, 4);
  header.set([8, 6], 8);
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', header),
    chunk('IDAT', deflateSync(Buffer.alloc(1 + width * 4))), chunk('IEND', Buffer.alloc(0))]);
}

it('finds holes, CRC errors, truncated and wrong-sized frames without changing good frames', () => {
  const good = png(2), damaged = Buffer.from(good);
  damaged[44] ^= 1;
  const frames = [good, null, damaged, good.subarray(0, -12), png(3), good];
  expect(checkFrames(10, 15, n => frames[n - 10])).toEqual({
    first: 10, last: 15, size: '2x1', missing: [11], invalid: [12, 13, 14], retry: '11,12,13,14',
  });
  expect(good).toEqual(png(2));
  expect(() => checkFrames(2, 1, () => null)).toThrow('起止帧');
});
