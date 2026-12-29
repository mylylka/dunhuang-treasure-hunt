import { expect, test } from '@playwright/test';
import { fromTerrainPoint, TERRAIN_REGIONS, TERRAIN_SPAWN, toTerrainPoint } from '../../src/content/world/terrain-layout-v001';
import { worldAssetPath } from '../../src/content/world/assets';
import { unlockCompactGamesForTest, unlockMusicForTest, unlockPatternsForTest, useGalleryInspectionStation } from './gallery-unlock-fixtures';

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('dunhuang:traveler-selection:v1', 'classic'));
});

test('独立三馆入口仍可触发第一馆互动', async ({ page }) => {
  test.setTimeout(90_000);
  await page.goto('/first-gallery-v001.html?view=mural');
  await page.getByRole('button', { name: '开启敦煌之旅' }).click();
  await expect(page.getByTestId('world-host')).toHaveAttribute('data-ready', 'true', { timeout: 60_000 });
  await expect(page.getByTestId('world-task-toggle')).toBeVisible();
  await page.getByTestId('world-task-toggle').click();
  await expect(page.getByTestId('world-task-panel')).toBeVisible();
  await expect(page.getByText('前面有一面壁画，要过去看看吗？')).toBeVisible();
});

test('精简首页走近壁画停步后可直接用鼠标接受邀请', async ({ page, browserName, isMobile }) => {
  test.skip(browserName !== 'chromium' || isMobile, '此用例核查桌面 Chromium 的指针锁。');
  test.setTimeout(90_000);
  await useGalleryInspectionStation(page);
  const { x, z } = toTerrainPoint('courtyard', { x: -14.8, z: -17.1 });
  const yaw = TERRAIN_REGIONS.courtyard.yaw;
  await page.addInitScript(({ x, z, yaw }) => {
    sessionStorage.setItem('dunhuang:first-gallery-caisson-world:v1', JSON.stringify({
      version: 1, position: { x, z }, heading: yaw, cameraYaw: yaw, visitedEvents: [],
    }));
  }, { x, z, yaw });
  await page.goto('/');
  await page.getByRole('button', { name: '开启敦煌之旅' }).click();
  await expect(page.getByTestId('world-host')).toHaveAttribute('data-ready', 'true', { timeout: 60_000 });
  const invitation = page.getByTestId('gallery-mural-invite');
  await expect(invitation).toHaveCount(0);
  await page.keyboard.down('KeyD');
  try {
    await page.waitForFunction(() => document.pointerLockElement instanceof HTMLCanvasElement);
    await expect(invitation).toBeVisible();
  } finally {
    await page.keyboard.up('KeyD');
  }
  await page.waitForFunction(() => document.pointerLockElement === null);
  await invitation.getByRole('button', { name: '玩壁画' }).click();
  await expect(page.getByTestId('gallery-mural-guide')).toBeVisible();
});

test('精简首页锁定鼠标后，按键转向时镜头跟随且行进路线保持直线', async ({ page, browserName, isMobile }) => {
  test.skip(browserName !== 'chromium' || isMobile, '此用例核查桌面 Chromium 的指针锁。');
  test.setTimeout(90_000);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await useGalleryInspectionStation(page);
  await unlockPatternsForTest(page, 'dunhuang:first-gallery-caisson:v1');
  const position = toTerrainPoint('courtyard', { x: -12, z: -15 });
  const yaw = TERRAIN_REGIONS.courtyard.yaw;
  await page.addInitScript(({ position, yaw }) => {
    sessionStorage.setItem('dunhuang:first-gallery-caisson-world:v1', JSON.stringify({
      version: 1, position, heading: yaw, cameraYaw: yaw, visitedEvents: [],
    }));
  }, { position, yaw });
  await page.goto('/');
  await page.getByRole('button', { name: '开启敦煌之旅' }).click();
  await expect(page.getByTestId('world-host')).toHaveAttribute('data-ready', 'true', { timeout: 60_000 });

  await page.keyboard.down('KeyW');
  try {
    await page.waitForFunction(start => {
      const at = Reflect.get(window, '__terrain').inspect().checkpoint.position;
      return document.pointerLockElement instanceof HTMLCanvasElement && Math.hypot(at.x - start.x, at.z - start.z) > .55;
    }, position);
  } finally {
    await page.keyboard.up('KeyW');
  }
  const before = await page.evaluate(() => Reflect.get(window, '__terrain').inspect().checkpoint);
  await page.keyboard.down('KeyD');
  try {
    await page.waitForFunction(previous => {
      const current = Reflect.get(window, '__terrain').inspect().checkpoint;
      const yawError = (delta: number) => Math.abs(Math.atan2(Math.sin(delta), Math.cos(delta)));
      const dx = current.position.x - previous.position.x, dz = current.position.z - previous.position.z;
      const distance = Math.hypot(dx, dz);
      return document.pointerLockElement instanceof HTMLCanvasElement && distance > 1.4
        && yawError(current.heading - previous.cameraYaw + Math.PI / 2) < .12
        && yawError(current.cameraYaw - current.heading) < .18
        && Math.abs(dx * Math.sin(previous.cameraYaw) + dz * Math.cos(previous.cameraYaw)) < .1;
    }, before, { timeout: 6_000 });
  } finally {
    await page.keyboard.up('KeyD');
  }
});

