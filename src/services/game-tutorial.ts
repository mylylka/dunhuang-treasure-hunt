import type { GameType, PuzzleLevel } from '../types';

export type TutorialEdition = 'compact' | 'connected';
export type PlayStep = Exclude<GameType, 'puzzle'> | PuzzleLevel['mode'];
export type JourneyStep = 'to-music' | 'music-court' | 'music-stairs' | 'instrument' | 'flying'
  | 'to-mogao' | 'ground-story' | 'mogao-stairs' | 'mural-story' | 'exhibit';
export type TutorialStep = 'walk' | 'look' | 'interact' | 'caisson' | 'tasks' | 'outfit' | 'flying-eras' | JourneyStep | PlayStep;

// Keep the original key and skip preference when extending the first-gallery guide.
export const tutorialKey = (edition: TutorialEdition) => `dunhuang:first-gallery-tutorial:${edition}:v1`;

export function readTutorial(raw: string | null): Set<string> {
  try {
    const stored: unknown = raw && JSON.parse(raw);
    if (Array.isArray(stored)) return new Set(stored.filter(item => typeof item === 'string'));
  } catch { /* A damaged tutorial record must not prevent play. */ }
  return new Set();
}

export function hasFirstGalleryTutorial(seen: ReadonlySet<string>) {
  return ['walk', 'look', 'interact', 'caisson', 'tasks', 'replay'].some(step => seen.has(step));
}
