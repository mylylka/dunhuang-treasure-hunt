import lightweightPaths from './world-light-v001.json' with { type: 'json' };

// Keep the authored IDs stable for placement, navigation and streaming. Preloads
// and subsequent fetches must resolve the same file before any cache lookup.
const runtimePaths = new Map<string, string>(Object.entries(lightweightPaths));
export function worldAssetPath(path: string): string {
  return runtimePaths.get(path) ?? path;
}

/** Separate from the 2D image catalogue: world resources can also be GLB/audio. */
export function worldAssetUrl(path: string): string {
  path = worldAssetPath(path);
  if (!/^[a-z0-9][a-z0-9./-]*$/i.test(path) || path.includes('..') || path.split('/').some(part => !part || part === '.')) {
    throw new Error('World asset paths must be relative to assets/world.');
  }
  return `${import.meta.env.BASE_URL}assets/world/${path}`;
}

export interface WorldStoryImage {
  url: string;
  width: number;
  height: number;
  alt: string;
}

/** Approved first art sample; later regions keep their own versioned assets. */
export const WORLD_ART_SAMPLE = {
  courtyard: 'courtyard/v002/courtyard.glb',
  traveler: 'shared/v001/traveler.glb',
} as const;

/** Square hall revision for the terrain preview, retaining the approved v002 asset. */
export const TERRAIN_COURTYARD_MODEL = 'courtyard/v006/courtyard.glb';
export const TERRAIN_FIRST_GALLERY_COURTYARD_MODEL = 'courtyard/v007/courtyard.glb';
export const TERRAIN_TRAVELER_MODEL = 'traveler-tripo/v002/traveler.glb';
/** Player model supplied for the standalone first-gallery edition. */
export const CAISSON_TRAVELER_MODEL = 'traveler-tripo/v004/traveler.glb';
/** Phone-only 2K texture derivative; original geometry and animations are retained. */
export const TERRAIN_TRAVELER_MOBILE_MODEL = 'traveler-tripo/v003/traveler-mobile-2k-candidate.glb';
export const TRIPO_TRAVELER_MODEL = 'traveler-tripo/v004/traveler.glb';
export const TRIPO_TRAVELER_MOBILE_MODEL = 'traveler-tripo/v005/traveler-mobile.glb';

export type TravelerId = 'classic' | 'tripo';

export function travelerModelPath(travelerId: TravelerId, mobile: boolean): string {
  if (travelerId === 'tripo') return mobile ? TRIPO_TRAVELER_MOBILE_MODEL : TRIPO_TRAVELER_MODEL;
  return mobile ? TERRAIN_TRAVELER_MOBILE_MODEL : TERRAIN_TRAVELER_MODEL;
}

/** Retry only the same traveler's original if its phone derivative is unavailable. */
export function travelerModelFallback(path: string): string | undefined {
  if (path === TRIPO_TRAVELER_MOBILE_MODEL) return TRIPO_TRAVELER_MODEL;
  if (path === TERRAIN_TRAVELER_MOBILE_MODEL) return TERRAIN_TRAVELER_MODEL;
  return undefined;
}