for (const edition of ['精简首页', '独立三馆入口'] as const) {
  test(`${edition}同次确认旅人后，从游戏关卡返回画卷台继续漫游`, async ({ page }) => {
    test.setTimeout(120_000);
    const compact = edition === '精简首页';
    await unlockPatternsForTest(page, compact ? 'dunhuang:first-gallery-caisson:v1' : undefined);
    if (compact) {
      await useGalleryInspectionStation(page);
      const { x, z } = toTerrainPoint('courtyard', { x: -19, z: -1.7 });
      const yaw = 2.45 + TERRAIN_REGIONS.courtyard.yaw;
      await page.addInitScript(({ key, x, z, yaw }) => {
        sessionStorage.setItem(key, JSON.stringify({
          version: 1, position: { x, z }, heading: yaw, cameraYaw: yaw, visitedEvents: [],
        }));
      }, { key: 'dunhuang:first-gallery-caisson-world:v1', x, z, yaw });
    }
    await page.goto(compact ? '/' : '/first-gallery-v001.html?view=scroll');
    const world = page.getByTestId('world-host');
    await expect(world).toHaveCount(0);
    await page.getByRole('button', { name: '开启敦煌之旅' }).click();
    await expect(world).toHaveAttribute('data-ready', 'true', { timeout: 60_000 });
    const position = () => page.getByTestId('world-position').evaluate(element => [
      element.getAttribute('data-x'), element.getAttribute('data-z'),
    ]);
    const checkpoint = await position();
    const enterGames = page.getByTestId('gallery-interact');
    await expect(enterGames).toHaveText('进入游戏世界');
    await enterGames.click();
    const spotDifference = page.getByRole('link', { name: '找不同' });
    await expect(spotDifference).toBeVisible();
    if (compact) {
      await page.evaluate(() => { location.hash = '/play/puzzle-nine-colored-deer'; });
      await expect(page.getByRole('heading', { name: '九色鹿王本生' })).toBeVisible();
      await expect(page.getByRole('button', { name: '返回第三馆一楼' })).toHaveCount(0);
      await page.evaluate(() => { location.hash = '/theme/patterns/games'; });
      await expect(spotDifference).toBeVisible();
    }
    await spotDifference.click();
    await page.getByRole('link', { name: '开始观察' }).and(page.locator('a[href="#/play/patterns-intro"]')).click();
    await expect(page.getByTestId('phaser-player')).toBeVisible();
    await page.getByRole('button', { name: /^返回(找不同)?关卡$/ }).click();
    await page.getByRole('button', { name: '返回游戏选择' }).click();
    await page.getByRole('button', { name: '返回上一级' }).click();
    await expect(page.locator('.traveler-selection')).toHaveCount(0);
    await expect(world).toHaveAttribute('data-ready', 'true', { timeout: 60_000 });
    expect(await position()).toEqual(checkpoint);
  });
}

