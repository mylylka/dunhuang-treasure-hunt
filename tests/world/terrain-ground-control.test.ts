import { createHash } from 'node:crypto';
import { afterEach, expect, it, vi } from 'vitest';
import { ENVIRONMENT_GROUND_CONTROL_SIZE as size } from '../../src/content/world/environment-ground-v001';
import { writeGroundControlRows } from '../../src/world/terrain-ground-control';
import { createEnvironmentGroundMaterial } from '../../src/world/terrain-environment-materials';

// SHA-256 of all 512 × 512 RGBA texels from the original synchronous loop.
const expected = '58b82decb74bd3cb822cd46deb5db56bb7ccb4c9b12a3350d4e42f2145db91d6';
const digest = (pixels: Uint8Array) => createHash('sha256').update(pixels).digest('hex');
afterEach(() => { vi.unstubAllGlobals(); });

it('transfers the original ground mask from the worker without a copy', async () => {
  const postMessage = vi.fn();
  vi.stubGlobal('self', { postMessage });
  await import('../../src/world/terrain-ground-control.worker');
  expect(postMessage).toHaveBeenCalledOnce();
  const [pixels, options] = postMessage.mock.calls[0];
  expect(options.transfer[0]).toBe(pixels.buffer);
  expect(digest(pixels)).toBe(expected);
});

it('uses the identical sampling grid across uneven fallback slices', () => {
  const pixels = new Uint8Array(size * size * 4);
  for (let i = 0; i < size; i += 17) writeGroundControlRows(pixels, i, Math.min(i + 17, size));
  expect(digest(pixels)).toBe(expected);
});

it('keeps deferred images deferred and terminates background work on disposal', async () => {
  const terminate = vi.fn(), fetch = vi.fn();
  vi.stubGlobal('fetch', fetch);
  vi.stubGlobal('Worker', class { terminate = terminate; });
  const surface = createEnvironmentGroundMaterial(true);
  await surface.ready;
  expect(fetch).not.toHaveBeenCalled();
  surface.dispose();
  expect(terminate).toHaveBeenCalledOnce();
});

it('continues with the full-resolution local mask when workers are blocked', async () => {
  const start = vi.fn();
  vi.stubGlobal('Worker', class { constructor() { start(); throw new Error('blocked'); } });
  vi.stubGlobal('fetch', async () => new Response('fixture'));
  vi.stubGlobal('createImageBitmap', async () => ({close() {}}));
  const surface = createEnvironmentGroundMaterial();
  await surface.ready;
  expect(surface.inspect()).toMatchObject({ status: 'ready', controlSource: 'local', loadedFileTextures: 4 });
  surface.dispose();

  const returned = createEnvironmentGroundMaterial();
  await returned.ready;
  expect(returned.inspect()).toMatchObject({ status: 'ready', controlSource: 'cache', controlBuildMs: 0, loadedFileTextures: 4 });
  expect(start).toHaveBeenCalledOnce();
  expect(returned.material).not.toBe(surface.material);
  returned.dispose();
});
