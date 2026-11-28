import { expect, test, type Locator, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { MUSIC_INSTRUMENTS } from '../../src/content/world/music-instruments-v001';
import type { ColoringLevel } from '../../src/types';

const rawLevel = JSON.parse(readFileSync('src/content/levels/coloring-feitian-lotus.json', 'utf8')) as ColoringLevel;
const galleryPath = '/first-gallery-v001.html';
const galleryKey = 'dunhuang:first-gallery:v1';
const worldKey = 'dunhuang:first-gallery-world:v1';
const oldArtworksKey = 'dunhuang:artworks:v2';

async function selectClassicTraveler(page: Page) {
  await page.addInitScript(() => localStorage.setItem('dunhuang:traveler-selection:v1', 'classic'));
}

async function confirmClassicTraveler(page: Page) {
  await expect(page.getByRole('radio', { name: '鸣沙' })).toBeChecked();
  await page.getByRole('button', { name: '开启敦煌之旅' }).click();
}

async function acceptEaselInvitation(page: Page) {
  const invitation = page.getByTestId('gallery-easel-invite');
  const subtitle = page.locator('.gallery-subtitle');
  await expect(invitation.getByRole('button', { name: '自由探索' })).toBeVisible({ timeout: 45000 });
  await expect(subtitle).toHaveCount(0);
  await invitation.getByRole('button', { name: '看看画架' }).click();
  await expect(subtitle).toContainText('怎么一点颜色都没有');
  await expect(subtitle).toContainText('旁边还有颜料呢', { timeout: 15000 });
  await expect(page.getByTestId('gallery-interact')).toBeVisible({ timeout: 15000 });
}

async function denySaveTo(page: Page, key: string) {
  await page.evaluate(key => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function (this: Storage, name: string, value: string) {
      if (this === localStorage && name === key) throw new DOMException('test quota', 'QuotaExceededError');
      return original.call(this, name, value);
    };
    window.addEventListener('test-restore-gallery-save', () => { Storage.prototype.setItem = original; }, { once: true });
  }, key);
}
async function restoreSave(page: Page) {
  await page.evaluate(() => window.dispatchEvent(new Event('test-restore-gallery-save')));
}

test('剧情入口拒绝 2D 直链和伪造画架查询参数', async ({ page }) => {
  for (const hash of [
    '#/themes',
    '#/theme/patterns',
    '#/theme/patterns/games/coloring',
    '#/play/coloring-feitian-lotus',
    '#/result/coloring-feitian-lotus',
  ]) {
    await page.goto(`${galleryPath}?source=easel&token=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa${hash}`);
    await expect(page.getByRole('heading', { name: '这个入口尚未开放' })).toBeVisible();
    await expect(page.getByRole('button', { name: '兼容游玩' })).toHaveCount(0);
    await expect(page.getByTestId('phaser-player')).toHaveCount(0);
  }
  expect(await page.evaluate(key => localStorage.getItem(key), galleryKey)).toBeNull();
});

