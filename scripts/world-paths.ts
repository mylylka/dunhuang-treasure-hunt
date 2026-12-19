import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Git, manifests and URLs always use '/'. Only convert back to a native path
// at the filesystem boundary. A Windows checkout may contain mixed separators.
export function projectPath(value: string) {
  return value.replaceAll('\\', '/').replace(/^\.\//, '');
}

export function inspectionPath(value: string) {
  const path = projectPath(value);
  if (!/^(public\/assets\/world\/.+\.glb|art-source\/world\/.+\.blend)$/.test(path) ||
    path.includes(':') || path.split('/').some(part => !part || part === '.' || part === '..')) {
    throw new Error('请传入本版 public/assets/world/ 的 GLB 或 art-source/world/ 的 .blend 相对路径');
  }
  return path;
}

export function modelRevisionKey(file: string) {
  const key = projectPath(file);
  return /^[a-z0-9-]+\/v\d{3}\/[^/]+\.glb$/i.test(key) ? key : undefined;
}

// Read-only input for a build, validation or test run. A locally missing file
// can be borrowed only if this checkout explicitly omits that exact Git blob.
function sparseAssets(root: string) {
  const hashes = new Map<string, string>();
  if (!existsSync(resolve(root, '.git'))) return hashes;
  const listing = execFileSync('git', ['ls-files', '-t', '-s', '-z', '--', 'public/assets', 'art-source'], {
    cwd: root, encoding: 'utf8', maxBuffer: 8 * 1024 ** 2,
  });
  for (const row of listing.split('\0')) {
    const match = row.match(/^S 100(?:644|755) ([0-9a-f]+) 0\t(.+)$/);
    if (match) hashes.set(match[2], match[1]);
  }
  return hashes;
}

export function createAssetReader(root: string) {
  let index: Map<string, string> | undefined, main: string | undefined;
  return (input: string | URL) => {
    const path = input instanceof URL ? fileURLToPath(input) : resolve(root, input);
    const name = projectPath(relative(root, path));
    if (!/^(public\/assets|art-source)\//.test(name)) throw new Error('不是工程素材路径 ' + name);
    if (existsSync(path)) return readFileSync(path);
    index ??= sparseAssets(root);
    const expected = index.get(name);
    if (!expected) throw new Error('本版缺少素材 ' + name);
    main ??= dirname(execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'],
      { cwd: root, encoding: 'utf8' }).trimEnd());
    const file = name.startsWith('public/') && process.env.DUNHUANG_SHARED_PUBLIC
      ? resolve(process.env.DUNHUANG_SHARED_PUBLIC, name.slice('public/'.length)) : resolve(main, name);
    const data = readFileSync(file);
    const oid = createHash(expected.length === 64 ? 'sha256' : 'sha1')
      .update('blob ' + data.length + '\0').update(data).digest('hex');
    if (oid !== expected) throw new Error('共享素材与本版索引不符 ' + name);
    return data;
  };
}
export const readAssetFile = createAssetReader(process.cwd());

// Use the names actually mounted on disk plus this worktree's sparse entries.
// A case-insensitive read on a development machine can conceal a Linux 404.
export function publicAssets(root: string) {
  const dir = resolve(root, 'public/assets');
  const names = new Set<string>();
  if (existsSync(dir)) {
    for (const file of readdirSync(dir, { encoding: 'utf8', recursive: true, withFileTypes: true })) {
      if (file.isDirectory()) continue;
      names.add('/assets/' + projectPath(relative(dir, resolve(file.parentPath, file.name))));
    }
  }
  for (const name of sparseAssets(root).keys()) if (name.startsWith('public/')) names.add(name.slice('public'.length));
  return names;
}

export function assertPortableAssets(files: Set<string>, references: Iterable<string>) {
  const seen = new Map<string, string>();
  for (const file of files) {
    const key = file.normalize('NFC').toLowerCase();
    if (seen.has(key)) throw new Error('资源路径仅大小写或编码不同 ' + seen.get(key) + ' / ' + file);
    seen.set(key, file);
    if (file.split('/').some(part => /[<>:"\\|?*\x00-\x1f]|[ .]$|^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(part))) {
      throw new Error('Windows 无法使用这个资源名 ' + file);
    }
  }
  for (const name of references) {
    if (!files.has(name)) throw new Error('资源缺失或大小写与引用不一致 ' + name);
  }
}

export function playTarget(raw: string | undefined, port = process.env.DUNHUANG_DESERT_PORT ?? '5174') {
  if (raw === undefined) {
    if (!Number.isInteger(+port) || +port < 1 || +port > 65535) throw new Error('三馆试玩端口无效');
    return 'http://127.0.0.1:' + Number(port) + '/';
  }
  const url = URL.parse(raw);
  if (!url || !/^https?:$/.test(url.protocol) || url.username || url.password || url.search || url.hash) {
    throw new Error('请使用不含账号、口令、查询参数或片段的 HTTP 或 HTTPS 游戏首页');
  }
  return url.href;
}
