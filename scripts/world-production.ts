import { hardware } from './world-host';
export { hardware, pressure } from './world-host';
import { crc32 } from 'node:zlib';
import { readPng } from './read-png';

export const MiB = 1024 ** 2;
export type Inspection = {
  browser?: string;
  environment?: string;
  metrics: Record<string, number>;
  warnings: string[];
  errors: string[];
};
export type Sample = Inspection & { name: string; sha256?: string; batch: string; inspector?: string };

// One job at a time. These are planning limits, never measurements of a model's actual cost.
type BudgetHost = Pick<ReturnType<typeof hardware>, 'ramBytes'|'unified'|'freeDiskBytes'|'threads'|'pressure'> &
  Partial<Pick<ReturnType<typeof hardware>, 'availableRamBytes'|'vramFreeBytes'>>;

export function budget(host: BudgetHost,
  cpuMiB: number, gpuMiB: number, diskMiB: number) {
  if (![cpuMiB, gpuMiB, diskMiB].every(n => Number.isSafeInteger(n) && n >= 0)) throw new Error('峰值预算请填写非负整数 MiB');
  const available = host.availableRamBytes;
  const memoryLimitMiB = Math.floor(Math.min(host.ramBytes / 4, available == null ? Infinity : available * .8) / MiB);
  const reserveMiB = 10240;
  const errors: string[] = [], warnings: string[] = [];
  if (host.pressure !== null && host.pressure > 1) errors.push('当前系统内存压力高，请等其他重任务结束');
  if (host.pressure === null && available == null) warnings.push('未获取内存压力或可用内存，请另查可用内存');
  if (cpuMiB + (host.unified === false ? 0 : gpuMiB) > memoryLimitMiB) errors.push('计划内存超出单批预算，请拆批后重估');
  if (gpuMiB && host.unified === null) warnings.push('显存类型或实际使用的显卡未知，按共享内存保守估算，另核对图形预算');
  if (gpuMiB && host.unified === false) {
    if (host.vramFreeBytes == null) warnings.push('请单独核对独立显卡可用显存');
    else if (gpuMiB * MiB > host.vramFreeBytes * .8) errors.push('可用显存不足以容纳预计峰值和余量');
  }
  if (diskMiB + reserveMiB > host.freeDiskBytes / MiB) errors.push('磁盘不足以容纳预计峰值及保留空间');
  return { jobs: 1, threads: Math.min(2, Math.max(1, Math.floor(host.threads / 4))), memoryLimitMiB,
    cpuMiB, gpuMiB, diskMiB, reserveMiB, warnings, errors };
}

export function compare(current: Sample, history: Sample[]) {
  const family = (name: string) => name.replace(/\/v\d{3}\//, '/vNNN/');
  const candidates = history.filter(s => !s.errors.length && s.environment === current.environment &&
    family(s.name) === family(current.name) && s.name <= current.name);
  // Newest successful check for this revision, otherwise the closest earlier vNNN.
  const previous = candidates.sort((a, b) => b.name.localeCompare(a.name) || b.batch.localeCompare(a.batch))[0];
  if (!previous) return null;
  const changes: Record<string, number> = {};
  for (const [key, value] of Object.entries(current.metrics)) {
    const old = previous.metrics[key];
    if (!Number.isFinite(old) || old === value) continue;
    changes[key] = Number((value - old).toFixed(3));
    const floor = key.endsWith('Bytes') ? MiB : key.startsWith('frame') ? 4 : key.endsWith('Ms') ? 50 : 0;
    if (value - old > floor && value > old * 1.25 && !['instances', 'reusedInstances'].includes(key)) {
      current.warnings.push(key + ' 从 ' + old + ' 增至 ' + value + '，请检查本次变化');
    }
  }
  return { batch: previous.batch, name: previous.name, sha256: previous.sha256, changes };
}

// Only auto-checks can reuse a previous read of a self-contained .blend.
export function canReuse(sample: Sample, name: string, sha: string, inspector: string) {
  const m = sample.metrics;
  return sample.name === name && sample.sha256 === sha && sample.inspector === inspector &&
    !sample.errors.length && m.externalFiles === 0 && m.heavyModifiers === 0 &&
    m.uncachedSimulations === 0 && m.particles === 0;
}

// For the project's 8-bit RGB(A) PNG sequence. Reject truncated chunks even when IDAT still inflates.
export function frameSize(data: Buffer) {
  if (data.toString('ascii', 12, 16) !== 'IHDR' || data.readUInt32BE(8) !== 13) throw new Error('PNG 缺少图头');
  for (let at = 8; at + 12 <= data.length;) {
    const end = at + 8 + data.readUInt32BE(at);
    if (end + 4 > data.length || crc32(data.subarray(at + 4, end)) !== data.readUInt32BE(end)) throw new Error('PNG 校验失败');
    if (data.toString('ascii', at + 4, at + 8) === 'IEND') {
      if (end !== at + 8 || end + 4 !== data.length) throw new Error('PNG 末尾异常');
      const { width, height } = readPng(data);
      if (!width || !height) throw new Error('PNG 尺寸无效');
      return width + 'x' + height;
    }
    at = end + 4;
  }
  throw new Error('PNG 缺少结束标记');
}

export function checkFrames(first: number, last: number, read: (n: number) => Buffer | null) {
  if (![first, last].every(Number.isSafeInteger) || first < 0 || last < first || last - first >= 10000) {
    throw new Error('请提供有效起止帧，每批最多一万帧');
  }
  const missing: number[] = [], invalid: number[] = [];
  let size: string | undefined;
  for (let n = first; n <= last; n++) {
    const data = read(n);
    if (!data) { missing.push(n); continue; }
    try {
      const current = frameSize(data);
      size ??= current;
      if (current !== size) invalid.push(n);
    } catch { invalid.push(n); }
  }
  const retry = [...missing, ...invalid].sort((a, b) => a - b).join(',');
  return { first, last, size, missing, invalid, retry };
}
