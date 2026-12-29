import { expect, test, type Locator, type Page } from '@playwright/test';
import { PerspectiveCamera, Vector3 } from 'three';
import { TERRAIN_REGIONS, toTerrainPoint } from '../../src/content/world/terrain-layout-v001';
import { unlockCompactGamesForTest, unlockPatternsForTest, useGalleryInspectionStation } from './gallery-unlock-fixtures';

const compactSession = 'dunhuang:first-gallery-caisson-world:v1';
const fullSession = 'dunhuang:first-gallery-world:v1';
const fullProgress = 'dunhuang:music-gallery:progress:v1';

async function touchWall(page: Page, isMobile: boolean) {
  const canvas = page.locator('canvas[data-world-canvas]');
  const { width, height } = (await canvas.boundingBox())!;
  const { fov, position, target } = await page.evaluate(() => Reflect.get(window, '__terrain').inspect().camera);
  const camera = new PerspectiveCamera(fov, width / height, .1, 1000);
  camera.position.fromArray(position);
  camera.lookAt(new Vector3().fromArray(target));
  camera.updateMatrixWorld();
  // The lower right of the painting stays clear of the player and the HUD.
  const p = toTerrainPoint('music', { x: 55, y: 3.25, z: -17.745 });
  const hit = new Vector3(p.x, p.y, p.z).project(camera);
  const options = { position: { x: (1 + hit.x) * width / 2, y: (1 - hit.y) * height / 2 } };
  if (isMobile) await canvas.tap(options);
  else await canvas.click(options);
}

async function checkWallMusic(page: Page, activate: (control: Locator) => Promise<void>, naturalTransition: boolean) {
  // A restored station is silent until the player actually takes a step.
  await page.keyboard.down('w');
  try {
    await page.waitForFunction(() => Reflect.get(window, '__terrain').inspect().moving, undefined, { timeout: 5_000 });
  } finally {
    await page.keyboard.up('w');
  }
  await page.waitForFunction(() => {
    const world = Reflect.get(window, '__terrain').inspect();
    return !world.moving && world.musicAudio.playing && !world.encounter &&
      !world.musicGuide?.line && !world.companion?.dialogue;
  }, undefined, { timeout: 15_000 });
  if (await page.evaluate(() => !!document.pointerLockElement)) await page.keyboard.press('Tab');
  await page.waitForFunction(() => !document.pointerLockElement, undefined, { timeout: 3_000 });
  const gain = () => page.evaluate(() => Reflect.get(window, '__terrain').inspect().musicAudio.gain as number);
  const normal = await gain();
  expect(normal).toBeGreaterThan(0);
  const history = page.getByTestId('flying-history');
  const subtitle = page.getByTestId('flying-history-subtitle');
  const pause = page.getByTestId('flying-history-pause');
  await activate(page.getByRole('button', { name: '唤醒飞天壁画' }));
  await expect(history).toHaveAttribute('data-phase', 'awakening');
  // Keep only the extrema so even a brief increase during a loading frame is caught.
  await page.evaluate(() => {
    const range = { min: Infinity, max: 0, hold: false, transition: false };
    Reflect.set(window, '__wallMusicRange', range);
    function sample() {
      const { flyingHistory, musicAudio } = Reflect.get(window, '__terrain').inspect();
      if (!flyingHistory) return;
      range.min = Math.min(range.min, musicAudio.gain);
      range.max = Math.max(range.max, musicAudio.gain);
      range.hold ||= flyingHistory.phase === 'hold';
      range.transition ||= flyingHistory.phase === 'transition' && flyingHistory.chapter === 1;
      requestAnimationFrame(sample);
    }
    sample();
  });
  await expect(history).toHaveAttribute('data-phase', 'opening', { timeout: 15_000 });
  await activate(subtitle);
  await expect(history).toHaveAttribute('data-phase', 'invite');
  expect(await gain()).toBeCloseTo(normal * .22, 5);
  await activate(page.getByTestId('flying-history-start'));
  await expect(history).toHaveAttribute('data-phase', 'chapter');
  await page.waitForFunction(() => Reflect.get(window, '__terrain').inspect().flyingHistory.audioPlaying,
    undefined, { timeout: 10_000 });
  await activate(pause);
  await expect(history).toHaveAttribute('data-paused', 'true');
  expect(await gain()).toBeCloseTo(normal * .22, 5);
  await activate(pause);
  if (!naturalTransition) await activate(subtitle);
  await expect(history).toHaveAttribute('data-chapter', '1', { timeout: 40_000 });
  await expect(history).toHaveAttribute('data-phase', 'chapter');
  await activate(page.getByTestId('flying-history-detail'));
  await activate(page.getByRole('button', { name: '关闭图像查看器' }));
  await activate(page.getByTestId('flying-history-menu-button'));
  await activate(page.getByTestId('flying-history-menu').locator('li button').last());
  await expect(history).toHaveAttribute('data-chapter', '8');
  await expect(history).toHaveAttribute('data-phase', 'chapter');
  await activate(subtitle);
  await expect(history).toHaveAttribute('data-phase', 'complete');
  expect(await gain()).toBeCloseTo(normal * .22, 5);
  const range = await page.evaluate(() => Reflect.get(window, '__wallMusicRange'));
  expect(range.hold).toBe(naturalTransition);
  expect(range.transition).toBe(true);
  expect(range.min).toBeCloseTo(normal * .22, 5);
  expect(range.max).toBeCloseTo(normal * .22, 5);
  await activate(page.getByRole('button', { name: '返回漫游' }));
  await expect.poll(gain).toBeCloseTo(normal, 5);
}

