import { worldAssetPath } from '../content/world/assets';

declare const __WORLD_GLB_REVISIONS__: Record<string, string> | undefined;
const revisions = typeof __WORLD_GLB_REVISIONS__ === 'undefined' ? {} : __WORLD_GLB_REVISIONS__;

// Some browsers evict these large responses immediately. Keep at most one
// verified copy per model path. Site storage can be disabled or full.
const largeModelPaths = ['courtyard/v007/courtyard.glb', 'mogao-upper/v003/mountain.glb',
  'mogao-upper/v003/interior.glb', 'mogao/v011/mountain.glb'];
const largeModels = new Set([...largeModelPaths, ...largeModelPaths.map(worldAssetPath)]);
const modelCache = 'dunhuang-3d-world-models-v1';
const revisionHeader = 'X-World-Model-Revision';

export async function rememberWorldModel(url: URL, response: Response, bytes: ArrayBuffer) {
  const path = url.pathname.split('/assets/world/')[1];
  const revision = revisions[path];
  if (!largeModels.has(path) || !revision || url.origin !== location.origin || url.search ||
      response.headers.has(revisionHeader) || !globalThis.isSecureContext) return;
  try {
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    const actual = Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('');
    if (actual.slice(0, revision.length) !== revision) return;
    const cache = await caches.open(modelCache);
    await cache.put(url, new Response(bytes, {headers: {[revisionHeader]: revision, 'Content-Type': 'model/gltf-binary'}}));
  } catch { /* Optional copy only. The live model already decoded successfully. */ }
}

// Only fingerprinted, same-origin models can reuse an expired HTTP cache entry.
// Missing files, dev servers and unversioned assets retain normal revalidation.
export async function fetchWorldModel(url: URL, init: RequestInit) {
  const path = url.pathname.split('/assets/world/')[1];
  if (!path) return fetch(url, init);
  const revision = revisions[path];
  if (!revision || url.origin !== location.origin || url.search) return fetch(url, init);
  if (largeModels.has(path) && globalThis.isSecureContext) {
    try {
      const saved = await (await caches.open(modelCache)).match(url);
      if (saved?.headers.get(revisionHeader) === revision && !init.signal?.aborted) return saved;
    } catch { /* Fall back to the normal HTTP cache in restricted browsers. */ }
  }
  const versioned = new URL(url);
  versioned.searchParams.set('sha', revision);
  return fetch(versioned, { ...init, cache: 'force-cache' }).then(response =>
    response.ok || init.signal?.aborted ? response : fetch(versioned, { ...init, cache: 'reload' }));
}

const pending = new Map<string, { request: Promise<Response>; controller: AbortController; timeout: number }>();

/** Overlap confirmed model requests with the engine download. Transfer ownership
 * to exactly one loader instead of relying on the lifetime of link preload. */
export function startWorldModel(url: URL, priority: RequestPriority = 'high', owner?: AbortSignal) {
  if (owner?.aborted || pending.has(url.href)) return;
  const controller = new AbortController();
  const request = fetchWorldModel(url, { priority, signal: controller.signal });
  const timeout = window.setTimeout(() => { pending.delete(url.href); controller.abort(); }, 60_000);
  const entry = { request, controller, timeout };
  pending.set(url.href, entry);
  owner?.addEventListener('abort', () => {
    if (pending.get(url.href)?.controller !== controller) return;
    pending.delete(url.href);
    clearTimeout(timeout);
    controller.abort();
  }, { once: true });
  const forget = () => {
    if (pending.get(url.href) === entry) {
      pending.delete(url.href);
      clearTimeout(timeout);
    }
  };
  void request.then(response => { if (!response.ok) forget(); }, forget);
}

export async function takeWorldModel(url: URL, signal: AbortSignal, priority?: RequestPriority) {
  const entry = pending.get(url.href);
  if (!entry) return fetchWorldModel(url, { signal, priority });
  pending.delete(url.href);
  clearTimeout(entry.timeout);
  const controller = entry.controller;
  if (signal.aborted) controller.abort();
  else signal.addEventListener('abort', () => controller.abort(), { once: true });
  return entry.request;
}
