import stations from '../content/world/pattern-interactives-v001.json';
import caisson from '../content/world/caisson-three-hares-v002.json';
import { startWorldModel } from './world-model-fetch';
import {
  TERRAIN_FIRST_GALLERY_COURTYARD_MODEL, travelerModelPath, worldAssetUrl, type TravelerId,
} from '../content/world/assets';
import { travelerProfiles } from './traveler-selection';

export const selectionBackground = 'traveler-selection/v004/background.webp';

function hint(path: string) {
  const link = document.createElement('link');
  link.rel = 'preload';
  link.as = 'image';
  if (path === selectionBackground) link.fetchPriority = 'high';
  link.href = worldAssetUrl(path);
  if (!Array.from(document.head.querySelectorAll<HTMLLinkElement>('link[rel="preload"]'))
    .some(existing => existing.href === link.href && existing.as === link.as)) document.head.append(link);
}

/** Start only images already used by this layout while React and the catalogue download. */
export function preloadSelectionImages(phone: boolean) {
  hint(selectionBackground);
  for (const profile of Object.values(travelerProfiles)) {
    hint(phone ? profile.compact : profile.portrait);
    if (phone) hint(profile.avatar);
  }
}

/** Called only on confirmation, never on selection, hover or 2D entry. */
export function preloadConfirmedTraveler(id: TravelerId, phone: boolean, startsAtCourtyard: boolean) {
  startWorldModel(new URL(worldAssetUrl(travelerModelPath(id, phone)), document.baseURI));
  if (!startsAtCourtyard) return;
  startWorldModel(new URL(worldAssetUrl(TERRAIN_FIRST_GALLERY_COURTYARD_MODEL), document.baseURI));
  for (const station of stations) startWorldModel(new URL(worldAssetUrl(station.asset), document.baseURI), 'auto');
  if (document.getElementById('root')?.dataset.terrainCaisson === 'v001') {
    startWorldModel(new URL(worldAssetUrl(caisson.asset), document.baseURI), 'auto');
  }
}
