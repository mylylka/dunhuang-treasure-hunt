import { GALLERY_EASEL_YARD_FRONT, GALLERY_INTRO, GALLERY_TARGETS, type GalleryInteraction, type GalleryLine } from '../content/world/first-gallery-v001';
import { TERRAIN_COURTYARD_EXPANSION } from '../content/world/terrain-layout-v001';
import { fromTerrainPoint } from './terrain-rules-v001';
import { inMuralReach, type FirstGalleryMuralSnapshot } from './first-gallery-mural';
import type { WorldPoint } from './types';

export interface FirstGallerySnapshot {
  nearby: GalleryInteraction | null;
  easelInvitation: boolean;
  easelReady: boolean;
  line: GalleryLine | null;
  cue: GalleryLine | null;
  cueId: number;
  gate: string | null;
  betweenLines: boolean;
  mural?: FirstGalleryMuralSnapshot;
  muralPreparation?: 'loading' | 'failed';
}
const easelEnterRadius = 5.2, easelLeaveRadius = 5.9;

export function galleryNearby(point: WorldPoint, caissonOnly = false, portalOpen = false, previous: GalleryInteraction | null = null): GalleryInteraction | null {
  const p = fromTerrainPoint('courtyard', point);
  const distance = (target: keyof typeof GALLERY_TARGETS) => Math.hypot(point.x - GALLERY_TARGETS[target].x, point.z - GALLERY_TARGETS[target].z);
  // Keep the wider reach on the courtyard side of both perimeter walls.
  if (p.z < GALLERY_EASEL_YARD_FRONT && p.x <= TERRAIN_COURTYARD_EXPANSION.floor.maxX &&
    distance('easel') <= (previous === 'easel' ? easelLeaveRadius : easelEnterRadius)) return 'easel';
  if (inMuralReach(p)) return 'mural';
  const caissonDepth = p.z + 15;
  // Extend only the entrance-facing edge, by two of the hall's 17/13 m tiles.
  const approachReach = caissonDepth > 0 ? 3.9 + 2 * (17 / 13) : 3.9;
  if (Math.hypot((p.x + 12) / 3.9, caissonDepth / approachReach) < 1) return 'caisson';
  if ((!caissonOnly || portalOpen) && distance('scroll') < 3.0) return 'scroll';
  return null;
}
/** Whole building footprints, including side/rear approaches, share the same
 * progress check as the routes. The path remains continuous outside them. */
export function galleryBlockedRegion(point: WorldPoint, unlocked: boolean, cliffUnlocked = false): 'music' | 'stories' | null {
  const cliff = fromTerrainPoint('cliff', point);
  if (!cliffUnlocked && cliff.x > 86 && cliff.x < 158 && cliff.z > -137 && cliff.z < 30) return 'stories';
  const music = fromTerrainPoint('music', point);
  if (!unlocked && music.x > 25 && music.x < 80 && music.z > -42 && music.z < 13) return 'music';
  return null;
}
/** One short cue at a time. No timers survive leaving or a new input. */
export function createFirstGalleryEvents(initialSeen: readonly GalleryInteraction[] = [], caissonOnly = false) {
  const seen = new Set<GalleryInteraction>(initialSeen);
  let nearby: GalleryInteraction | null = null, queue: readonly GalleryLine[] = [], index = 0, time = 0, cueId = 0;
  let introduction: GalleryInteraction | null = null, finishedIntroduction: GalleryInteraction | null = null;
  let gate: string | null = null, gateTime = 0;
  let easelCompleted = false;
  let easelInvitationDismissed = false;
  let introductionsAllowed = false;
  let retainWhileMoving = false;
  let pauseRemaining = 0;
  let onCueSettled: ((finished: boolean) => void) | undefined;
  const current = () => queue[index] ?? null;
  function settleCue(finished: boolean) {
    const callback = onCueSettled;
    onCueSettled = undefined;
    callback?.(finished);
  }
  function cancel() {
    introduction = null; queue = []; index = 0; time = 0; pauseRemaining = 0; retainWhileMoving = false; cueId++;
    settleCue(false);
  }
  function say(lines: readonly GalleryLine[], retain = false, onSettled?: (finished: boolean) => void) {
    cancel();
    queue = lines;
    retainWhileMoving = retain;
    onCueSettled = onSettled;
  }
  const easelInvitation = () => introductionsAllowed && nearby === 'easel' && !easelInvitationDismissed &&
    !current() && !easelCompleted && !seen.has('easel');
  function nextCue() {
    index++; time = 0; cueId++;
    if (!current()) {
      retainWhileMoving = false;
      if (introduction) {
        seen.add(introduction);
        finishedIntroduction = introduction;
        introduction = null;
      }
      settleCue(true);
    }
  }
  function advanceCue() {
    const line = current();
    if (!line || pauseRemaining > 0) return false;
    if (line.pauseAfter && index + 1 < queue.length) {
      pauseRemaining = line.pauseAfter;
      cueId++;
    } else nextCue();
    return true;
  }
  return {
    cancel, say, advanceCue,
    respondToEaselInvitation(response: 'look' | 'explore') {
      if (!easelInvitation()) return false;
      if (response === 'look') {
        say(GALLERY_INTRO.easel);
        introduction = 'easel';
      } else easelInvitationDismissed = true;
      return true;
    },
    cancelOnMotion() { if (!retainWhileMoving) cancel(); },
    consumeIntroduction() { const id = finishedIntroduction; finishedIntroduction = null; return id; },
    block(region: 'music' | 'stories' | 'third-locked' | 'loading' | 'failed') {
      gate = {
        music: '完成第一馆的三项探索，便可前往乐舞坊。',
        stories: '这座洞窟将在后续章节开放。',
        'third-locked': '完成第二馆的三项探索，便可前往九层楼。',
        loading: '前方场馆正在准备。',
        failed: '前方场馆暂未载入，可以继续探索附近。',
      }[region];
      gateTime = 3;
    },
    update(point: WorldPoint, moving: boolean, dt: number, completed: { mural: boolean; caisson: boolean; easel: boolean; unlocked: boolean }, allowIntroduction = true, audioManaged = false, elapsedSeconds = dt) {
      easelCompleted = completed.easel;
      introductionsAllowed = allowIntroduction;
      const next = galleryNearby(point, caissonOnly, completed.unlocked, nearby);
      if (next !== nearby) { cancel(); nearby = next; easelInvitationDismissed = false; }
      gateTime -= dt; if (gateTime <= 0) gate = null;
      if (moving && !retainWhileMoving) {
        if (current()) cancel();
        return;
      }
      if (current()) {
        if (pauseRemaining > 0) {
          pauseRemaining = Math.max(0, pauseRemaining - elapsedSeconds);
          if (pauseRemaining === 0) nextCue();
          return;
        }
        time += dt;
        const line = current()!;
        if (!(audioManaged && line.narration) && time > (line.duration ?? 3.8) + .55) advanceCue();
      }
    },
    snapshot(): FirstGallerySnapshot {
      const cue = current();
      const betweenLines = pauseRemaining > 0;
      return { nearby, easelInvitation: easelInvitation(), easelReady: easelCompleted || seen.has('easel'),
        line: !betweenLines && (cue?.narration || time >= .55) ? cue : null, cue, cueId, gate, betweenLines };
    },
  };
}
