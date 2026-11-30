import { describe, expect, it, vi } from 'vitest';
import rawLevel from '../../src/content/levels/coloring-feitian-lotus.json';
import { toTerrainPoint } from '../../src/content/world/terrain-layout-v001';
import type { ColoringLevel } from '../../src/types';
import { defaultWorldCheckpoint } from '../../src/world/session';
import { ARTWORKS_KEY, emptyArtworks, saveArtworks, withArtwork } from '../../src/services/artworks';
import { CAISSON_ONLY_GALLERY_STORAGE_KEY, canOpenFirstGalleryRoute, completeGalleryCaisson, completeGalleryMuralPart, emptyFirstGallery,
  FIRST_GALLERY_STORAGE_KEY, getFirstGalleryAccess, getGalleryEaselArtwork, importGalleryArtworks, isFirstGalleryCeremonyReady,
  isFirstGalleryUnlocked, loadFirstGallery,
  markGalleryCeremonySeen, markGalleryColoringFeedbackSeen, markGalleryIntroductionSeen, selectGalleryArtwork, submitGalleryArtwork } from '../../src/services/first-gallery';
import { CAISSON_ONLY_ENTRY_KEY, FIRST_GALLERY_ENTRY_KEY, clearGalleryColoringEntry, readGalleryColoringEntry, saveGalleryColoringDraft, startGalleryColoring } from '../../src/services/first-gallery-entry';
import type { StorageLike } from '../../src/services/progress';

const level: ColoringLevel = { ...rawLevel, schemaVersion: 1, gameType: 'coloring' };
const catalog = { levels: [level] };
const checkpoint = defaultWorldCheckpoint(toTerrainPoint('courtyard', { x: -7.4, z: -5.3 }));
const red = { 1: '#aa3322' }, blue = { 1: '#3355aa' };
const timestamp = '2026-11-05T12:00:00.000Z';
const requestId = 'a'.repeat(32);

function memory() {
  const values = new Map<string, string>();
  return { values, getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); } };
}

function begin(session: StorageLike) {
  const result = startGalleryColoring(checkpoint, level.artworkVersion, session);
  if (!result.ok) throw Error(result.message);
  return result.entry;
}

