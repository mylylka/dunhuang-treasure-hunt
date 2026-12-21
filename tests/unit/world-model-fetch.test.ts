import { createHash } from 'node:crypto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const path = 'courtyard/v007/courtyard.glb';
const url = new URL('https://example.org/play/assets/world/' + path);
const bytes = new TextEncoder().encode('verified-model').buffer;
const revision = createHash('sha256').update(new Uint8Array(bytes)).digest('hex').slice(0, 20);
const entries = new Map<string, Response>();
const network = vi.fn(async (_url: URL, _init: RequestInit) => new Response(bytes));

beforeEach(() => {
  vi.resetModules();
  entries.clear();
  network.mockClear();
  vi.stubGlobal('__WORLD_GLB_REVISIONS__', { [path]: revision });
  vi.stubGlobal('location', {origin: url.origin});
  vi.stubGlobal('isSecureContext', true);
  vi.stubGlobal('fetch', network);
  vi.stubGlobal('caches', { open: async () => ({
    put: async (key: URL, body: Response) => entries.set(key.href, body),
    match: async (key: URL) => entries.get(key.href)?.clone(),
  }) });
});
afterEach(() => vi.unstubAllGlobals());

it('reuses verified model bytes across visits and ignores a stale copy', async () => {
  const { fetchWorldModel, rememberWorldModel } = await import('../../src/services/world-model-fetch');
  await rememberWorldModel(url, new Response(), new ArrayBuffer(3));
  expect(entries.size).toBe(0);
  await rememberWorldModel(url, new Response(), bytes);
  expect(await (await fetchWorldModel(url, {})).text()).toBe('verified-model');
  expect(network).not.toHaveBeenCalled();
  entries.set(url.href, new Response('stale'));
  await fetchWorldModel(url, {});
  expect(network.mock.calls[0][0].searchParams.get('sha')).toBe(revision);
  expect(network.mock.calls[0][1].cache).toBe('force-cache');
});

it('bypasses cached errors and survives unavailable site storage', async () => {
  vi.stubGlobal('caches', { open: async () => { throw new Error('blocked'); } });
  const { fetchWorldModel, rememberWorldModel } = await import('../../src/services/world-model-fetch');
  network.mockResolvedValueOnce(new Response('', {status:404}));
  expect((await fetchWorldModel(url, {})).ok).toBe(true);
  expect(network.mock.calls.map(([, init]) => init.cache)).toEqual(['force-cache','reload']);
  await rememberWorldModel(url, new Response(), bytes);
  expect(entries.size).toBe(0);
});

it('stores the approved courtyard under its own URL and never falls back to the old entry', async () => {
  const { worldAssetPath } = await import('../../src/content/world/assets');
  const current = worldAssetPath(path);
  const currentUrl = new URL('/play/assets/world/' + current, url);
  vi.stubGlobal('__WORLD_GLB_REVISIONS__', { [path]: 'previous', [current]: revision });
  const { fetchWorldModel, rememberWorldModel } = await import('../../src/services/world-model-fetch');
  entries.set(url.href, new Response('original', { headers: { 'X-World-Model-Revision': 'previous' } }));
  const response = await fetchWorldModel(currentUrl, {});
  expect(network).toHaveBeenCalledTimes(1);
  expect(network.mock.calls[0][0].href).toBe(currentUrl.href + '?sha=' + revision);
  await rememberWorldModel(currentUrl, response, bytes);
  expect(await (await fetchWorldModel(currentUrl, {})).text()).toBe('verified-model');
  expect(await (await fetchWorldModel(url, {})).text()).toBe('original');
  expect(network).toHaveBeenCalledTimes(1);
});
