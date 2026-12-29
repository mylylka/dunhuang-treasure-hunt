import { afterEach, describe, expect, it, vi } from 'vitest';
import { toTerrainPoint, fromTerrainPoint, relocateOasisPoint, TERRAIN_ROUTES, TERRAIN_ANCHORS, TERRAIN_SPAWN } from '../../src/content/world/terrain-layout-v001';
import { MUSIC_INSTRUMENT_DISPLAY_GROUPS } from '../../src/content/world/music-instrument-display-layout-v001';
import { completeGalleryCaisson, emptyFirstGallery, loadFirstGallery, FIRST_GALLERY_STORAGE_KEY, CAISSON_ONLY_GALLERY_STORAGE_KEY } from '../../src/services/first-gallery';
import { CAISSON_ONLY_WORLD_SESSION_KEY } from '../../src/services/first-gallery-entry';
import { galleryNearby } from '../../src/world/first-gallery-events';
import { isCaissonOnlyWalkable, isCoWorkMusicRouteWalkable, isCoWorkOutdoorWalkable } from '../../src/world/caisson-only-scope';
import { coWorkMusicSessionOptions, sanitizeCoWorkMusicCheckpoint } from '../../src/world/connected-gallery-session';
import { defaultWorldCheckpoint, loadWorldSession } from '../../src/world/session';
import { moveTerrainPlayer, sanitizeTerrainPosition, TERRAIN_CAISSON_ONLY_PLAYER_COLLIDERS, TERRAIN_FIRST_GALLERY_PLAYER_COLLIDERS } from '../../src/world/terrain-rules-v001';
import { terrainCameraSpace } from '../../src/world/terrain-camera-v001';
import { PATTERN_STATIONS } from '../../src/world/pattern-interactives';

afterEach(() => vi.unstubAllGlobals());

describe('精简版第一馆', () => {
  it('精简版保留第一馆装置及画卷台旁展架、颜料小柜的原有碰撞', () => {
    const ids = ['terrain-courtyard-hall-v003-pattern-display', 'terrain-courtyard-hall-v003-pigment-rack'];
    expect(TERRAIN_CAISSON_ONLY_PLAYER_COLLIDERS.some(solid => solid.id === 'terrain-courtyard-hall-v003-workbench')).toBe(true);
    for (const id of ids) {
      const full = TERRAIN_FIRST_GALLERY_PLAYER_COLLIDERS.find(solid => solid.id === id);
      expect(full).toBeDefined();
      expect(TERRAIN_CAISSON_ONLY_PLAYER_COLLIDERS.find(solid => solid.id === id)).toEqual(full);
    }
    const full = terrainCameraSpace(true, true);
    const compact = terrainCameraSpace(true, true, false, false, false, true);
    expect(compact.orientedBoxes).toEqual(full.orientedBoxes);
    for (const station of PATTERN_STATIONS) {
      expect(TERRAIN_CAISSON_ONLY_PLAYER_COLLIDERS.some(solid => solid.id === `terrain-courtyard-${station.id}`)).toBe(true);
      const { x, z } = toTerrainPoint('courtyard', station.position);
      const point = { x, z };
      expect(sanitizeTerrainPosition(point, true, false, false, true)).toEqual(TERRAIN_SPAWN);
      expect(sanitizeTerrainPosition(point, true)).toEqual(TERRAIN_SPAWN);
    }
  });
  it('藻井使用独立记录，完整三馆的第一馆存档不变', () => {
    const records = new Map<string, string>();
    const storage = { getItem: (key: string) => records.get(key) ?? null,
      setItem: (key: string, value: string) => { records.set(key, value); } };
    expect(completeGalleryCaisson(storage).ok).toBe(true);
    const original = records.get(FIRST_GALLERY_STORAGE_KEY);
    vi.stubGlobal('document', { getElementById: () => ({ dataset: { caissonOnly: 'v001' } }) });
    expect(loadFirstGallery(storage).data.caissonCompleted).toBe(false);
    expect(completeGalleryCaisson(storage).ok).toBe(true);
    expect(loadFirstGallery(storage).data.caissonCompleted).toBe(true);
    expect(records.get(CAISSON_ONLY_GALLERY_STORAGE_KEY)).toBeDefined();
    expect(records.get(FIRST_GALLERY_STORAGE_KEY)).toBe(original);
  });

  it('画架与藻井可互动，画卷按完成状态开放，漫游限定在第一馆', () => {
    expect(galleryNearby(toTerrainPoint('courtyard', { x: -12, z: -15 }), true)).toBe('caisson');
    expect(galleryNearby(toTerrainPoint('courtyard', { x: -6.5, z: -3.9 }), true)).toBe('easel');
    expect(galleryNearby(toTerrainPoint('courtyard', { x: -19, z: -1.7 }), true)).toBeNull();
    expect(galleryNearby(toTerrainPoint('courtyard', { x: -19, z: -1.7 }), true, true)).toBe('scroll');
    expect(isCaissonOnlyWalkable(TERRAIN_SPAWN)).toBe(true);
    expect(isCaissonOnlyWalkable(toTerrainPoint('courtyard', { x: -12, z: -15 }))).toBe(true);
    expect(isCaissonOnlyWalkable(toTerrainPoint('music', { x: 46, z: -9 }))).toBe(false);
    expect(isCaissonOnlyWalkable(toTerrainPoint('cliff', { x: 122, z: -68 }))).toBe(false);
  });
});