test('从指南直达后首次回到三馆漫游仍需确认已保存的旅人', async ({ page }) => {
  test.setTimeout(90_000);
  await page.goto('/first-gallery-v001.html#/help');
  await page.getByTestId('world-return').click();
  await expect(page.getByRole('radio', { name: '鸣沙' })).toBeChecked();
  await expect(page.getByTestId('world-host')).toHaveCount(0);
  await page.getByRole('button', { name: '开启敦煌之旅' }).click();
  await expect(page.getByTestId('world-host')).toHaveAttribute('data-ready', 'true', { timeout: 60_000 });
  await expect(page.getByTestId('world-position')).toHaveAttribute('data-x', TERRAIN_SPAWN.x.toFixed(3));
  await expect(page.getByTestId('world-position')).toHaveAttribute('data-z', TERRAIN_SPAWN.z.toFixed(3));
  await expect(page.getByTestId('world-task-toggle')).toBeVisible();
});

test('试玩解锁只开放本次地图和路线，并可恢复原门禁和站位', async ({ page }) => {
  test.setTimeout(120_000);
  const checkpointKey = 'dunhuang:first-gallery-world:v1';
  const checkpoint = { version: 1, position: { x: 113, z: 19 }, heading: Math.PI, cameraYaw: Math.PI, visitedEvents: [] };
  await page.addInitScript(({ key, checkpoint }) => {
    if (!sessionStorage.getItem(key)) sessionStorage.setItem(key, JSON.stringify(checkpoint));
  }, { key: checkpointKey, checkpoint });
  // Exercise the imported developer feature on an explicitly opted-in entry.
  await page.route('**/first-gallery-v001.html', async route => {
    const response = await route.fetch();
    const html = await response.text();
    await route.fulfill({ response, body: html.replace('id="root"', 'id="root" data-preview-all-galleries="v001"') });
  });
  await page.goto('/first-gallery-v001.html#/settings');
  await page.getByRole('link', { name: '开发者功能', exact: true }).click();
  await page.getByRole('button', { name: '一键解锁所有场馆' }).click();
  await expect(page.getByRole('button', { name: '恢复正常门禁' })).toBeVisible();
  await page.getByTestId('world-return').click();
  await expect(page.getByRole('radio', { name: '鸣沙' })).toBeChecked();
  await page.getByRole('button', { name: '开启敦煌之旅' }).click();
  await expect(page.getByTestId('world-host')).toHaveAttribute('data-ready', 'true', { timeout: 50_000 });
  await page.getByTestId('world-mini-map-toggle').click();
  await expect(page.getByTestId('world-mini-map-panel')).toHaveAttribute('data-unlocked-galleries', '3');
  await page.getByTestId('world-mini-map-close').click();
  const start = TERRAIN_SPAWN.z.toFixed(3);
  await expect(page.getByTestId('world-position')).toHaveAttribute('data-x', TERRAIN_SPAWN.x.toFixed(3));
  await expect(page.getByTestId('world-position')).toHaveAttribute('data-z', start);
  await page.keyboard.down('ArrowUp');
  try {
    await expect.poll(async () => Math.abs(Number(await page.getByTestId('world-position').getAttribute('data-z')) - Number(start))).toBeGreaterThan(.2);
  } finally {
    await page.keyboard.up('ArrowUp');
  }
  if (await page.evaluate(() => document.pointerLockElement !== null)) {
    await page.mouse.down({ button: 'right' });
    await page.mouse.up({ button: 'right' });
    await page.waitForFunction(() => document.pointerLockElement === null);
  }
  await page.getByRole('navigation', { name: '世界导航' }).getByRole('link', { name: '设置' }).click();
  const stored = await page.evaluate(key => ({
    checkpoint: JSON.parse(sessionStorage.getItem(key) ?? 'null'),
    completion: localStorage.getItem('dunhuang:first-gallery:v1'),
    otherCompletions: Object.keys(localStorage).filter(key => key.startsWith('dunhuang:music-gallery:progress:v1:')
      || key.startsWith('dunhuang:mogao-game-access')),
  }), checkpointKey);
  expect(stored).toEqual({ checkpoint, completion: null, otherCompletions: [] });
  await page.getByRole('link', { name: '开发者功能', exact: true }).click();
  await page.getByRole('button', { name: '恢复正常门禁' }).click();
  await page.getByTestId('world-return').click();
  await expect(page.getByTestId('world-host')).toHaveAttribute('data-ready', 'true', { timeout: 50_000 });
  await expect(page.getByTestId('world-position')).toHaveAttribute('data-x', TERRAIN_SPAWN.x.toFixed(3));
  await expect(page.getByTestId('world-position')).toHaveAttribute('data-z', start);
  await page.getByTestId('world-mini-map-toggle').click();
  await expect(page.getByTestId('world-mini-map-panel')).toHaveAttribute('data-unlocked-galleries', '1');
});