for (const compact of [true, false]) {
  test(`${compact ? 'Co-Work 首页' : '独立三馆入口'}在乐舞坊唤醒飞天、切换年代并原位返回`, async ({ page, isMobile }) => {
    test.setTimeout(120_000);
    page.setDefaultTimeout(10_000);
    const activate = (control: Locator) => isMobile ? control.tap() : control.click();
    const session = compact ? compactSession : fullSession;
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('response', response => {
      const path = new URL(response.url()).pathname;
      if (response.status() >= 400 && path.includes('/assets/world/')) errors.push(path);
    });
    await useGalleryInspectionStation(page);
    if (compact) await unlockCompactGamesForTest(page);
    else await unlockPatternsForTest(page);
    const { x, z } = toTerrainPoint('music', { x: 52.35, z: -11.9 });
    const approach = compact ? 'dunhuang:co-work:music-guide:approach:v1' : `${fullProgress}:guide-approach`;
    await page.addInitScript(({ session, x, z, yaw, approach }) => {
      localStorage.setItem(approach, 'yes');
      sessionStorage.setItem(session, JSON.stringify({
        version: 1, position: { x, z }, heading: yaw, cameraYaw: yaw, walkSurface: 'music-courtyard', visitedEvents: [],
      }));
    }, { session, x, z, yaw: TERRAIN_REGIONS.music.yaw, approach });
    await page.goto(compact ? '/' : '/first-gallery-v001.html');
    await activate(page.getByRole('button', { name: '开启敦煌之旅' }));
    await expect(page.getByTestId('world-host')).toHaveAttribute('data-ready', 'true', { timeout: 60_000 });
    const awaken = page.getByRole('button', { name: '唤醒飞天壁画' });
    if (compact) {
      const line = page.getByTestId('world-encounter');
      await expect(line).toContainText('好美的飞天啊！', { timeout: 15_000 });
      await expect(awaken).toHaveCount(0);
      await activate(line.getByRole('button'));
      await expect(page.getByTestId('world-task-toggle')).toHaveCount(0);
    }
    await expect(awaken).toBeInViewport({ timeout: 15_000 });
    const wall = () => page.evaluate(() => Reflect.get(window, '__terrain').inspect().flying);
    expect(await wall()).toMatchObject({ color: 0, video: { playing: false, loop: false } });
    await activate(awaken);
    const history = page.getByTestId('flying-history');
    const subtitle = page.getByTestId('flying-history-subtitle');
    await expect(history).toHaveAttribute('data-phase', 'opening', { timeout: 15_000 });
    expect(await wall()).toMatchObject({ color: 1, video: { loop: true } });
    await activate(subtitle);
    await activate(page.getByTestId('flying-history-start'));
    await expect(history).toHaveAttribute('data-phase', 'chapter');
    await expect(subtitle).toHaveAttribute('data-speaker', 'flying');
    await activate(page.getByTestId('flying-history-detail'));
    await expect.poll(() => page.getByTestId('lesson-viewer-image').evaluate(img => (img as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
    await activate(page.getByRole('button', { name: '关闭图像查看器' }));
    await activate(page.getByTestId('flying-history-menu-button'));
    const chapters = page.getByTestId('flying-history-menu').locator('li button');
    await expect(chapters).toHaveCount(9);
    await activate(chapters.last());
    await expect(history).toHaveAttribute('data-chapter', '8');
    await expect(history).toHaveAttribute('data-phase', 'chapter');
    await activate(subtitle);
    await expect(history).toHaveAttribute('data-phase', 'complete');
    await activate(page.getByRole('button', { name: '返回漫游' }));
    await expect(history).toHaveCount(0);
    await expect(awaken).toBeVisible();
    expect(await wall()).toMatchObject({ color: 0, video: { playing: false, loop: false } });
    if (compact) {
      await touchWall(page, isMobile);
      await expect(history).toBeVisible();
      await activate(page.getByTestId('flying-history-return'));
      await expect(awaken).toBeVisible();
    }
    await expect(page.getByTestId('music-game-portal')).toHaveCount(0);
    const saved = await page.evaluate(({ session, other, prefix }) => ({
      world: JSON.parse(sessionStorage.getItem(session)!),
      other: sessionStorage.getItem(other),
      chapters: Object.keys(localStorage).filter(key => key.startsWith(prefix)).sort(),
    }), { session, other: compact ? fullSession : compactSession, prefix: `${fullProgress}:chapter:` });
    expect(saved.world).toMatchObject({ position: { x, z }, walkSurface: 'music-courtyard', visitedEvents: ['flying'] });
    expect(saved.other).toBeNull();
    expect(saved.chapters).toEqual(compact ? [] : [1, 9].map(number => `${fullProgress}:chapter:${number}`));
    await checkWallMusic(page, activate, compact);
    expect(errors).toEqual([]);
  });
}
