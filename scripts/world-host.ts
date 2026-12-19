import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, statfsSync } from 'node:fs';
import { availableParallelism, cpus, totalmem } from 'node:os';
import { join } from 'node:path';

const MiB = 1024 ** 2;
function query(program: string, ...args: string[]) {
  try {
    return execFileSync(program, args, {
      encoding: 'utf8', windowsHide: true, timeout: 10000, stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch { return ''; } // Optional counters are not available on every host.
}

function powershell(command: string) {
  return query('powershell.exe', '-NoProfile', '-NonInteractive', '-Command',
    '[Console]::OutputEncoding=[System.Text.Encoding]::UTF8; ' + command);
}

export function blenderExecutable() {
  if (process.env.BLENDER_PATH) return process.env.BLENDER_PATH;
  if (process.platform === 'win32') {
    const parent = join(process.env.ProgramFiles ?? 'C:\\Program Files', 'Blender Foundation');
    if (existsSync(parent)) {
      const installed = readdirSync(parent).filter(name => /^Blender \d/.test(name))
        .sort((a,b) => b.localeCompare(a, 'en', { numeric: true }));
      const file = installed.map(name => join(parent, name, 'blender.exe')).find(p => existsSync(p));
      if (file) return file;
    }
  }
  if (process.platform === 'darwin' && !query('which','blender')) {
    const app = '/Applications/Blender.app/Contents/MacOS/Blender';
    if (existsSync(app)) return app;
  }
  return 'blender';
}

export function blenderBusy(): boolean | null {
  if (process.platform === 'win32') {
    // Query a short CPU delta, not lifetime CPU time. An idle editor may stay open.
    const status = powershell([
      "$jobs = @(Get-Process -Name blender -ErrorAction SilentlyContinue)",
      'if (!$jobs.Count) { Write-Output 0; exit }',
      '$before = @{}', 'foreach ($p in $jobs) { $before[$p.Id] = $p.CPU }',
      '$timer = [Diagnostics.Stopwatch]::StartNew()', 'Start-Sleep -Milliseconds 300',
      'foreach ($p in $jobs) { $p.Refresh(); if (!$p.HasExited -and ($p.CPU - $before[$p.Id]) -ge ($timer.Elapsed.TotalSeconds * 0.25)) { Write-Output 1; exit } }',
      'Write-Output 0',
    ].join('; '));
    return status === '1' ? true : status === '0' ? false : null;
  }
  const jobs = query('ps', '-A', '-o', 'pcpu=,comm=');
  return jobs ? jobs.split('\n').some(row => /[ /]blender\s*$/i.test(row) && parseFloat(row) >= 25) : null;
}

export function pressure() {
  return process.platform === 'darwin' ? Number(query('sysctl', '-n', 'kern.memorystatus_vm_pressure_level')) || null : null;
}

// Node reports the process limit and headroom, including supported Linux
// cgroups. On macOS use the kernel's pressure signal instead of treating
// reclaimable file cache as occupied RAM.
export function memoryLimits(physical: number, limit: number | undefined, available: number | null) {
  const ramBytes = limit && limit > 0 ? Math.min(physical, limit) : physical;
  return { physicalRamBytes: physical, ramBytes, availableRamBytes:
    available !== null && Number.isFinite(available) && available >= 0 ? Math.min(ramBytes, available) : null };
}

export function memory() {
  return { ...memoryLimits(totalmem(), process.constrainedMemory?.(),
    process.platform === 'darwin' ? null : process.availableMemory?.() ?? null), pressure: pressure() };
}

export function graphics(smi: string, adapters: string[]) {
  // Never add VRAM across cards or assume that a hybrid laptop uses a
  // particular adapter. An unavailable counter is different from zero bytes.
  const cards = smi.split(/\r?\n/).filter(row => row.trim());
  const rows = cards.map(row => row.match(/^(.+),\s*(\d+),\s*(\d+)\s*$/))
    .filter((row): row is RegExpMatchArray => !!row && +row[2] > 0 && +row[3] <= +row[2]);
  const one = cards.length === 1 && rows.length === 1 && adapters.length <= 1 &&
    (!adapters.length || /nvidia/i.test(adapters[0])) ? rows[0] : null;
  return {
    gpu: adapters.join(' / ') || rows.map(row => row[1]).join(' / ') || null,
    unified: one ? false : null,
    vramBytes: one ? +one[2] * MiB : null,
    vramFreeBytes: one ? +one[3] * MiB : null,
  };
}

export function hardware() {
  const mac = process.platform === 'darwin';
  const display = mac ? query('system_profiler', 'SPDisplaysDataType', '-json') : '';
  let gpu;
  try { gpu = JSON.parse(display || '{}').SPDisplaysDataType?.[0]; } catch { /* Unavailable. */ }
  const driver = mac ? query('ioreg', '-r', '-c', 'AGXAccelerator', '-d', '1', '-l') : '';
  const swap = mac ? query('sysctl', '-n', 'vm.swapusage') : '';
  const adapters = process.platform === 'win32'
    ? powershell('Get-CimInstance Win32_VideoController | ForEach-Object { $_.Name }').split(/\r?\n/).filter(Boolean)
    : mac ? [] : query('lspci').split('\n').filter(s => /VGA compatible|3D controller|Display controller/i.test(s))
      .map(s => s.slice(s.indexOf(': ') + 2));
  const graphicsInfo = mac
    ? { gpu: gpu?.sppci_model ?? null, unified: process.arch === 'arm64' ? true : null, vramBytes: null, vramFreeBytes: null }
    : graphics(query('nvidia-smi', '--query-gpu=name,memory.total,memory.free', '--format=csv,noheader,nounits'), adapters);
  const disk = statfsSync('.');
  return {
    platform: process.platform, architecture: process.arch, cpu: cpus()[0]?.model, threads: availableParallelism(),
    ...memory(), ...graphicsInfo, swapUsed: swap.match(/used =\s*(\S+)/)?.[1] ?? null,
    gpuCores: Number(gpu?.sppci_cores) || null, metal: gpu?.spdisplays_mtlgpufamilysupport ?? null,
    gpuSystemInUseBytes: Number(driver.match(/"In use system memory"=(\d+)/)?.[1] ?? NaN) || null,
    freeDiskBytes: disk.bavail * disk.bsize,
  };
}