describe('第一馆进度、画架和作品库', () => {
  it('真实画架在同一关卡内刷新恢复，独立入口不能冒充或进入相邻关', () => {
    const session = memory();
    const distant = defaultWorldCheckpoint(toTerrainPoint('courtyard', { x: -12, z: -15 }));
    expect(startGalleryColoring(distant, level.artworkVersion, session).ok).toBe(false);
    const entry = begin(session);
    expect(readGalleryColoringEntry(null, session)).toBeNull();
    expect(readGalleryColoringEntry('0'.repeat(32), session)).toBeNull();
    expect(readGalleryColoringEntry(entry.token, session)).toEqual(entry);
    const state = emptyFirstGallery();
    expect(canOpenFirstGalleryRoute(state, { page: 'play', id: level.id }, catalog, null, false)).toBe(false);
    expect(canOpenFirstGalleryRoute(state, { page: 'play', id: level.id }, catalog, entry, false)).toBe(true);
    expect(canOpenFirstGalleryRoute(state, { page: 'play', id: 'coloring-rabbit' }, catalog, entry, true)).toBe(false);
    expect(canOpenFirstGalleryRoute(state, { page: 'result', id: level.id }, catalog, entry, true)).toBe(false);
    expect(saveGalleryColoringDraft(entry.token, red, {}, session)?.draft?.colors).toEqual(red);
    clearGalleryColoringEntry(entry.token, session, true);
    expect(readGalleryColoringEntry(entry.token, session)).toBeNull();
    const reopened = begin(session);
    expect(reopened.token).not.toBe(entry.token);
    expect(reopened.draft?.colors).toEqual(red);
    clearGalleryColoringEntry(reopened.token, session);
    expect(begin(session).draft).toBeUndefined();
  });

  it('提交失败不会提前挂画或发印记，重试同编号只创建一幅，并保存材质', () => {
    const store = memory(), session = memory(), entry = begin(session);
    const submission = { level, requestId: entry.token, easelClaim: entry.token, colors: red,
      materials: { 1: 'sparkle-gold-v001' } as const, submittedAt: timestamp };
    const denied = { ...store, setItem() { throw Error('quota'); } };
    expect(submitGalleryArtwork(submission, denied, session).ok).toBe(false);
    expect(loadFirstGallery(store).data).toEqual(emptyFirstGallery());
    expect(submitGalleryArtwork({ ...submission, easelClaim: requestId }, store, session).ok).toBe(false);
    expect(submitGalleryArtwork(submission, store, session).ok).toBe(true);
    expect(submitGalleryArtwork({ ...submission, colors: blue }, store, session).ok).toBe(true);
    const state = loadFirstGallery(store).data;
    expect(state.displayedArtworkId).toBe(entry.token);
    expect(state.coloringCompleted).toBe(true);
    expect(state.artworks[entry.token]).toMatchObject({ colors: red, materials: { 1: 'sparkle-gold-v001' } });
    expect(Object.keys(state.artworks)).toHaveLength(1);
  });

  it('同一标签页切换两版时各自恢复画架草稿，新入口不会读取另一版草稿', () => {
    const session = memory();
    const full = begin(session);
    expect(saveGalleryColoringDraft(full.token, red, {}, session)).not.toBeNull();
    clearGalleryColoringEntry(full.token, session, true);
    const fullDraft = session.getItem(FIRST_GALLERY_ENTRY_KEY);

    vi.stubGlobal('document', { getElementById: () => ({ dataset: { caissonOnly: 'v001' } }) });
    try {
      const compact = begin(session);
      expect(compact.draft).toBeUndefined();
      expect(saveGalleryColoringDraft(compact.token, blue, {}, session)).not.toBeNull();
      clearGalleryColoringEntry(compact.token, session, true);
      expect(begin(session).draft?.colors).toEqual(blue);
      expect(session.getItem(FIRST_GALLERY_ENTRY_KEY)).toBe(fullDraft);
      expect(session.getItem(CAISSON_ONLY_ENTRY_KEY)).not.toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }

    expect(begin(session).draft?.colors).toEqual(red);
  });

  it('旧提交只读导入，同关可收藏多次，普通提交不改变已有展品', () => {
    const store = memory(), session = memory();
    const entry = begin(session);
    const old = withArtwork(emptyArtworks(), level, red, true, timestamp);
    expect(saveArtworks(old, store)).toEqual({ ok: true });
    const raw = store.getItem(ARTWORKS_KEY);
    expect(importGalleryArtworks(catalog, store).ok).toBe(true);
    expect(importGalleryArtworks(catalog, store).ok).toBe(true);
    expect(store.getItem(ARTWORKS_KEY)).toBe(raw);
    const imported = loadFirstGallery(store).data;
    expect(Object.keys(imported.artworks)).toHaveLength(1);
    expect(imported.displayedArtworkId).toBeNull();
    expect(imported.coloringCompleted).toBe(false);
    expect(submitGalleryArtwork({ level, requestId: entry.token, easelClaim: entry.token, colors: blue, materials: {} }, store, session).ok).toBe(true);
    expect(submitGalleryArtwork({ level, requestId, colors: red, materials: {} }, store).ok).toBe(true);
    const state = loadFirstGallery(store).data;
    expect(Object.keys(state.artworks)).toHaveLength(3);
    expect(state.displayedArtworkId).toBe(entry.token);
    expect(selectGalleryArtwork(requestId, store).ok).toBe(true);
    expect(loadFirstGallery(store).data.displayedArtworkId).toBe(requestId);
  });

  it('精简版导入兼容的 2D 成品，只加入独立作品库且不改变原作和任务进度', () => {
    const store = memory();
    const artwork = withArtwork(emptyArtworks(), level, red, true, timestamp);
    expect(saveArtworks(artwork, store).ok).toBe(true);
    const originalArtwork = store.getItem(ARTWORKS_KEY);
    const fullGallery = JSON.stringify(emptyFirstGallery());
    store.setItem(FIRST_GALLERY_STORAGE_KEY, fullGallery);
    const compactGallery = { ...emptyFirstGallery(), muralParts: ['lotus', 'bird', 'grapes'], caissonCompleted: true };
    store.setItem(CAISSON_ONLY_GALLERY_STORAGE_KEY, JSON.stringify(compactGallery));

    vi.stubGlobal('document', { getElementById: () => ({ dataset: { caissonOnly: 'v001' } }) });
    try {
      expect(importGalleryArtworks(catalog, store).ok).toBe(true);
      const once = store.getItem(CAISSON_ONLY_GALLERY_STORAGE_KEY);
      expect(importGalleryArtworks(catalog, store).ok).toBe(true);
      expect(store.getItem(CAISSON_ONLY_GALLERY_STORAGE_KEY)).toBe(once);
      expect(store.getItem(ARTWORKS_KEY)).toBe(originalArtwork);
      expect(store.getItem(FIRST_GALLERY_STORAGE_KEY)).toBe(fullGallery);
      const state = loadFirstGallery(store).data;
      expect(Object.values(state.artworks)).toHaveLength(1);
      expect(Object.values(state.artworks)[0]).toMatchObject({ levelId: level.id, colors: red, submittedAt: timestamp });
      expect(state).toMatchObject({ muralParts: compactGallery.muralParts, caissonCompleted: true,
        coloringCompleted: false, ceremonySeen: false, displayedArtworkId: null });
      expect(isFirstGalleryCeremonyReady(state, true)).toBe(false);
      const [savedArtwork] = Object.values(state.artworks);
      expect(selectGalleryArtwork(savedArtwork.artworkId, store).ok).toBe(false);
      expect(store.getItem(CAISSON_ONLY_GALLERY_STORAGE_KEY)).toBe(once);
      const stale = { ...state, displayedArtworkId: savedArtwork.artworkId };
      store.setItem(CAISSON_ONLY_GALLERY_STORAGE_KEY, JSON.stringify(stale));
      expect(getGalleryEaselArtwork(loadFirstGallery(store).data)).toBeUndefined();
      expect(store.getItem(CAISSON_ONLY_GALLERY_STORAGE_KEY)).toBe(JSON.stringify(stale));
      expect(store.getItem(FIRST_GALLERY_STORAGE_KEY)).toBe(fullGallery);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('从旧收藏再配一版，刷新恢复本次草稿，提交另存而不覆盖旧作', () => {
    const store = memory(), session = memory();
    expect(submitGalleryArtwork({ level, requestId, colors: red, materials: {} }, store).ok).toBe(true);
    const play = { page: 'play', id: level.id } as const;
    const premature = startGalleryColoring(checkpoint, level.artworkVersion, session, requestId);
    if (!premature.ok) throw Error(premature.message);
    expect(canOpenFirstGalleryRoute(loadFirstGallery(store).data, play, catalog, premature.entry, false)).toBe(false);
    expect(submitGalleryArtwork({
      level, requestId: premature.entry.token, easelClaim: premature.entry.token, colors: blue, materials: {},
    }, store, session).ok).toBe(false);
    expect(loadFirstGallery(store).data).toMatchObject({ coloringCompleted: false, displayedArtworkId: null });

    const first = begin(session);
    expect(submitGalleryArtwork({ level, requestId: first.token, easelClaim: first.token, colors: blue, materials: {} }, store, session).ok).toBe(true);
    const started = startGalleryColoring(checkpoint, level.artworkVersion, session, requestId);
    if (!started.ok) throw Error(started.message);
    expect(canOpenFirstGalleryRoute(loadFirstGallery(store).data, play, catalog, started.entry, false)).toBe(true);
    const { token } = started.entry;
    expect(saveGalleryColoringDraft(token, blue, { 1: 'sparkle-silver-v001' }, session)?.draft?.colors).toEqual(blue);
    const resumed = readGalleryColoringEntry(token, session);
    expect(resumed).toMatchObject({ sourceArtworkId: requestId, draft: { colors: blue, materials: { 1: 'sparkle-silver-v001' } } });
    expect(submitGalleryArtwork({ level, requestId: token, easelClaim: token, ...resumed!.draft! }, store, session).ok).toBe(true);
    const state = loadFirstGallery(store).data;
    expect(state.artworks[requestId].colors).toEqual(red);
    expect(state.artworks[token].colors).toEqual(blue);
    expect(state.displayedArtworkId).toBe(token);
  });

  it('旧档的展品编号不会在未完成的画架上显色，收藏仍可用于再次设色', () => {
    const store = memory(), session = memory();
    expect(submitGalleryArtwork({ level, requestId, colors: red, materials: {} }, store).ok).toBe(true);
    const stale = { ...loadFirstGallery(store).data, displayedArtworkId: requestId };
    store.setItem(FIRST_GALLERY_STORAGE_KEY, JSON.stringify(stale));
    const loaded = loadFirstGallery(store);
    expect(loaded.warning).toBeNull();
    expect(getGalleryEaselArtwork(loaded.data)).toBeUndefined();
    expect(selectGalleryArtwork(requestId, store).ok).toBe(false);
    expect(store.getItem(FIRST_GALLERY_STORAGE_KEY)).toBe(JSON.stringify(stale));

    const entry = begin(session);
    expect(submitGalleryArtwork({ level, requestId: entry.token, easelClaim: entry.token, colors: blue, materials: {} }, store, session).ok).toBe(true);
    expect(getGalleryEaselArtwork(loadFirstGallery(store).data)?.colors).toEqual(blue);
    expect(selectGalleryArtwork(requestId, store).ok).toBe(true);
    expect(getGalleryEaselArtwork(loadFirstGallery(store).data)?.colors).toEqual(red);
  });

  it('已提交作品后续自动保存的草稿和旧线稿版本不会当成新快照', () => {
    const store = memory();
    const older = { ...level, artworkVersion: 'older' };
    const initial = withArtwork(emptyArtworks(), older, blue, true, timestamp);
    const submitted = withArtwork(initial, level, red, true, timestamp);
    const draft = withArtwork(submitted, level, blue, false, '2026-11-05T12:01:00.000Z');
    expect(saveArtworks(draft, store).ok).toBe(true);
    expect(importGalleryArtworks(catalog, store).ok).toBe(true);
    expect(loadFirstGallery(store).data.artworks).toEqual({});
  });

  it('刷新读到最新三事件，资格先于仪式，真实故障模式只放行纹样主题', () => {
    const store = memory(), session = memory(), entry = begin(session);
    expect(markGalleryCeremonySeen(store).ok).toBe(false);
    expect(markGalleryColoringFeedbackSeen(store).ok).toBe(false);
    expect(markGalleryIntroductionSeen('caisson', store).ok).toBe(true);
    expect(markGalleryIntroductionSeen('caisson', store).ok).toBe(true);
    expect(completeGalleryMuralPart('bird', store).ok).toBe(true);
    expect(completeGalleryCaisson(store).ok).toBe(true);
    expect(completeGalleryMuralPart('grapes', store).ok).toBe(true);
    expect(completeGalleryMuralPart('lotus', store).ok).toBe(true);
    const locked = loadFirstGallery(store).data;
    expect(isFirstGalleryUnlocked(locked)).toBe(false);
    expect(canOpenFirstGalleryRoute(locked, { page: 'games', themeId: 'patterns' }, catalog, null, true)).toBe(true);
    expect(canOpenFirstGalleryRoute(locked, { page: 'games', themeId: 'music' }, catalog, null, true)).toBe(false);
    expect(submitGalleryArtwork({ level, requestId: entry.token, easelClaim: entry.token, colors: red, materials: {} }, store, session).ok).toBe(true);
    const unlocked = loadFirstGallery(store).data;
    expect(unlocked.introductionsSeen).toEqual(['caisson']);
    expect(unlocked.muralParts).toEqual(['bird', 'grapes', 'lotus']);
    expect(unlocked.ceremonySeen).toBe(false);
    expect(getFirstGalleryAccess(unlocked, 'music')).toBe(true);
    expect(getFirstGalleryAccess(unlocked, 'stories')).toBe(false);
    expect(canOpenFirstGalleryRoute(unlocked, { page: 'result', id: level.id }, catalog, null, false)).toBe(true);
    expect(markGalleryCeremonySeen(store).ok).toBe(true);
    expect(markGalleryColoringFeedbackSeen(store).ok).toBe(true);
    expect(loadFirstGallery(store).data).toMatchObject({ ceremonySeen: true, firstSuccessSeen: true });
  });

  it('精简版新仪式要求三项完成，旧的两项通关记录保持可读且画卷开放', () => {
    const store = memory(), session = memory();
    const twoTasks = { ...emptyFirstGallery(), muralParts: ['lotus', 'bird', 'grapes'] as const, caissonCompleted: true };
    const fullRaw = JSON.stringify(twoTasks);
    store.setItem(FIRST_GALLERY_STORAGE_KEY, fullRaw);
    vi.stubGlobal('document', { getElementById: () => ({ dataset: { caissonOnly: 'v001' } }) });
    try {
      const legacyRaw = JSON.stringify({ ...twoTasks, ceremonySeen: true });
      store.setItem(CAISSON_ONLY_GALLERY_STORAGE_KEY, legacyRaw);
      const legacy = loadFirstGallery(store);
      expect(legacy.warning).toBeNull();
      expect(legacy.data).toEqual({ ...twoTasks, ceremonySeen: true });
      expect(isFirstGalleryCeremonyReady(legacy.data, true)).toBe(true);
      expect(store.getItem(CAISSON_ONLY_GALLERY_STORAGE_KEY)).toBe(legacyRaw);

      store.setItem(CAISSON_ONLY_GALLERY_STORAGE_KEY, JSON.stringify(twoTasks));
      expect(isFirstGalleryCeremonyReady(loadFirstGallery(store).data, true)).toBe(false);
      expect(markGalleryCeremonySeen(store).ok).toBe(false);

      const entry = begin(session);
      expect(submitGalleryArtwork({ level, requestId: entry.token, easelClaim: entry.token, colors: red, materials: {} }, store, session).ok).toBe(true);
      expect(isFirstGalleryCeremonyReady(loadFirstGallery(store).data, true)).toBe(true);
      expect(markGalleryCeremonySeen(store).ok).toBe(true);
      const reloaded = loadFirstGallery(store);
      expect(reloaded.warning).toBeNull();
      expect(reloaded.data).toMatchObject({ ...twoTasks, coloringCompleted: true, ceremonySeen: true, displayedArtworkId: entry.token });
      expect(store.getItem(FIRST_GALLERY_STORAGE_KEY)).toBe(fullRaw);
    } finally {
      vi.unstubAllGlobals();
    }
    expect(markGalleryCeremonySeen(store).ok).toBe(false);
    expect(loadFirstGallery(store).data.ceremonySeen).toBe(false);
  });

  it('不可读原存档先备份，备份写入受拒时保留原记录', () => {
    const store = memory();
    store.setItem(FIRST_GALLERY_STORAGE_KEY, '{bad');
    expect(loadFirstGallery(store).warning).toBeTruthy();
    const denied = { ...store, setItem(key: string, value: string) {
      if (key.startsWith(`${FIRST_GALLERY_STORAGE_KEY}:unreadable:`)) throw Error('quota');
      store.setItem(key, value);
    } };
    expect(completeGalleryCaisson(denied).ok).toBe(false);
    expect(store.getItem(FIRST_GALLERY_STORAGE_KEY)).toBe('{bad');
    expect(completeGalleryCaisson(store).ok).toBe(true);
    expect([...store.values.entries()].some(([key, value]) => key.startsWith(`${FIRST_GALLERY_STORAGE_KEY}:unreadable:`) && value === '{bad')).toBe(true);
    expect(loadFirstGallery(store).data.caissonCompleted).toBe(true);
  });
});
