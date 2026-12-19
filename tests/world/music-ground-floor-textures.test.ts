import { afterEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { createMusicGroundFloorWalls } from '../../src/world/music-ground-floor-walls-v001';
import { createMusicGroundFloorCeiling } from '../../src/world/music-ground-floor-ceiling-v001';
import type { MusicGroundFloorTextures } from '../../src/world/music-ground-floor-textures-v001';

afterEach(() => vi.unstubAllGlobals());

describe('shared ground-floor artwork', () => {
  it('uses one cloud texture for the ceiling and the stair and keeps it until both are gone', async () => {
    const root = new THREE.Group(), textures: MusicGroundFloorTextures = new Map();
    const load = vi.fn(async () => new Blob());
    const decode = vi.fn(async () => ({ width: 1254, height: 1254, close: vi.fn() }));
    vi.stubGlobal('createImageBitmap', decode);
    const walls = createMusicGroundFloorWalls(root, 2048, load, textures);
    const ceiling = createMusicGroundFloorCeiling(root, 2048, load, textures);
    await Promise.all([walls.ready, ceiling.ready]);
    expect(load).toHaveBeenCalledTimes(3);
    expect(decode).toHaveBeenCalledTimes(3);
    const slab = ceiling.group.children[0] as THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
    const cloud = slab.material.map as THREE.Texture<ImageBitmap>;
    const dispose = vi.spyOn(cloud, 'dispose');
    const edge = root.getObjectByName('music-ground-floor-under-stair-mural') as THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
    const shader = { uniforms: {}, vertexShader: '', fragmentShader: '' } as THREE.WebGLProgramParametersWithUniforms;
    edge.material.onBeforeCompile(shader, {} as THREE.WebGLRenderer);
    expect(shader.uniforms.underStairCloud.value).toBe(cloud);
    ceiling.dispose();
    expect(dispose).not.toHaveBeenCalled();
    expect(cloud.image.close).not.toHaveBeenCalled();
    walls.dispose();
    expect(dispose).toHaveBeenCalledOnce();
    expect(cloud.image.close).toHaveBeenCalledOnce();
    expect(textures.size).toBe(0);
  });

  it('lets the ceiling finish after a wall fails, then reuses its texture when walls retry', async () => {
    const root = new THREE.Group(), textures: MusicGroundFloorTextures = new Map();
    const clouds = new Blob(), close = vi.fn();
    let fail = true;
    const load = vi.fn(async (name: string) => {
      if (name === 'wall-left.webp' && fail) throw new Error('offline');
      return name === 'ceiling.webp' ? clouds : new Blob();
    });
    let finish!: () => void;
    const pending = new Promise<void>(resolve => { finish = resolve; });
    vi.stubGlobal('createImageBitmap', async (blob: Blob) => {
      if (blob === clouds) await pending;
      return { width: 1254, height: 1254, close: blob === clouds ? close : vi.fn() };
    });
    const walls = createMusicGroundFloorWalls(root, 2048, load, textures);
    const ceiling = createMusicGroundFloorCeiling(root, 2048, load, textures);
    await walls.ready;
    expect(walls.inspect().status).toBe('failed');
    walls.dispose();
    finish();
    await ceiling.ready;
    expect(ceiling.inspect().status).toBe('ready');
    fail = false;
    const retry = createMusicGroundFloorWalls(root, 2048, load, textures);
    await retry.ready;
    expect(retry.inspect().status).toBe('ready');
    expect(load.mock.calls.filter(([name]) => name === 'ceiling.webp')).toHaveLength(1);
    retry.dispose();
    expect(close).not.toHaveBeenCalled();
    ceiling.dispose();
    expect(close).toHaveBeenCalledOnce();
    expect(textures.size).toBe(0);
  });

  it('closes a late bitmap after both panels leave without disturbing the next visit', async () => {
    const root = new THREE.Group(), textures: MusicGroundFloorTextures = new Map();
    const clouds = new Blob(), closeOld = vi.fn(), closeNew = vi.fn();
    const load = async (name: string) => name === 'ceiling.webp' ? clouds : new Blob();
    let finish!: () => void;
    const pending = new Promise<void>(resolve => { finish = resolve; });
    let visits = 0;
    vi.stubGlobal('createImageBitmap', async (blob: Blob) => {
      if (blob !== clouds) return { width: 1280, height: 640, close: vi.fn() };
      const first = ++visits === 1;
      if (first) await pending;
      return { width: 1254, height: 1254, close: first ? closeOld : closeNew };
    });
    const walls = createMusicGroundFloorWalls(root, 2048, load, textures);
    const ceiling = createMusicGroundFloorCeiling(root, 2048, load, textures);
    await vi.waitFor(() => expect(visits).toBe(1));
    walls.dispose();
    ceiling.dispose();
    await Promise.all([walls.ready, ceiling.ready]);
    expect(textures.size).toBe(0);
    const next = createMusicGroundFloorCeiling(root, 2048, load, textures);
    await next.ready;
    finish();
    await vi.waitFor(() => expect(closeOld).toHaveBeenCalledOnce());
    expect(next.inspect().status).toBe('ready');
    expect(textures.size).toBe(1);
    expect(closeNew).not.toHaveBeenCalled();
    next.dispose();
    expect(closeNew).toHaveBeenCalledOnce();
    expect(textures.size).toBe(0);
  });
});