describe('Co-Work 乐舞坊漫游', () => {
  it('石板路连续通往乐舞坊，可走近月牙泉内岸，九层楼岔路和水面均在通行范围外', () => {
    const musicRoute = TERRAIN_ROUTES.find(({ id }) => id === 'courtyard-to-valley')!;
    const cliffRoute = TERRAIN_ROUTES.find(({ id }) => id === 'lake-to-cliff')!;
    expect(musicRoute.points.every(isCoWorkMusicRouteWalkable)).toBe(true);
    expect(isCoWorkMusicRouteWalkable(toTerrainPoint('music', { x: 80, z: 10 }))).toBe(true);
    expect(isCoWorkMusicRouteWalkable(toTerrainPoint('music', { x: 96, z: -10 }))).toBe(false);
    expect(isCoWorkMusicRouteWalkable(toTerrainPoint('music', { x: 53, z: 45 }))).toBe(false);
    const beyondSharedFork = cliffRoute.points.filter(point => fromTerrainPoint('music', point).z > 17.2);
    expect(beyondSharedFork.some(isCoWorkMusicRouteWalkable)).toBe(false);
  });

  it('临时解锁后可沿整条石板路走上九层楼外台阶，保留湖岸碰撞与门前边界', () => {
    const road = TERRAIN_ROUTES.find(({ id }) => id === 'lake-to-cliff')!;
    const stairs = Array.from({ length: 25 }, (_, i) => toTerrainPoint('cliff', { x: 122, z: -40 - i }));
    let position = TERRAIN_ANCHORS.musicGate;
    for (const target of [...road.points, ...stairs]) {
      const next = moveTerrainPlayer(position, { x: target.x - position.x, z: target.z - position.z }, true, [], true, true);
      expect(isCoWorkOutdoorWalkable(next, true)).toBe(true);
      expect(Math.hypot(next.x - target.x, next.z - target.z)).toBeLessThan(.001);
      position = target;
    }
    expect(isCoWorkOutdoorWalkable(relocateOasisPoint({ x: 233, z: 15 }), true)).toBe(false);
    for (const z of [-65, -68, -75, -83]) {
      expect(isCoWorkOutdoorWalkable(toTerrainPoint('cliff', { x: 122, z }), true)).toBe(false);
    }
  });

  it('临时解锁中从设置返回保留楼前站位，正常档和旧展厅站位不放行', () => {
    const position = toTerrainPoint('cliff', { x: 122, z: -63 });
    const outdoor = defaultWorldCheckpoint({ ...position, heading: .25 });
    expect(sanitizeCoWorkMusicCheckpoint(outdoor, true, true, true).position).toEqual(outdoor.position);
    expect(sanitizeCoWorkMusicCheckpoint(outdoor, true).position).toEqual(TERRAIN_SPAWN);
    const inside = { ...outdoor, position: toTerrainPoint('cliff', { x: 122, z: -82 }), walkSurface: 'hall-a' };
    expect(sanitizeCoWorkMusicCheckpoint(inside, true, true, true).position).toEqual(TERRAIN_SPAWN);
  });

  it('仅 Co-Work 第一馆三项完成后恢复二楼位置，旧收卷和三馆版进度不放行', () => {
    const { x, z } = toTerrainPoint('music', { x: 40, z: -26 });
    const upstairs = { ...defaultWorldCheckpoint({ x, z, heading: .5 }), walkSurface: 'music-floor-2', cameraYaw: 1.3 };
    const localRecords = new Map<string, string>();
    const localStorage = { getItem: (key: string) => localRecords.get(key) ?? null };
    const rawPosition = JSON.stringify(upstairs);
    const sessionStorage = { getItem: () => rawPosition, setItem: vi.fn() };
    const options = coWorkMusicSessionOptions();
    expect(options.key).toBe(CAISSON_ONLY_WORLD_SESSION_KEY);
    vi.stubGlobal('document', { getElementById: () => ({ dataset: { caissonOnly: 'v001' } }) });
    vi.stubGlobal('window', { localStorage });

    const legacy = { ...emptyFirstGallery(), muralParts: ['lotus', 'bird', 'grapes'], caissonCompleted: true, ceremonySeen: true };
    const artwork = { artworkId: 'sample', levelId: 'coloring-feitian-lotus', artworkVersion: 'v001', colors: { '1': '#aa7733' },
      materials: {}, submittedAt: '2026-12-04T00:00:00.000Z' };
    const completed = { ...legacy, coloringCompleted: true, artworks: { sample: artwork }, displayedArtworkId: 'sample' };
    expect(loadWorldSession(sessionStorage, options).data.position).toEqual(TERRAIN_SPAWN);
    localRecords.set(FIRST_GALLERY_STORAGE_KEY, JSON.stringify(completed));
    localRecords.set(CAISSON_ONLY_GALLERY_STORAGE_KEY, JSON.stringify(legacy));
    expect(loadWorldSession(sessionStorage, options).data.position).toEqual(TERRAIN_SPAWN);
    localRecords.set(CAISSON_ONLY_GALLERY_STORAGE_KEY, JSON.stringify(completed));
    expect(loadWorldSession(sessionStorage, options).data).toEqual(upstairs);
    expect(sessionStorage.setItem).not.toHaveBeenCalled();
    expect(sanitizeCoWorkMusicCheckpoint({ ...upstairs, position: TERRAIN_ANCHORS.cliffDoor }, true).position).toEqual(TERRAIN_SPAWN);
  });

  it('旧站位落在新增展台内时，从二楼同层安全点恢复', () => {
    const { x: safeX, z: safeZ } = toTerrainPoint('music', { x: 43.1, z: -27 });
    for (const { position: [x, , z] } of MUSIC_INSTRUMENT_DISPLAY_GROUPS) {
      const position = toTerrainPoint('music', { x, z });
      const checkpoint = { ...defaultWorldCheckpoint({ ...position, heading: .5 }), walkSurface: 'music-floor-2' };
      expect(sanitizeCoWorkMusicCheckpoint(checkpoint, true)).toEqual({ ...checkpoint, position: { x: safeX, z: safeZ } });
    }
  });
});
