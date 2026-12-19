import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import { inspectWorldGlb } from './inspect-world-glb';
import { blenderBusy, blenderExecutable, memory } from './world-host';
import { inspectionPath } from './world-paths';
import { budget, canReuse, checkFrames, compare, frameSize, hardware, MiB, pressure, type Inspection, type Sample } from './world-production';

const root = resolve(import.meta.dirname, '..');
process.chdir(root);
const reports = 'work/qa/reports/world-3d';
const git = (...args: string[]) => execFileSync('git', ['--no-lazy-fetch', '--no-optional-locks', ...args], { encoding: 'utf8' }).trimEnd();
const primary = existsSync('.git') ? dirname(git('rev-parse', '--path-format=absolute', '--git-common-dir')) : root;
const digest = (data: Buffer) => createHash('sha256').update(data).digest('hex');
async function hashOriginal(path: string) {
  const hash = createHash('sha256');
  for await (const bytes of createReadStream(path)) hash.update(bytes);
  return hash.digest('hex');
}
const json = (file: string) => JSON.parse(readFileSync(file, 'utf8'));
const entries = (dir: string, recursive = false) => existsSync(dir) ? readdirSync(dir, { recursive, encoding: 'utf8' }) : [];

const archived = new Map<string, string>();
function recordedHash(name: string): string | undefined {
  if (archived.size) return archived.get(name);
  for (const file of ['art-source/archives/3d-world-v001.json', join(primary, 'art-source/archives/blender-local-v001.json')]) {
    if (!existsSync(file)) continue;
    for (const entry of json(file).assets) {
      if (!archived.has(entry.path)) archived.set(entry.path, entry.sha256);
    }
  }
  return archived.get(name);
}

// Include staged, unstaged and new GLBs. Local .blend originals are deliberately ignored by Git.
function changed() {
  const world = 'public/assets/world', originals = 'art-source/world/models';
  const glbs = existsSync('.git')
    ? [git('diff', '--name-only', '-z', 'HEAD', '--', world), git('ls-files', '--others', '--exclude-standard', '-z', '--', world)]
        .flatMap(list => list.split('\0')).filter(name => name.endsWith('.glb'))
    : entries(world, true).filter(name => name.endsWith('.glb')).map(name => join(world, name));
  const local = entries(originals, true).filter(name => name.endsWith('.blend')).map(name => join(originals, name));
  return [...new Set([...glbs, ...local].map(inspectionPath))].sort();
}

function resolveAsset(name: string) {
  if (existsSync(name)) return { file: resolve(name), shared: false };
  const file = name.endsWith('.glb')
    ? resolve(process.env.DUNHUANG_SHARED_PUBLIC ?? join(primary, 'public'), name.slice('public/'.length)) : resolve(primary, name);
  if (!existsSync(file)) throw new Error('找不到指定资产');
  if (name.endsWith('.glb')) {
    // A deleted local model must not be silently replaced by the shared copy.
    if (!git('ls-files', '-t', '--', name).startsWith('S ') ||
        git('rev-parse', ':' + name) !== git('hash-object', '--no-filters', file)) {
      throw new Error('共享模型与三馆分支索引不匹配或本地文件已移除');
    }
  }
  return { file, shared: true };
}

function priorChecks() {
  const history: Sample[] = [];
  for (const dir of entries(reports)) {
    const path = join(reports, dir, 'summary.json');
    if (!existsSync(path)) continue;
    try {
      const prior = json(path);
      if (prior.schema === 1 && !prior.errors.length) history.push(...prior.samples);
    } catch { console.warn('无法使用历史汇总，保留待核查 ' + dir); }
  }
  return history;
}

function checkBlender(file: string, threads: number, png?: string): Inspection {
  const run = spawnSync(blenderExecutable(), ['--background', '--factory-startup', '--disable-autoexec', '-t', String(threads),
    '--python-exit-code', '1', '--python', 'scripts/inspect-world-blender.py', '--', file, ...(png ? [png] : [])],
  { encoding: 'utf8', windowsHide: true, timeout: 90000, maxBuffer: 4 * MiB });
  const result = run.stdout?.split(/\r?\n/).find(line => line.startsWith('WORLD_CHECK='));
  if (!result) throw new Error('Blender 未返回结果，请检查安装、负载和源工程 (' + (run.error?.message ?? run.signal ?? run.status) + ')');
  const inspection: Inspection = JSON.parse(result.slice('WORLD_CHECK='.length));
  if (run.status !== 0) inspection.errors.push('Blender 退出异常 ' + (run.signal ?? run.status));
  if (png && !inspection.errors.length && frameSize(readFileSync(png)) !== '320x180') throw new Error('探针尺寸错误');
  return inspection;
}

