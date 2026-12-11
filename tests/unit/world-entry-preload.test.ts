import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { startWorldModel, takeWorldModel } from '../../src/services/world-model-fetch';
import { preloadConfirmedTraveler, preloadSelectionImages } from '../../src/services/world-entry-preload';
import { TERRAIN_FIRST_GALLERY_COURTYARD_MODEL, travelerModelPath, worldAssetUrl } from '../../src/content/world/assets';

describe('connected world download hints', () => {
  let hints: HTMLLinkElement[];
  beforeEach(() => {
    hints = [];
    vi.stubGlobal('window', globalThis);
    vi.stubGlobal('fetch', vi.fn(async () => new Response('model')));

    vi.stubGlobal('document', {
      baseURI: 'https://example.org/play/',
      getElementById: () => ({ dataset: { terrainCaisson: 'v001' } }),
      createElement: () => ({}),
      head: { querySelectorAll: () => hints, append: (hint: HTMLLinkElement) => hints.push(hint) },
    });
  });
  afterEach(() => { vi.unstubAllGlobals(); });

  it.each([false, true])('loads only selection artwork before confirmation (phone=%s)', phone => {
    preloadSelectionImages(phone);
    expect(hints.map(link => link.href.split('/').pop())).toEqual(phone
      ? ['background.webp', 'classic-compact.webp', 'classic-avatar.webp', 'tripo-compact.webp', 'tripo-avatar.webp']
      : ['background.webp', 'classic.webp', 'tripo.webp']);
    expect(hints.every(link => link.as === 'image' && !link.crossOrigin)).toBe(true);
  });

  it.each([false, true])('shares confirmed model downloads with the loader (phone=%s)', async phone => {
    preloadConfirmedTraveler('classic', phone, true);
    preloadConfirmedTraveler('classic', phone, true);
    const requests = vi.mocked(fetch).mock.calls;
    expect(requests).toHaveLength(5);
    expect(requests.slice(0, 2).map(([url]) => String(url))).toEqual([
      travelerModelPath('classic', phone), TERRAIN_FIRST_GALLERY_COURTYARD_MODEL,
    ].map(path => new URL(worldAssetUrl(path), document.baseURI).href));
    for (const [url] of requests.slice()) {
      const response = await takeWorldModel(url as URL, new AbortController().signal);
      expect(await response.text()).toBe('model');
    }
    expect(fetch).toHaveBeenCalledTimes(5);
  });

  it('does not speculate about the venue at a station or character change', async () => {
    preloadConfirmedTraveler('tripo', true, false);
    const url = new URL(worldAssetUrl(travelerModelPath('tripo', true)), document.baseURI);
    const owner = new AbortController();
    await takeWorldModel(url, owner.signal);
    expect(fetch).toHaveBeenCalledOnce();
    owner.abort();
    expect(vi.mocked(fetch).mock.calls[0][1]?.signal?.aborted).toBe(true);
  });

  it('lets a new visit retry an abandoned guide request', async () => {
    const url = new URL('guide.glb', document.baseURI);
    const first = new AbortController();
    startWorldModel(url, 'low', first.signal);
    first.abort();
    await takeWorldModel(url, new AbortController().signal);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(vi.mocked(fetch).mock.calls[0][1]?.signal?.aborted).toBe(true);
  });
});
