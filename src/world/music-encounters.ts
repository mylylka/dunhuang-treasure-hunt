import { MUSIC_HEARING_GATE, musicEncounters } from '../content/world/music-encounters';
import { inMusicCourtV4, MUSIC_LAYOUT_V4 } from './music-pavilion-rules-v004';
import type { WorldPoint } from './types';
export type MusicEncounterId = keyof typeof musicEncounters;
export interface MusicEncounterState {
  id: MusicEncounterId; time: number; duration: number; text: string;
  caption?: 'waiting' | 'speaking' | 'reading';
}
export type MusicQuestionSpeech = 'waiting' | 'playing' | 'ended' | 'unavailable';
const MUSIC_QUESTION_WAIT_SECONDS = 15;
export interface MusicPlaybackEvidence { audible:boolean; audibleTime:number }
export interface MusicEncounterOptions {
  /** Terrain v003 counts real audible playback instead of elapsed game time. */
  useAudiblePlayback?:boolean;
  hearingDuration?:number;
  musicAlreadyHeard?:boolean;
  musicAvailable?: () => boolean;
  ambientMusicQuestion?: boolean;
}
/** Visit-scoped anticipation. Mural discovery stays unavailable until its line finishes. */
export function nearMuralSteps(p:WorldPoint){
  const m=MUSIC_LAYOUT_V4.mural,a=MUSIC_LAYOUT_V4.platform;
  return p.x>=m.center[0]-m.width/2-1 && p.x<=m.center[0]+m.width/2+1 && p.z>=m.center[2]+.3 && p.z<=a.maxZ+a.run+3.7;
}
export function createMusicEncounters(initial: WorldPoint, revised=false, hearingZone?: (p:WorldPoint)=>boolean, options:MusicEncounterOptions={}) {
  const actualPlayback=!!options.useAudiblePlayback,requiredSeconds=options.hearingDuration??2.5;
  let musicHeard = options.musicAlreadyHeard??(actualPlayback?inMusicCourtV4(initial):hearingZone?inMusicCourtV4(initial):initial.x > MUSIC_HEARING_GATE.maxX);
  let hearingDelay:number|null=null;
  let lastAudibleTime=0,heardAtBaseline=0;
  let admired = false, active: MusicEncounterState | null = null;
  let musicWaiting = 0;
  function finish() { if (active?.id === 'mural') admired = true; active = null; }
  function begin(id: MusicEncounterId) {
    active = { id, time: 0, ...musicEncounters[id] };
    if (id === 'music' && options.ambientMusicQuestion) {
      active.caption = 'waiting';
      musicWaiting = 0;
    }
  }
  function updateMusicQuestion(p: WorldPoint, seconds: number, speech: MusicQuestionSpeech) {
    if (!active) return;
    if (active.caption === 'waiting' && speech !== 'playing' && (inMusicCourtV4(p) || hearingZone?.(p) === false)) {
      finish();
    } else if (active.caption === 'reading') {
      if (active.time >= active.duration) finish();
    } else if (speech === 'ended') {
      finish();
    } else if (speech === 'playing') {
      active.caption = 'speaking';
      musicWaiting = 0;
    } else {
      musicWaiting += seconds;
      if (speech === 'unavailable' || musicWaiting >= MUSIC_QUESTION_WAIT_SECONDS) {
        active.caption = 'reading';
        active.time = 0;
      }
    }
  }
  return {
    get state() { return active ? { ...active } : null; },
    get blocksMovement() { return !!active && active.caption === undefined; },
    get musicHeard() { return musicHeard; },
    get listenedSeconds() { return Math.max(0,lastAudibleTime-heardAtBaseline); },
    get muralReady() { return admired && !active; },
    update(p: WorldPoint, dt: number, speechEnded: boolean, playback?:MusicPlaybackEvidence, muralAvailable = true, musicQuestionSpeech: MusicQuestionSpeech = 'waiting') {
      if(actualPlayback&&playback&&Number.isFinite(playback.audibleTime)){
        if(playback.audibleTime<lastAudibleTime)heardAtBaseline=playback.audibleTime;
        lastAudibleTime=playback.audibleTime;
      }
      // Hysteresis prevents a doorway edge wobble from creating a new visit.
      const c = MUSIC_LAYOUT_V4.court;
      if (p.x < c.minX - .7 || p.x > c.maxX + .7 || p.z > c.frontZ + .7 || p.z < c.backZ - .7) admired = false;
      if (active) {
        active.time += dt;
        if (active.caption !== undefined) updateMusicQuestion(p, dt, musicQuestionSpeech);
        else if(revised && active.id==='mural' && active.time>.15 && speechEnded)finish();
        else if (active.time >= active.duration && (speechEnded || active.time >= active.duration + .2)) finish();
        return;
      }
      if(actualPlayback){
        if (hearingZone && !hearingZone(p)) heardAtBaseline = lastAudibleTime;
        else if(!musicHeard&&playback?.audible&&lastAudibleTime-heardAtBaseline>=requiredSeconds&&options.musicAvailable?.()!==false
          && (!options.ambientMusicQuestion || !inMusicCourtV4(p))){musicHeard=true;begin('music');return;}
        const [x,z]=MUSIC_LAYOUT_V4.mural.trigger;
        if(muralAvailable&&!admired&&inMusicCourtV4(p)&&(revised?nearMuralSteps(p):Math.hypot(p.x-x,p.z-z)<4.1))begin('mural');
        return;
      }
      if(hearingDelay!==null){hearingDelay+=dt;if(hearingDelay>=2){hearingDelay=null;begin('music');}return;}
      const g = MUSIC_HEARING_GATE;
      const canHear=hearingZone?hearingZone(p):p.x >= g.minX && p.x <= g.maxX && p.z >= g.minZ && p.z <= g.maxZ;
      if (!musicHeard && canHear) {
        musicHeard = true;if(revised)hearingDelay=0;else begin('music');return;
      }
      // A reload/preview start farther along must not remain permanently silent.
      if (hearingZone?inMusicCourtV4(p):p.x > g.maxX) musicHeard = true;
      const [x,z] = MUSIC_LAYOUT_V4.mural.trigger;
      if (muralAvailable && !admired && inMusicCourtV4(p) && (revised?nearMuralSteps(p):Math.hypot(p.x-x,p.z-z) < 4.1)) begin('mural');
    },
    skip: finish,
    reset() { musicHeard = false; hearingDelay=null; heardAtBaseline=lastAudibleTime; admired = false; active = null; },
  };
}