test('3D仍在加载时可直接进入游戏世界，飞天只显示可玩的两种玩法', async ({ page, isMobile }) => {
  await selectClassicTraveler(page);
  const chapters = JSON.parse(readFileSync('src/content/world/flying-history-art-v001.json', 'utf8')) as unknown[];
  const unlockedMusic = [
    ...chapters.map((_, index) => `chapter:${index + 1}`),
    ...MUSIC_INSTRUMENTS.map(({ id }) => `instrument:${id}`),
    'outfit',
  ];
  await page.addInitScript(keys => {
    for (const key of keys) localStorage.setItem(`dunhuang:music-gallery:progress:v1:${key}`, 'yes');
  }, unlockedMusic);
  let unblockModel!: () => void;
  const blockedModel = new Promise<void>(resolve => { unblockModel = resolve; });
  await page.route('**/traveler-tripo/{v002,v003}/*.glb', async route => {
    await blockedModel;
    await route.abort();
  });
  try {
    await page.goto(galleryPath, { waitUntil: 'domcontentloaded' });
    await confirmClassicTraveler(page);
    await expect(page.getByTestId('world-host')).toHaveAttribute('data-ready', 'false');
    // The button should commit the menu without waiting for the browser's hash event.
    await page.evaluate(() => window.addEventListener('hashchange', event => {
      if (event.newURL.endsWith('#/themes')) event.stopImmediatePropagation();
    }, true));
    const enter = page.getByRole('link', { name: '直接进入游戏世界' });
    if (isMobile) await enter.tap();
    else await enter.click();
    await expect(page).toHaveURL(/#\/themes$/);
    const music = page.getByRole('link', { name: '飞天、乐舞与服饰' });
    await expect(music).toBeVisible({ timeout: 2000 });
    await expect(page.getByTestId('world-host')).toHaveCount(0);
    if (isMobile) await music.tap();
    else await music.click();
    await expect(page.locator('.game-choice-card h2')).toHaveText(['计时找物', '影子配对']);
  } finally {
    unblockModel();
  }
});

test('普通填色保存后原画架提示、作品和操作同屏，新收藏不替换展品', async ({ page, isMobile }) => {
  const exhibit = {
    artworkId: 'exhibit',
    levelId: rawLevel.id,
    artworkVersion: rawLevel.artworkVersion,
    colors: { 36: '#a85030' },
    materials: {},
    submittedAt: '2026-11-05T00:00:00.000Z',
  };
  await page.addInitScript(({ key, exhibit, legacyKey, version, id }) => {
    if (localStorage.getItem(key) !== null) return;
    localStorage.setItem(key, JSON.stringify({
      version: 1, muralParts: ['lotus', 'bird', 'grapes'], caissonCompleted: true, coloringCompleted: true, ceremonySeen: true,
      artworks: { exhibit }, displayedArtworkId: exhibit.artworkId,
    }));
    localStorage.setItem(legacyKey, JSON.stringify({ version: 2, artworks: { [id]: { [version]: {
      colors: { 36: '#a9a9a9' }, materials: { 36: 'sparkle-silver-v001' }, updatedAt: '2026-11-05T00:01:00.000Z',
    } } } }));
  }, { key: galleryKey, exhibit, legacyKey: oldArtworksKey, version: rawLevel.artworkVersion, id: rawLevel.id });
  await page.goto(`${galleryPath}#/play/coloring-feitian-lotus`);
  const finish = page.getByRole('button', { name: '完成作品', exact: true });
  await expect(finish).toBeEnabled({ timeout: 45000 });
  await denySaveTo(page, oldArtworksKey);
  await finish.click();
  const retrySave = page.getByRole('button', { name: '重试保存作品' });
  await expect(retrySave).toBeVisible();
  await expect(page).toHaveURL(/#\/play\/coloring-feitian-lotus$/);
  expect(await page.evaluate(key => Object.keys(JSON.parse(localStorage.getItem(key)!).artworks), galleryKey)).toEqual(['exhibit']);
  await restoreSave(page);
  await denySaveTo(page, galleryKey);
  await retrySave.click();
  const retryCollection = page.getByRole('button', { name: '重试收藏作品' });
  await expect(retryCollection).toBeVisible();
  await expect(page).toHaveURL(/#\/play\/coloring-feitian-lotus$/);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('dunhuang:progress:v1') ?? '{}').completed?.['coloring-feitian-lotus'])).toBeUndefined();
  await restoreSave(page);
  await retryCollection.click();
  await expect(page).toHaveURL(/#\/result\/coloring-feitian-lotus$/);
  const result = page.getByTestId('coloring-result-page');
  const notice = result.getByText('可以到 3D 世界的画架，从作品库选择这幅画来展示。', { exact: true });
  const artwork = result.getByTestId('coloring-result-canvas');
  const exportButton = result.getByRole('button', { name: '导出PNG', exact: true });
  await expect(result.getByTestId('result-primary-action')).toBeVisible();
  await expect(result.getByRole('button', { name: '继续创作', exact: true })).toBeVisible();
  for (const element of [notice, artwork]) {
    await expect(element).toBeVisible();
    await expect(element).toBeInViewport({ ratio: 1 });
  }
  for (const action of [exportButton, ...await result.locator('.result-actions :is(a, button)').all()]) {
    await expect(action).toBeEnabled();
    await expect(action).toBeInViewport({ ratio: 1 });
    if (isMobile) {
      const bounds = (await action.boundingBox())!;
      expect(bounds.width).toBeGreaterThanOrEqual(44);
      expect(bounds.height).toBeGreaterThanOrEqual(44);
    }
  }
  if (isMobile) expect((await artwork.boundingBox())!.height).toBeGreaterThanOrEqual(120);
  await expect(page.getByTestId('world-host')).toHaveCount(0);
  const data = await page.evaluate(key => JSON.parse(localStorage.getItem(key)!), galleryKey);
  expect(data.displayedArtworkId).toBe(exhibit.artworkId);
  expect(data.artworks.exhibit).toEqual(exhibit);
  expect(Object.values(data.artworks)).toHaveLength(2);
  expect(Object.values(data.artworks)).toContainEqual(expect.objectContaining({ materials: { 36: 'sparkle-silver-v001' } }));
});

test('画架任务完成前只能给线稿设色，回到原位后才可欣赏和上架旧作', async ({ page, isMobile }) => {
  test.setTimeout(120000);
  await selectClassicTraveler(page);
  const submittedAt = '2020-01-01T00:00:00.000Z';
  const oldColors = { 36: '#a9a9a9' };
  const oldMaterials = { 36: 'sparkle-silver-v001' };
  const oldArtworkId = `legacy:${rawLevel.id}:${rawLevel.artworkVersion}:${submittedAt}`;
  const ordinaryArtworks = JSON.stringify({ version: 2, artworks: { [rawLevel.id]: { [rawLevel.artworkVersion]: {
    colors: oldColors, materials: oldMaterials, submittedAt, updatedAt: submittedAt,
  } } } });
  await page.addInitScript(({ key, value }) => localStorage.setItem(key, value), { key: oldArtworksKey, value: ordinaryArtworks });
  await page.goto(`${galleryPath}?view=easel`);
  await confirmClassicTraveler(page);
  const interact = page.getByTestId('gallery-interact');
  const world = page.getByTestId('world-host');
  const activate = (control: Locator) => isMobile ? control.tap() : control.click();
  const readGallery = () => page.evaluate(key => JSON.parse(localStorage.getItem(key)!), galleryKey);
  const readOrdinaryArtworks = () => page.evaluate(key => localStorage.getItem(key), oldArtworksKey);
  await expect(world).toHaveAttribute('data-ready', 'true', { timeout: 45000 });
  await acceptEaselInvitation(page);
  expect(await readGallery()).toMatchObject({
    coloringCompleted: false, displayedArtworkId: null, artworks: {
      [oldArtworkId]: { colors: oldColors, materials: oldMaterials },
    },
  });
  const worldCanvas = await world.locator('canvas').elementHandle();
  const source = await page.evaluate(() => {
    const terrain = Reflect.get(window, '__terrain');
    return terrain.inspect().checkpoint;
  });
  await activate(interact);
  const easel = page.getByRole('dialog', { name: '画架设色' });
  const open = easel.getByRole('button', { name: '开始设色', exact: true });
  await expect(open).toBeVisible();
  await expect(easel.getByRole('button', { name: /作品库|欣赏|挂到画架上|再配一版/ })).toHaveCount(0);
  await activate(open);
  await expect(page).toHaveURL(/#\/play\/coloring-feitian-lotus$/);
  await expect(world).toBeHidden();
  expect(await worldCanvas!.evaluate(canvas => canvas.isConnected)).toBe(true);
  await expect(page.getByRole('button', { name: '1×', exact: true })).toBeEnabled({ timeout: 45000 });
  const finish = page.getByRole('button', { name: '完成作品', exact: true });
  await expect(finish).toBeDisabled();
  const host = page.getByTestId('phaser-player');
  const layout = JSON.parse((await host.getAttribute('data-layout'))!);
  const point = rawLevel.regions.find(item => item.id === 36)!.point;
  const position = { x: layout.image.x + point.x * layout.image.width, y: layout.image.y + point.y * layout.image.height };
  if (isMobile) await host.locator('canvas').tap({ position });
  else await host.locator('canvas').click({ position });
  await expect(finish).toBeEnabled();
  expect(await readOrdinaryArtworks()).toBe(ordinaryArtworks);
  const savingFeedback = await finish.evaluateHandle(button => {
    const observed = { disabled: false, observer: new MutationObserver(() => {
      if (button.textContent?.includes('正在保存')) observed.disabled = (button as HTMLButtonElement).disabled;
    }) };
    observed.observer.observe(button, { subtree: true, childList: true, characterData: true, attributes: true });
    return observed;
  });
  await activate(finish);
  await expect(page).toHaveURL(/#\/$/);
  await expect(page.locator('.traveler-selection')).toHaveCount(0);
  await expect(world).toHaveAttribute('data-ready', 'true', { timeout: 45000 });
  await expect(world).toBeVisible();
  expect(await worldCanvas!.evaluate(canvas => document.querySelector('[data-testid="world-host"] canvas') === canvas)).toBe(true);
  expect(await savingFeedback.evaluate(observed => { observed.observer.disconnect(); return observed.disabled; })).toBe(true);
  await page.waitForFunction(() => Reflect.get(window, '__terrain')?.inspect().galleryDisplay?.easelVisible);
  const result = await page.evaluate(key => ({
    checkpoint: Reflect.get(window, '__terrain').inspect().checkpoint,
    progress: JSON.parse(localStorage.getItem(key)!),
    claim: history.state?.dunhuangFirstGalleryEasel,
  }), galleryKey);
  expect(result.checkpoint).toEqual(source);
  expect(result.progress.coloringCompleted).toBe(true);
  expect(result.progress.muralParts).toEqual([]);
  expect(result.progress.caissonCompleted).toBe(false);
  expect(result.progress.displayedArtworkId).not.toBe(oldArtworkId);
  expect(Object.keys(result.progress.artworks)).toEqual([oldArtworkId, result.progress.displayedArtworkId]);
  expect(Object.keys(result.progress.artworks[result.progress.displayedArtworkId].colors)).toEqual(['36']);
  expect(result.claim).toBeUndefined();

  const subtitle = page.locator('.gallery-subtitle');
  await expect(subtitle).toContainText('真的挂上去了', { timeout: 15000 });
  await activate(subtitle);
  await expect(subtitle).toContainText('敦煌纹样的色彩丰富而鲜明', { timeout: 15000 });
  await activate(subtitle);
  await expect(interact).toHaveText('欣赏或更换画作', { timeout: 15000 });
  await activate(interact);
  await expect(easel.getByRole('button', { name: '欣赏当前作品' })).toBeVisible();
  await activate(easel.getByRole('button', { name: '从作品库更换画作' }));
  const library = page.getByRole('dialog', { name: '我的填色作品库' });
  const thumbnails = library.locator('.gallery-artwork');
  await expect(thumbnails).toHaveCount(2);
  await activate(thumbnails.last());
  const preview = page.getByRole('dialog', { name: '欣赏画作' });
  await expect(preview.getByTestId('coloring-result-canvas')).toBeVisible();
  const beforeHanging = await readGallery();
  await activate(preview.getByRole('button', { name: '挂到画架上' }));
  await expect(preview).toBeHidden();
  expect(await readGallery()).toEqual({ ...beforeHanging, displayedArtworkId: oldArtworkId });
  expect(await readOrdinaryArtworks()).toBe(ordinaryArtworks);
});

test('3D 素材加载失败仍可重试，未通关时小游戏保持锁定', async ({ page }) => {
  test.setTimeout(90000);
  await selectClassicTraveler(page);
  await page.route('**/*.glb', route => route.abort());
  await page.goto(galleryPath);
  await confirmClassicTraveler(page);
  const failure = page.getByTestId('world-error');
  await expect(failure).toBeVisible({ timeout: 45000 });
  await expect(failure.getByRole('button', { name: '重新加载' })).toBeEnabled();
  await expect(failure.getByRole('button', { name: '兼容游玩 · 纹样小游戏' })).toHaveCount(0);
  await expect(failure.getByRole('link', { name: '直接进入游戏世界' })).toHaveCount(0);
  await page.evaluate(() => { location.hash = '/play/coloring-feitian-lotus'; });
  await expect(page.getByRole('heading', { name: '这个入口尚未开放' })).toBeVisible();
  await expect(page.getByTestId('phaser-player')).toHaveCount(0);
});

test('画架限制相邻关，退出重开、刷新和保存失败都保护草稿与现场', async ({ page }) => {
  test.setTimeout(120000);
  await selectClassicTraveler(page);
  await page.goto(`${galleryPath}?view=easel`);
  await confirmClassicTraveler(page);
  await acceptEaselInvitation(page);
  const interact = page.getByTestId('gallery-interact');
  const enter = async () => {
    await expect(interact).toBeVisible({ timeout: 45000 });
    await interact.click();
    await page.getByRole('button', { name: '开始设色', exact: true }).click();
    await expect(page).toHaveURL(/#\/play\/coloring-feitian-lotus$/);
  };
  await enter();
  const original = await page.evaluate(key => JSON.parse(sessionStorage.getItem(key)!).position, worldKey);
  await expect(page.getByTestId('level-previous')).toBeDisabled();
  await expect(page.getByTestId('level-advance')).toBeDisabled();
  await page.goBack();
  await expect(page.getByTestId('first-gallery-overlay')).toBeVisible({ timeout: 45000 });
  expect(await page.evaluate(key => JSON.parse(localStorage.getItem(key) ?? '{}').coloringCompleted, galleryKey)).not.toBe(true);
  await enter();
  await expect(page.getByRole('button', { name: '1×', exact: true })).toBeEnabled({ timeout: 45000 });
  const region = rawLevel.regions.find(item => item.id === 36)!;
  const host = page.getByTestId('phaser-player');
  const layout = JSON.parse((await host.getAttribute('data-layout'))!);
  await host.locator('canvas').click({ position: {
    x: layout.image.x + region.point.x * layout.image.width, y: layout.image.y + region.point.y * layout.image.height,
  } });
  const finish = page.getByRole('button', { name: '完成作品', exact: true });
  await expect(finish).toBeEnabled();
  const readClaim = () => page.evaluate(() => history.state?.dunhuangFirstGalleryEasel);
  const paintedClaim = await readClaim();
  expect(paintedClaim).toMatch(/^[a-f0-9]{32}$/);
  await page.getByRole('button', { name: '返回院内画架' }).click();
  await expect(page).toHaveURL(/#\/$/);
  expect(await readClaim()).toBeUndefined();
  expect(await page.evaluate(key => JSON.parse(localStorage.getItem(key) ?? '{}').coloringCompleted, galleryKey)).not.toBe(true);
  await enter();
  const resumedClaim = await readClaim();
  expect(resumedClaim).toMatch(/^[a-f0-9]{32}$/);
  expect(resumedClaim).not.toBe(paintedClaim);
  await expect(finish).toBeEnabled({ timeout: 45000 });
  await page.reload();
  await expect(finish).toBeEnabled({ timeout: 45000 });
  expect(await readClaim()).toBe(resumedClaim);
  await expect(page.getByRole('button', { name: '返回院内画架' })).toBeVisible();
  await denySaveTo(page, galleryKey);
  await finish.click();
  await expect(page.getByTestId('gallery-save-error')).toBeVisible();
  await expect(page).toHaveURL(/#\/play\/coloring-feitian-lotus$/);
  expect(await page.evaluate(key => JSON.parse(localStorage.getItem(key) ?? '{}').displayedArtworkId, galleryKey)).toBeFalsy();
  await restoreSave(page);
  await page.getByRole('button', { name: '重试收藏作品' }).click();
  await expect(page.getByTestId('first-gallery-overlay')).toBeVisible({ timeout: 45000 });
  const final = await page.evaluate(({ galleryKey, worldKey }) => ({
    gallery: JSON.parse(localStorage.getItem(galleryKey)!),
    checkpoint: JSON.parse(sessionStorage.getItem(worldKey)!),
  }), { galleryKey, worldKey });
  expect(final.checkpoint.position).toEqual(original);
  expect(final.gallery.coloringCompleted).toBe(true);
  expect(Object.keys(final.gallery.artworks)).toEqual([final.gallery.displayedArtworkId]);
});