test('独立三馆入口的原洞窟、展厅与楼层保持独立', async ({ page }) => {
  test.setTimeout(100_000);
  await useGalleryInspectionStation(page);
  await unlockPatternsForTest(page);
  await unlockMusicForTest(page);
  const { x, z } = toTerrainPoint('cliff', { x: 122, z: -78 });
  const heading = TERRAIN_REGIONS.cliff.yaw;
  await page.addInitScript(checkpoint => {
    sessionStorage.setItem('dunhuang:first-gallery-world:v1', JSON.stringify(checkpoint));
  }, { version: 1, position: { x, z }, heading, cameraYaw: heading, walkSurface: 'ground', visitedEvents: [] });
  await page.goto('/first-gallery-v001.html');
  await page.getByRole('button', { name: '开启敦煌之旅' }).click();
  await expect(page.getByTestId('world-host')).toHaveAttribute('data-ready', 'true', { timeout: 75_000 });
  const state = await page.evaluate(() => {
    const runtime = Reflect.get(window, '__terrain').inspect();
    return {
      surface: runtime.checkpoint.walkSurface, hall: !!runtime.terrain.scene.upper,
      room: !!runtime.terrain.scene.streaming.studentRoom,
      interior: runtime.terrain.scene.streaming['cliff-interior'],
      galleries: runtime.terrain.scene.streaming['cliff-galleries'],
    };
  });
  expect(state).toEqual({ surface: 'ground', hall: true, room: false, interior: 'ready', galleries: 'ready' });
});

test('Co-Work 在月牙泉只展示九层楼外观，不加载通道、内墙、大佛和展厅', async ({ page, isMobile }) => {
  test.setTimeout(110_000);
  await useGalleryInspectionStation(page);
  await unlockCompactGamesForTest(page);
  const position = { x: 197.55, z: 4.34 };
  const tower = TERRAIN_REGIONS.cliff.target;
  const heading = Math.atan2(position.x - tower.x, position.z - tower.z);
  await page.addInitScript(({ position, heading }) => {
    sessionStorage.setItem('dunhuang:first-gallery-caisson-world:v1', JSON.stringify({
      version: 1, position, heading, cameraYaw: heading, visitedEvents: [],
    }));
  }, { position, heading });
  const requests = new Set<string>();
  page.on('request', request => {
    const path = new URL(request.url()).pathname.split('/assets/world/')[1];
    if (path) requests.add(path);
  });
  await page.goto('/');
  const start = page.getByRole('button', { name: '开启敦煌之旅' });
  if (isMobile) await start.tap(); else await start.click();
  await expect(page.getByTestId('world-host')).toHaveAttribute('data-ready', 'true', { timeout: 60_000 });
  const state = () => page.evaluate(() => {
    const w = Reflect.get(window, '__terrain').inspect();
    return { streaming: w.terrain.scene.streaming, position: w.checkpoint.position, portal: w.mogaoGamePortalNearby,
      exhibits: !!(w.exhibit || w.hallA || w.terrain.scene.upper || w.buddhaVoice), nearby: w.nearby };
  });
  await expect.poll(state, { timeout: 35_000 }).toMatchObject({
    position, portal: false, exhibits: false, nearby: null,
    streaming: { cliffTowerVisible: true, studentRoom: false, 'cliff-landscape': 'ready', 'cliff-tower': 'ready',
      'cliff-interior': 'idle', 'cliff-galleries': 'idle' },
  });
  expect(requests.has(worldAssetPath('mogao-massing/v003/tower.glb'))).toBe(true);
  expect(requests.has('mogao-exterior/v001/steps.glb')).toBe(true);
  expect([...requests].filter(path => /^(?:mogao\/|mogao-(?:exhibit|hall|mural|narration)|buddha-)/.test(path)
    || /^(?:world-light|mogao-upper)\/[^/]+\/(?:upper|interior(?:-mobile)?|buddha)\.glb$/.test(path))).toEqual([]);
  await expect(page.getByTestId('world-interact')).toHaveCount(0);
});

