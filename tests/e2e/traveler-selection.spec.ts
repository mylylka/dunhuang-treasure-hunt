import { expect, test, type Page } from '@playwright/test';
import { travelerModelPath } from '../../src/content/world/assets';
import { MUSIC_INSTRUMENTS } from '../../src/content/world/music-instruments-v001';
import { TERRAIN_SPAWN, TERRAIN_SPAWN_YAW, toTerrainPoint } from '../../src/content/world/terrain-layout-v001';
import type { WorldCheckpoint } from '../../src/world/types';
import { unlockPatternsForTest } from './gallery-unlock-fixtures';

const selectionKey = 'dunhuang:traveler-selection:v1';

function watchAssetRequests(page: Page) {
  const models = new Set<string>();
  const previews = new Set<string>();
  page.on('request', request => {
    const path = new URL(request.url()).pathname;
    if (path.endsWith('.glb')) models.add(path);
    if (path.includes('/traveler-selection/') && path.endsWith('.webp')) previews.add(path);
  });
  return { models, previews };
}

const travelerRequests = (models: ReadonlySet<string>) => [...models].filter(path => path.includes('/traveler-tripo/'));
const assetPath = (path: string) => `/assets/world/${path}`;
const pickedTraveler = (page: Page) => page.evaluate(key => localStorage.getItem(key), selectionKey);
const classicRadio = (page: Page) => page.getByRole('radio', { name: '鸣沙' });
const modernRadio = (page: Page) => page.getByRole('radio', { name: '林澈' });
const enterButton = (page: Page) => page.getByRole('button', { name: '开启敦煌之旅' });
const option = (page: Page, travelerId: 'classic' | 'tripo') => page.locator(`.traveler-option[data-traveler="${travelerId}"]`);
const figure = (page: Page, travelerId: 'classic' | 'tripo') => option(page, travelerId).locator('.traveler-figure');
const avatar = (page: Page, travelerId: 'classic' | 'tripo') => option(page, travelerId).locator('.traveler-avatar');
const illustrationPath = (name: string) => assetPath(`traveler-selection/v004/${name}.webp`);
const savedIndoorCheckpoint: WorldCheckpoint = {
  version: 1, position: toTerrainPoint('courtyard', { x: -12, z: -14 }),
  heading: .9, cameraYaw: -.4, visitedEvents: ['caisson'],
};
const currentCheckpoint = (page: Page) => page.evaluate<WorldCheckpoint>(() => Reflect.get(window, '__terrain').inspect().checkpoint);

function expectCourtyardGate(checkpoint: WorldCheckpoint) {
  expect(checkpoint.position).toEqual(TERRAIN_SPAWN);
  expect(checkpoint.heading).toBeCloseTo(TERRAIN_SPAWN_YAW);
  expect(checkpoint.cameraYaw).toBeCloseTo(TERRAIN_SPAWN_YAW);
}

