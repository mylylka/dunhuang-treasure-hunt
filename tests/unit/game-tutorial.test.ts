import { describe, expect, it } from 'vitest';
import { hasFirstGalleryTutorial, readTutorial, tutorialKey } from '../../src/services/game-tutorial';
import { journeyStep, type JourneyContext } from '../../src/world/journey-tutorial';
import type { WorldSnapshot } from '../../src/world/types';

function scene(gallery: WorldSnapshot['currentGallery'], floor?: string): JourneyContext {
  return {
    compact: false, firstComplete: true, musicComplete: gallery === 'mogao',
    music: { chapters: [], instruments: [], dressed: false, awardReceived: false },
    murals: { completed: [], opened: false, noticeSeen: false }, viewedExhibits: 0,
    snapshot: {
      currentGallery: gallery, nearby: null, location: '', moving: false,
      checkpoint: { version: 1, position: { x: 0, z: 0 }, heading: 0, cameraYaw: 0, visitedEvents: [], walkSurface: floor },
    },
  };
}

describe('新手指引记录', () => {
  it('沿用原来两个独立入口的记录，保留跳过选择', () => {
    expect(tutorialKey('compact')).toBe('dunhuang:first-gallery-tutorial:compact:v1');
    expect(tutorialKey('connected')).toBe('dunhuang:first-gallery-tutorial:connected:v1');
    expect([...readTutorial('["walk","look","skip","skip",null]')]).toEqual(['walk', 'look', 'skip']);
    for (const invalid of [null, 'bad', '{}', 'false']) expect(readTutorial(invalid).size).toBe(0);
  });

  it('老玩家新看过的小游戏和跨馆提示不会重启院门教学', () => {
    expect(hasFirstGalleryTutorial(new Set(['rotation', 'to-music', 'instrument']))).toBe(false);
    expect(hasFirstGalleryTutorial(new Set(['look']))).toBe(true);
    expect(hasFirstGalleryTutorial(new Set(['replay']))).toBe(true);
  });
});

describe('跨馆指引', () => {
  const fresh = new Set<string>();
  it('只引向已开放的场馆，走近已有互动时让出位置', () => {
    const outside = scene(undefined);
    expect(journeyStep({ ...outside, firstComplete: false }, fresh)).toBeNull();
    expect(journeyStep(outside, fresh)).toBe('to-music');
    expect(journeyStep(outside, new Set(['to-music']))).toBeNull();
    expect(journeyStep({ ...outside, musicComplete: true }, fresh)).toBe('to-mogao');
    expect(journeyStep({ ...outside, compact: true, musicComplete: true }, fresh)).toBe('to-music');
    outside.snapshot.galleryGate = '尚未开放';
    expect(journeyStep(outside, fresh)).toBeNull();
  });

  it('首页只提示可走的两层和已就绪的乐器，阳台上不提示点击', () => {
    const court = { ...scene('music', 'music-courtyard'), compact: true };
    expect(journeyStep(court, fresh)).toBe('music-court');
    court.snapshot.checkpoint.walkSurface = 'music-floor-1';
    expect(journeyStep(court, fresh)).toBe('music-stairs');
    court.snapshot.stairAssist = { up: true, down: false, active: null };
    expect(journeyStep(court, fresh)).toBeNull();
    court.snapshot.stairAssist = undefined;
    court.snapshot.checkpoint.walkSurface = 'music-floor-2';
    expect(journeyStep(court, fresh)).toBeNull();
    court.snapshot.musicInstrumentsReady = true;
    court.snapshot.stairAssist = { up: false, down: true, active: '二楼平台' };
    expect(journeyStep(court, fresh)).toBeNull();
    court.snapshot.stairAssist.active = null;
    expect(journeyStep(court, fresh)).toBe('instrument');
    court.snapshot.checkpoint.walkSurface = 'music-gallery';
    expect(journeyStep(court, fresh)).toBeNull();
    expect(journeyStep({ ...scene('mogao', 'ground'), compact: true }, fresh)).toBeNull();
  });

  it('尊重导游对话、壁画按钮及资源加载', () => {
    const court = scene('music', 'music-courtyard');
    expect(journeyStep(court, fresh)).toBe('flying');
    court.snapshot.musicGuide = { outfit: 'plain', atBirthplace: true, nearby: true, following: false,
      canDress: false, line: 'intro', invitation: false };
    expect(journeyStep(court, fresh)).toBeNull();
    court.snapshot.musicGuide.line = null;
    expect(journeyStep(court, fresh)).toBeNull();
    court.snapshot.musicGuide.nearby = false;
    expect(journeyStep(court, fresh)).toBe('flying');
    court.snapshot.nearby = 'flying';
    expect(journeyStep(court, fresh)).toBeNull();
    court.snapshot.nearby = null;
    court.snapshot.previewEntry = 'failed';
    expect(journeyStep(court, fresh)).toBeNull();
  });

  it('九层楼按实际楼层与进度提示，保留已有的观看方向选择', () => {
    const hall = scene('mogao', 'ground');
    expect(journeyStep({ ...hall, musicComplete: false }, fresh)).toBeNull();
    hall.snapshot.hallArrival = 'guidance';
    expect(journeyStep(hall, fresh)).toBeNull();
    hall.snapshot.hallArrival = 'done';
    expect(journeyStep(hall, fresh)).toBe('ground-story');
    hall.murals.completed = ['story-demo', 'novice-story'];
    expect(journeyStep(hall, fresh)).toBe('mogao-stairs');
    hall.snapshot.checkpoint.walkSurface = 'hall-a';
    expect(journeyStep(hall, fresh)).toBe('mural-story');
    hall.snapshot.checkpoint.walkSurface = 'hall-b';
    expect(journeyStep(hall, fresh)).toBe('exhibit');
    hall.viewedExhibits = 1;
    expect(journeyStep(hall, fresh)).toBeNull();
    expect(journeyStep(hall, new Set(['replay']))).toBe('exhibit');
  });
});