test('Co-Work 在开发者功能临时开放乐舞坊至九层楼空塔，恢复后回到原站位', async ({ page, isMobile }) => {
  test.setTimeout(120_000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await useGalleryInspectionStation(page);
  await unlockPatternsForTest(page);
  // Even accidentally copied attributes from the full entry must not mount its rooms or interaction.
  await page.addInitScript(() => document.addEventListener('DOMContentLoaded', () => {
    Object.assign(document.getElementById('root')!.dataset, {
      connectedGalleries: 'v001', mogao: 'v012', mogaoUpper: 'v002', mogaoExhibit: 'v001',
    });
  }, { once: true }));
  const progressKey = 'dunhuang:first-gallery-caisson:v1';
  const checkpointKey = 'dunhuang:first-gallery-caisson-world:v1';
  const fullProgress = 'dunhuang:first-gallery:v1';
  const fullCheckpoint = 'dunhuang:first-gallery-world:v1';
  const position = toTerrainPoint('courtyard', { x: -12, z: 7.45 });
  const yaw = TERRAIN_REGIONS.courtyard.yaw;
  const checkpoint = { version: 1, position: { x: position.x, z: position.z }, heading: yaw, cameraYaw: yaw, visitedEvents: [] };
  await page.addInitScript(({ progressKey, checkpointKey, fullCheckpoint, checkpoint }) => {
    localStorage.setItem(progressKey, JSON.stringify({
      version: 1, muralParts: ['lotus'], caissonCompleted: false, coloringCompleted: false, ceremonySeen: false,
    }));
    sessionStorage.setItem(checkpointKey, JSON.stringify(checkpoint));
    sessionStorage.setItem(fullCheckpoint, JSON.stringify({ ...checkpoint, heading: .3, cameraYaw: .3 }));
  }, { progressKey, checkpointKey, fullCheckpoint, checkpoint });
  await page.goto('/');
  const ready = () => expect(page.getByTestId('world-host')).toHaveAttribute('data-ready', 'true', { timeout: 60_000 });
  const worldReturn = () => page.getByTestId('world-return').click();
  const unlock = () => page.getByRole('button', { name: '一键解锁所有场馆', exact: true });
  const restore = () => page.getByRole('button', { name: '恢复正常门禁', exact: true });
  const stored = () => page.evaluate(({ progressKey, checkpointKey, fullProgress, fullCheckpoint }) => ({
    progress: localStorage.getItem(progressKey), checkpoint: sessionStorage.getItem(checkpointKey),
    fullProgress: localStorage.getItem(fullProgress), fullCheckpoint: sessionStorage.getItem(fullCheckpoint),
    otherProgress: Object.keys(localStorage).filter(key => key.startsWith('dunhuang:music-gallery:progress:v1:')
      || key.startsWith('dunhuang:mogao-exhibit:progress:') || key.startsWith('dunhuang:mogao-hall-a:progress:')),
  }), { progressKey, checkpointKey, fullProgress, fullCheckpoint });
  const currentPosition = () => page.evaluate(() => Reflect.get(window, '__terrain').inspect().checkpoint.position);
  const courtyardZ = async () => fromTerrainPoint('courtyard', await currentPosition()).z;
  const readScope = () => page.evaluate(() => {
    const runtime = Reflect.get(window, '__terrain').inspect();
    const stream = runtime.terrain.scene.streaming;
    return { cliff: stream.cliffTowerVisible, routes: runtime.terrain.scene.roadRoutes, studentRoom: stream.studentRoom,
      oldIndoor: !!(runtime.exhibit || runtime.hallA || runtime.terrain.scene.upper || runtime.buddhaGaze ||
        stream['cliff-interior'] !== 'idle' || stream['cliff-galleries'] !== 'idle'),
      musicGamePortal: runtime.musicGamePortalNearby, mogaoGamePortal: runtime.mogaoGamePortalNearby };
  });
  const walkOut = async (check: () => Promise<void>) => {
    if (isMobile) {
      const box = await page.getByRole('group', { name: '拖动摇杆行走' }).boundingBox();
      if (!box) throw new Error('找不到横屏摇杆');
      const center = { x: box.x + box.width / 2, y: box.y + box.height / 2, id: 1 };
      const cdp = await page.context().newCDPSession(page);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [center] });
      try {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ ...center, y: center.y + box.height * .35 }] });
        await check();
      } finally {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        await cdp.detach();
      }
    } else {
      await page.keyboard.down('ArrowDown');
      try {
        await check();
      } finally {
        await page.keyboard.up('ArrowDown');
      }
    }
  };
  const openDeveloper = async () => {
    if (await page.evaluate(() => document.pointerLockElement !== null)) {
      await page.mouse.down({ button: 'right' });
      await page.mouse.up({ button: 'right' });
      await page.waitForFunction(() => document.pointerLockElement === null);
    }
    await page.getByRole('navigation', { name: '世界导航' }).getByRole('link', { name: '设置' }).click();
    await page.getByRole('link', { name: '开发者功能', exact: true }).click();
  };

  await page.getByRole('button', { name: '开启敦煌之旅' }).click();
  await ready();
  expect(await courtyardZ()).toBeCloseTo(7.45, 2);
  await walkOut(async () => {
    await expect.poll(courtyardZ).toBeGreaterThan(7.65);
    await page.waitForTimeout(500);
    expect(await courtyardZ()).toBeLessThanOrEqual(8.01);
  });
  await openDeveloper();
  const original = await stored();
  expect(original.checkpoint).not.toBeNull();
  const originalPosition = JSON.parse(original.checkpoint!).position;
  await unlock().click();
  await expect(restore()).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: '九层楼空塔' })).toContainText('向上拖动视角可看藻井');
  await worldReturn();
  await ready();
  expect(await currentPosition()).toEqual(originalPosition);
  await walkOut(async () => {
    await expect.poll(courtyardZ, { timeout: 10000 }).toBeGreaterThan(8.85);
  });
  await expect(page.getByTestId('world-mini-map-toggle')).toHaveCount(0);
  await expect(page.getByRole('link', { name: '游戏世界', exact: true })).toHaveCount(0);
  await expect.poll(readScope, { timeout: 35_000 }).toMatchObject({
    cliff: true, studentRoom: true, oldIndoor: false,
    routes: ['courtyard-to-valley', 'lake-to-cliff'], musicGamePortal: false, mogaoGamePortal: false,
  });
  await openDeveloper();
  expect(await stored()).toEqual(original);
  await restore().click();
  await expect(unlock()).toBeVisible();
  await worldReturn();
  await ready();
  expect(await currentPosition()).toEqual(originalPosition);
  expect(await readScope()).toMatchObject({
    cliff: false, studentRoom: false, oldIndoor: false,
    routes: ['courtyard-to-valley'], musicGamePortal: false, mogaoGamePortal: false,
  });
  await walkOut(async () => {
    await page.waitForTimeout(700);
    expect(await courtyardZ()).toBeLessThanOrEqual(8.01);
  });
});

test('普通设置及未显式启用的独立三馆开发入口没有路线解锁按钮', async ({ page }) => {
  const fullEntry = '/first-gallery-v001.html';
  for (const entry of ['/', fullEntry]) {
    await page.goto(`${entry}#/settings`);
    await expect(page.getByRole('heading', { name: '设置', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: '一键解锁所有场馆' })).toHaveCount(0);
  }
  await page.getByRole('link', { name: '开发者功能', exact: true }).click();
  await expect(page.getByRole('heading', { name: '开发者功能' })).toBeVisible();
  await expect(page.getByRole('button', { name: '一键解锁所有场馆' })).toHaveCount(0);
});