for (const edition of ['compact', 'connected'] as const) {
  test.describe(edition === 'compact' ? '精简试玩' : '三馆入口', () => {
    const compact = edition === 'compact';
    const entry = compact ? '/' : '/first-gallery-v001.html';
    const galleryKey = compact ? 'dunhuang:first-gallery-caisson:v1' : 'dunhuang:first-gallery:v1';
    const worldKey = compact ? 'dunhuang:first-gallery-caisson-world:v1' : 'dunhuang:first-gallery-world:v1';

    test('开场默认选中鸣沙，切换只改变插画状态，确认后才加载角色', async ({ page, isMobile }) => {
      test.setTimeout(90_000);
      if (!isMobile) await page.setViewportSize({ width: 1440, height: 810 });
      const { models, previews } = watchAssetRequests(page);
      await page.goto(entry);
      await expect(page.locator('.traveler-selection')).toBeVisible({ timeout: 30_000 });
      await expect(classicRadio(page)).toBeChecked();
      await expect(modernRadio(page)).not.toBeChecked();
      await expect(page.getByRole('link', { name: '直接体验小游戏' })).toHaveCount(0);
      const enter = enterButton(page);
      await expect(enter).toBeInViewport({ ratio: 1 });
      await expect(figure(page, 'classic')).toBeInViewport({ ratio: .98 });
      if (isMobile) {
        await expect(figure(page, 'tripo')).toBeHidden();
        await expect(avatar(page, 'classic')).toBeHidden();
        await expect(avatar(page, 'tripo')).toBeInViewport({ ratio: 1 });
        await avatar(page, 'tripo').tap();
        await expect(modernRadio(page)).toBeChecked();
        await expect(figure(page, 'tripo')).toBeInViewport({ ratio: .98 });
        await expect(figure(page, 'classic')).toBeHidden();
        await expect(avatar(page, 'tripo')).toBeHidden();
        await expect(avatar(page, 'classic')).toBeInViewport({ ratio: 1 });
        await avatar(page, 'classic').tap();
      } else {
        await expect(figure(page, 'tripo')).toBeInViewport({ ratio: .98 });
        await expect(avatar(page, 'tripo')).toBeHidden();
        await option(page, 'tripo').locator('.traveler-selection-name').click();
        await expect(modernRadio(page)).toBeChecked();
        await figure(page, 'classic').click();
      }
      await expect(classicRadio(page)).toBeChecked();
      const illustrationNames = isMobile
        ? ['background', 'classic-compact', 'tripo-compact', 'classic-avatar', 'tripo-avatar']
        : ['background', 'classic', 'tripo'];
      await expect.poll(() => [...previews].sort()).toEqual(illustrationNames.map(illustrationPath).sort());
      await page.locator('.traveler-selection img').evaluateAll(async images => {
        await Promise.all(images.map(image => (image as HTMLImageElement).decode()));
      });
      await expect(page.locator('.traveler-selection canvas')).toHaveCount(0);
      expect([...models]).toEqual([]);
      expect(await pickedTraveler(page)).toBeNull();
      if (isMobile) await enter.tap();
      else await enter.click();
      await expect(page.getByTestId('world-host')).toHaveAttribute('data-ready', 'true', { timeout: 60_000 });
      expect(travelerRequests(models)).toEqual([assetPath(travelerModelPath('classic', isMobile))]);
      expect(await pickedTraveler(page)).toBe('classic');
    });

    test('首次确认及刷新从纹彩院门外出发，同次换角保留站位和朝向', async ({ page, isMobile }) => {
      test.setTimeout(150_000);
      await page.addInitScript(({ galleryKey, selectionKey, worldKey, checkpoint }) => {
        if (!localStorage.getItem(selectionKey)) localStorage.setItem(selectionKey, 'classic');
        if (!sessionStorage.getItem(worldKey)) sessionStorage.setItem(worldKey, JSON.stringify(checkpoint));
        if (!localStorage.getItem(galleryKey)) localStorage.setItem(galleryKey, JSON.stringify({
          version: 1, muralParts: [], caissonCompleted: true, coloringCompleted: false,
          ceremonySeen: false, displayedArtworkId: null, artworks: {
            previous: { artworkId: 'previous', levelId: 'coloring-feitian-lotus', artworkVersion: 'fixture-v001',
              colors: { 1: '#886644' }, materials: {}, submittedAt: '2026-11-03T00:00:00.000Z' },
          },
        }));
      }, { galleryKey, selectionKey, worldKey, checkpoint: savedIndoorCheckpoint });
      const { models, previews } = watchAssetRequests(page);
      await page.goto(`${entry}#/settings`);
      await page.getByTestId('world-return').click();
      const world = page.getByTestId('world-host');
      const enter = enterButton(page);
      await expect(classicRadio(page)).toBeChecked({ timeout: 30_000 });
      await expect(world).toHaveCount(0);
      expect([...models]).toEqual([]);
      if (isMobile) await enter.tap();
      else await enter.click();
      await expect(world).toHaveAttribute('data-ready', 'true', { timeout: 60_000 });
      const start = await currentCheckpoint(page);
      expectCourtyardGate(start);
      expect(start.visitedEvents).toEqual(['caisson']);
      await page.keyboard.down('ArrowRight');
      try {
        await expect.poll(async () => {
          const { position } = await currentCheckpoint(page);
          return Math.hypot(position.x - start.position.x, position.z - start.position.z);
        }).toBeGreaterThan(.6);
      } finally {
        await page.keyboard.up('ArrowRight');
      }
      if (!isMobile && await page.evaluate(() => document.pointerLockElement !== null)) {
        await page.mouse.down({ button: 'right' });
        await page.mouse.up({ button: 'right' });
        await page.waitForFunction(() => document.pointerLockElement === null);
      }
      await page.waitForFunction(() => !Reflect.get(window, '__terrain').inspect().moving);
      const beforeChange = await currentCheckpoint(page);
      expect(beforeChange.heading).not.toBeCloseTo(TERRAIN_SPAWN_YAW);
      const originalProgress = await page.evaluate(key => localStorage.getItem(key), galleryKey);
      const settings = page.getByRole('navigation', { name: '世界导航' }).getByRole('link', { name: '设置' });
      if (isMobile) await settings.tap();
      else await settings.click();
      models.clear();
      const change = page.getByRole('button', { name: '更换角色' });
      if (isMobile) await change.tap();
      else await change.click();
      await expect(classicRadio(page)).toBeChecked();
      if (isMobile) await avatar(page, 'tripo').tap();
      else await figure(page, 'tripo').click();
      await expect(modernRadio(page)).toBeChecked();
      await expect(figure(page, 'tripo')).toBeInViewport();
      expect([...models]).toEqual([]);
      expect(await pickedTraveler(page)).toBe('classic');
      if (isMobile) await enter.tap();
      else await enter.click();
      await expect(world).toHaveAttribute('data-ready', 'true', { timeout: 60_000 });
      expect(travelerRequests(models)).toEqual([assetPath(travelerModelPath('tripo', isMobile))]);
      const afterChange = await currentCheckpoint(page);
      expect(afterChange.position).toEqual(beforeChange.position);
      expect(afterChange.heading).toBeCloseTo(beforeChange.heading, 6);
      expect(afterChange.cameraYaw).toBeCloseTo(beforeChange.cameraYaw, 6);
      expect(afterChange.visitedEvents).toEqual(beforeChange.visitedEvents);
      models.clear();
      previews.clear();
      await page.reload();
      await expect(modernRadio(page)).toBeChecked({ timeout: 30_000 });
      await expect(world).toHaveCount(0);
      expect([...models]).toEqual([]);
      expect(await pickedTraveler(page)).toBe('tripo');
      await expect.poll(() => previews.size).toBeGreaterThan(0);
      expect(await page.evaluate(key => localStorage.getItem(key), galleryKey)).toBe(originalProgress);
      if (isMobile) await enter.tap();
      else await enter.click();
      await expect(world).toHaveAttribute('data-ready', 'true', { timeout: 60_000 });
      expect(travelerRequests(models)).toEqual([assetPath(travelerModelPath('tripo', isMobile))]);
      const reloaded = await currentCheckpoint(page);
      expectCourtyardGate(reloaded);
      expect(reloaded.visitedEvents).toEqual(['caisson']);
      expect(await page.evaluate(key => localStorage.getItem(key), galleryKey)).toBe(originalProgress);
    });

    test('减少动效时仍可用键盘切换选中项', async ({ page }) => {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.goto(entry);
      await classicRadio(page).focus();
      await page.keyboard.press('ArrowRight');
      await expect(modernRadio(page)).toBeChecked();
      await expect(figure(page, 'tripo').locator('img')).toBeVisible();
      await expect(figure(page, 'tripo')).toHaveCSS('transition-duration', '0s');
      expect(await pickedTraveler(page)).toBeNull();
    });

    test('2D 直达沿用原解锁，首次回到漫游确认角色后从院门外出发', async ({ page }) => {
      test.setTimeout(90000);
      if (compact) await unlockPatternsForTest(page, galleryKey);
      await page.addInitScript(({ keys, worldKey, checkpoint }) => {
        for (const key of keys) localStorage.setItem(`dunhuang:music-gallery:progress:v1:${key}`, 'yes');
        sessionStorage.setItem(worldKey, JSON.stringify(checkpoint));
      }, { keys: [
        ...Array.from({ length: 9 }, (_, index) => `chapter:${index + 1}`),
        ...MUSIC_INSTRUMENTS.map(({ id }) => `instrument:${id}`),
        'outfit',
      ], worldKey, checkpoint: savedIndoorCheckpoint });
      const { models, previews } = watchAssetRequests(page);
      await page.goto(`${entry}#/theme/music/games`);
      await expect(page.locator('.game-choice-card h2')).toHaveText(['计时找物', '影子配对']);
      await expect(page.locator('.traveler-selection')).toHaveCount(0);
      expect([...models]).toEqual([]);
      expect([...previews]).toEqual([]);
      expect(await pickedTraveler(page)).toBeNull();
      if (compact) {
        await page.goto(entry);
        await page.getByRole('link', { name: '直接体验小游戏' }).click();
        await expect(page).toHaveURL(/#\/themes$/);
        await expect(page.locator('.traveler-selection')).toHaveCount(0);
        expect([...models]).toEqual([]);
        expect(await pickedTraveler(page)).toBeNull();
      }

      await page.evaluate(key => localStorage.setItem(key, 'tripo'), selectionKey);
      await page.reload();
      await expect(page.locator('.traveler-selection')).toHaveCount(0);
      await page.getByTestId('world-return').click();
      await expect(modernRadio(page)).toBeChecked();
      await expect(enterButton(page)).toBeVisible();
      await expect(page.getByTestId('world-host')).toHaveCount(0);
      expect([...models]).toEqual([]);
      await enterButton(page).click();
      await expect(page.getByTestId('world-host')).toHaveAttribute('data-ready', 'true', { timeout: 60000 });
      expectCourtyardGate(await currentCheckpoint(page));
    });

  });
}

test('林澈的手机版文件不可用时仍使用同一位旅人入场', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'Only the phone requests the smaller file.');
  test.setTimeout(90_000);
  const { models } = watchAssetRequests(page);
  const mobile = assetPath(travelerModelPath('tripo', true));
  const original = assetPath(travelerModelPath('tripo', false));
  await page.route(url => url.pathname === mobile, route => route.fulfill({ status: 404, body: '' }));
  await page.goto('/');
  await avatar(page, 'tripo').tap();
  await expect(modernRadio(page)).toBeChecked();
  expect([...models]).toHaveLength(0);
  await enterButton(page).tap();
  await expect(page.getByTestId('world-host')).toHaveAttribute('data-ready', 'true', { timeout: 60_000 });
  await expect(page.getByTestId('world-host').locator('canvas')).toHaveCSS('opacity', '1');
  expect(travelerRequests(models)).toEqual([mobile, original]);
  expect(await pickedTraveler(page)).toBe('tripo');
  expectCourtyardGate(await currentCheckpoint(page));
});