function workspaceSize(task: string) {
  if (!/^\d{4}-\d{2}-\d{2}-[a-z0-9-]+$/.test(task)) throw new Error('任务号格式错误');
  const receipt = json(join(primary, 'work/qa/reports/task-space', task, 'start.json'));
  if (receipt.task !== task || receipt.phase !== 'start') throw new Error('空间凭据与本任务不匹配');
  return { task, time: receipt.time, estimatedMiB: receipt.estimatedMiB,
    allocatedMiB: Object.values<number>(receipt.groups).reduce((a, b) => a + b, 0) / MiB };
}

async function main() {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: {
    probe: { type: 'boolean' }, play: { type: 'boolean' }, task: { type: 'string' }, url: { type: 'string' },
    frames: { type: 'string' }, first: { type: 'string' }, last: { type: 'string' },
    'memory-mib': { type: 'string' }, 'gpu-mib': { type: 'string' }, 'disk-mib': { type: 'string' },
  } });
  const estimate = ['memory-mib', 'gpu-mib', 'disk-mib'].some(k => k in values);
  if (!values.frames && (values.first || values.last)) throw new Error('缺少 --frames');
  const explicit = positionals.length || values.probe || values.play || values.frames || estimate;
  if (values.url !== undefined && !values.play) throw new Error('--url 仅用于 --play 游戏入口核查');
  const candidates = explicit ? [...new Set(positionals.map(inspectionPath))] : changed();
  const history = candidates.length || values.probe || values.play ? priorChecks() : [];
  const inputs: string[] = [];
  const originals = new Map<string, string>();
  let inspector: string | undefined;
  for (const name of candidates) {
    if (!name.endsWith('.blend')) { inputs.push(name); continue; }
    const sha = explicit ? undefined : await hashOriginal(name);
    if (sha && recordedHash(name) === sha) continue;
    inspector ??= digest(readFileSync('scripts/inspect-world-blender.py')) + ':' +
      execFileSync(blenderExecutable(), ['--version'], { encoding: 'utf8', windowsHide: true, timeout: 15000 }).split(/\r?\n/)[0];
    if (sha && history.some(s => canReuse(s, name, sha, inspector!))) {
      console.log('沿用已核对的自包含原稿 ' + name);
      continue;
    }
    if (sha) originals.set(name, sha);
    inputs.push(name);
  }
  if (!explicit && !inputs.length && !values.task) {
    console.log('3D 变更检查完成，本地没有待检的模型或新原稿。');
    return;
  }
  const heavy = values.probe || values.play || inputs.some(f => f.endsWith('.blend'));
  const batch = new Date().toISOString().replace(/[:.]/g, '-') + (heavy ? '-job-' : '-') + process.pid;
  const out = join(reports, batch), pictures = join('work/qa/screenshots/world-3d', batch);
  async function waitForMemory() {
    if (pressure() !== 2) return;
    console.log('等待上一项任务释放内存，最多等待 30 秒。');
    for (let i = 0; i < 15 && pressure() === 2; i++) await delay(2000);
  }
  if (heavy) await waitForMemory();
  const host = hardware();
  const plan = budget(host, Number(values['memory-mib'] ?? (values.play ? 2048 : 1024)),
    Number(values['gpu-mib'] ?? (values.play ? 1024 : 0)), Number(values['disk-mib'] ?? 64));
  const errors: string[] = [], warnings = [...plan.warnings], samples: (Sample & { baseline: ReturnType<typeof compare> })[] = [];
  const report = { schema: 1, batch, host, plan, samples, warnings, errors,
    commit: existsSync('.git') ? git('rev-parse', 'HEAD') : null,
    workspace: values.task ? workspaceSize(values.task) : undefined,
    frames: undefined as ReturnType<typeof checkFrames> | undefined };
  if (estimate || heavy) errors.push(...plan.errors);
  else warnings.push(...plan.errors);
  function freshFolder(dir: string) {
    mkdirSync(dirname(dir), { recursive: true });
    if (relative(realpathSync(dirname(dir)), resolve(dirname(dir)))) throw new Error('拒绝写入链接目录');
    mkdirSync(dir);
  }
  freshFolder(out);
  async function ensureLightLoad() {
    // A live unfinished batch doubles as a claim. Crashed batches remain available for diagnosis.
    for (const dir of entries(reports)) {
      const match = dir.match(/-job-(\d+)$/);
      if (!match || dir === batch || existsSync(join(reports, dir, 'summary.json'))) continue;
      try { process.kill(Number(match[1]), 0); } catch { continue; }
      throw new Error('另一项 3D 重测尚在运行，请串行执行 ' + dir);
    }
    if (!plan.errors.length) await waitForMemory();
    const current = budget({ ...host, ...memory() }, plan.cpuMiB, plan.gpuMiB, plan.diskMiB);
    if (plan.errors.length || current.errors.length) throw new Error('暂缓重任务，待资源恢复后重新检查 ' + current.errors.join('，'));
    const busy = blenderBusy();
    if (busy) throw new Error('已有活跃的 Blender 任务，请串行执行');
    if (busy === null && !warnings.includes('未能读取外部 Blender 活动')) warnings.push('未能读取外部 Blender 活动');
  }
  function record(name: string, data: Inspection, sha256?: string) {
    // Browser timings from another machine or another viewport are not a baseline.
    if (data.browser || name === 'probe') data.environment = digest(Buffer.from(JSON.stringify([
      host.platform, host.architecture, host.cpu, host.ramBytes, host.gpu, data.browser,
      data.metrics.width, data.metrics.height,
    ]))).slice(0, 16);
    const sample = { ...data, name, batch, sha256, inspector: name.endsWith('.blend') ? inspector : undefined };
    if (sample.metrics.peakRssBytes > plan.cpuMiB * MiB) sample.warnings.push('进程峰值高于估计，下次按实测峰值重估');
    const baseline = compare(sample, history);
    samples.push({ ...sample, baseline });
    errors.push(...sample.errors.map(e => name + ' ' + e));
    warnings.push(...sample.warnings.map(e => name + ' ' + e));
    console.log(name, sample.metrics, baseline?.changes ?? '首次记录');
    history.unshift(sample);
  }
  try {
    if (values.probe || values.play) freshFolder(pictures);
    if (values.probe) {
      await ensureLightLoad();
      const file = resolve(out, 'probe.blend');
      record('probe', checkBlender(file, plan.threads, resolve(pictures, '0001.png')));
    }
    for (const name of inputs) {
      try {
        const { file, shared } = resolveAsset(name);
        const size = statSync(file).size;
        if (size > plan.memoryLimitMiB * MiB / 4) throw new Error('单件读取超过本机检查预算，请先单独评估峰值');
        let result: Inspection, sha: string;
        if (name.endsWith('.blend')) {
          sha = originals.get(name) ?? await hashOriginal(file);
          if (shared && recordedHash(name) !== sha) throw new Error('共享原稿与归档 SHA-256 不符');
          await ensureLightLoad();
          result = checkBlender(file, plan.threads);
        } else {
          const data = readFileSync(file);
          sha = digest(data);
          result = inspectWorldGlb(data);
        }
        result.metrics.fileBytes = size;
        if (shared) console.log('已核对共享文件来源 ' + name);
        record(name, result, sha);
      } catch (error) { errors.push(name + ' ' + (error as Error).message); }
    }
    if (values.frames) {
      const pattern = values.frames;
      if (!/^([^#]*)(#+)\.png$/.test(pattern)) throw new Error('帧文件格式示例为 画面-####.png');
      report.frames = checkFrames(Number(values.first), Number(values.last), n => {
        const path = pattern.replace(/#+/, s => String(n).padStart(s.length, '0'));
        return existsSync(path) ? readFileSync(path) : null;
      });
      const { missing, invalid } = report.frames;
      if (missing.length || invalid.length) errors.push('须另批补算，缺帧 ' + missing.length + '，异常帧 ' + invalid.length + '，帧号见汇总');
    }
    if (values.play) {
      process.env.PLAYWRIGHT_BROWSERS_PATH ??= resolve(root, 'work/browsers');
      const { inspectEntry } = await import('./inspect-world-entry');
      for (const mobile of [false, true]) {
        await ensureLightLoad();
        const name = mobile ? 'entry-mobile' : 'entry-desktop';
        const sample = await inspectEntry(mobile, pictures, values.url);
        record(values.url ? name + '-' + digest(Buffer.from(values.url)).slice(0,12) : name, sample);
      }
    }
  } catch (error) { errors.push((error as Error).message); }
  const file = join(out, 'summary.json');
  writeFileSync(file, JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
  console.log('3D 检查汇总 ' + file);
  for (const message of warnings) console.warn('提醒 ' + message);
  if (errors.length) throw new Error(errors.join('\n'));
}

main().catch(error => { console.error('3D 检查未通过 ' + error.message); process.exitCode = 1; });
