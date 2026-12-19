import { afterEach, expect, it, vi } from 'vitest';
import type { ColoringLevel, PuzzleLevel } from '../../src/types';
import { createColoringScene } from '../../src/games/coloring/scene';
import { createPuzzleScene } from '../../src/games/puzzle/scene';

const Phaser = { Scene: class {} } as unknown as typeof import('phaser');
const shared = {
  viewport: { width: 640, height: 360 }, imageAspectRatio: 1, reducedMotion: true,
  emit() {}, publishLayout() {},
};
afterEach(() => vi.unstubAllGlobals());

it('平移只更新位置，像素或显示尺寸改变时才重画并更新纹理', () => {
  const { scene } = createColoringScene(Phaser, {
    ...shared, level: { palette: [], regions: [] } as unknown as ColoringLevel,
    lineImageUrl: 'line', regionMapImageUrl: 'map', initialColors: {},
  });
  const ctx = { drawImage: vi.fn(), clearRect: vi.fn() };
  const displayCanvas = { width: 0, height: 0, getContext: () => ctx };
  const artwork = { revision: 1, width: 1206, height: 1206, canvas: {} };
  const texture = { refresh: vi.fn(), setSize(w: number, h: number) { displayCanvas.width = w; displayCanvas.height = h; } };
  const picture = { setSizeToFrame() {}, setPosition: vi.fn().mockReturnThis(), setDisplaySize: vi.fn() };
  const view = { zoom: 2, center: { x: .5, y: .5 } };
  Object.assign(scene, { artwork, texture, picture, displayCanvas, view });
  const update = () => (scene as unknown as { updateImage(): void }).updateImage();
  update();
  view.center.y = .6;
  update();
  expect(picture.setPosition.mock.calls[0]).not.toEqual(picture.setPosition.mock.calls[1]);
  expect(texture.refresh).toHaveBeenCalledOnce();
  artwork.revision++;
  update();
  expect(texture.refresh).toHaveBeenCalledTimes(2);
  view.zoom = 1;
  update();
  expect(texture.refresh).toHaveBeenCalledTimes(3);
  expect(ctx.drawImage).toHaveBeenCalledTimes(3);
});

it.each(['rotation', 'jigsaw'] as const)('%s 仅在有碎片托盘时生成参考底图并读取透明度', mode => {
  const getImageData = vi.fn((_x: number, _y: number, w: number, h: number) => ({ data: new Uint8Array(w * h * 4) }));
  const ctx = { getImageData, save() {}, restore() {}, beginPath() {}, rect() {}, clip() {}, translate() {},
    moveTo() {}, bezierCurveTo() {}, closePath() {}, stroke() {}, drawImage() {} };
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => ctx }) });
  const level = { rows: 3, columns: 3, seed: 42, mode } as PuzzleLevel;
  const { scene } = createPuzzleScene(Phaser, { ...shared, level, imageUrl: 'puzzle' });
  const textures = { get: () => ({ getSourceImage: () => ({}) }), addCanvas: vi.fn() };
  Object.assign(scene, { sourceWidth: 300, sourceHeight: 300, textures });
  (scene as unknown as { prepareTextures(): void }).prepareTextures();
  const keys = textures.addCanvas.mock.calls.map(([key]) => key);
  expect(keys.filter(key => key.startsWith('puzzle-piece-'))).toHaveLength(9);
  expect(keys.includes('puzzle-guide')).toBe(mode === 'jigsaw');
  expect(getImageData).toHaveBeenCalledTimes(mode === 'jigsaw' ? 9 : 0);
});
