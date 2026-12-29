import type { JourneyStep } from '../services/game-tutorial';
import type { MusicGalleryProgress } from '../services/music-gallery-progress';
import type { MogaoHallAProgress } from '../services/mogao-hall-a-progress';
import type { WorldSnapshot } from './types';

export interface JourneyContext {
  snapshot: WorldSnapshot;
  compact: boolean;
  firstComplete: boolean;
  musicComplete: boolean;
  music?: MusicGalleryProgress | null;
  murals: MogaoHallAProgress;
  viewedExhibits: number;
}

/** The suggestion follows the floor the player actually entered, in any order. */
export function journeyStep({ snapshot, compact, firstComplete, musicComplete, music, murals, viewedExhibits }: JourneyContext,
  seen: ReadonlySet<string>): JourneyStep | null {
  const { currentGallery, checkpoint: { walkSurface: floor }, gallery, musicGuide: guide, stairAssist } = snapshot;
  if (!firstComplete || snapshot.nearby || snapshot.previewEntry || snapshot.galleryGate ||
      snapshot.musicGamePortalNearby || snapshot.mogaoGamePortalNearby ||
      gallery?.cue || gallery?.gate || gallery?.easelInvitation || gallery?.mural?.phase === 'invite' ||
      guide?.line || guide?.invitation || guide?.showcasing || guide?.approaching ||
      stairAssist?.active || snapshot.hallArrival === 'guidance' || snapshot.hallArrival === 'waiting' ||
      (snapshot.encounterVoice?.active && !snapshot.encounterVoice.ended) ||
      (snapshot.buddhaVoice?.active && !snapshot.buddhaVoice.ended)) return null;
  const offer = (step: JourneyStep) => seen.has(step) ? null : step;
  const replay = seen.has('replay');
  if (currentGallery === 'music') {
    if (floor === 'music-floor-2' && snapshot.musicInstrumentsReady && (!music?.instruments.length || replay)) return offer('instrument');
    if (stairAssist?.up || stairAssist?.down) return null;
    if (floor === 'music-courtyard') {
      if (compact) return offer('music-court');
      if (guide?.atBirthplace && guide.nearby) return null;
      if (musicComplete && !replay) return offer('to-mogao');
      if (!music?.chapters.length || replay) return offer('flying');
    }
    if (floor === 'music-floor-1' && (!music?.instruments.length || replay)) return offer('music-stairs');
    return null;
  }
  if (currentGallery === 'mogao') {
    if (compact || !musicComplete || stairAssist?.up || stairAssist?.down) return null;
    const ground = murals.completed.filter(id => id === 'story-demo' || id === 'novice-story').length;
    if (floor === 'ground') {
      if ((!ground || replay) && !seen.has('ground-story')) return 'ground-story';
      if (ground === 2 && (!murals.opened || replay)) return offer('mogao-stairs');
    }
    if (floor === 'hall-a' && (!murals.opened || replay)) return offer('mural-story');
    if (floor === 'hall-b' && (!viewedExhibits || replay)) return offer('exhibit');
    return null;
  }
  if (gallery?.nearby) return null;
  if (!compact && musicComplete) return offer('to-mogao');
  return offer('to-music');
}
