import { expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { warmMusicLighting } from '../../src/world/music-interior-lighting';

it('prepares bounded lighting batches without changing live materials, buffers, lights or hierarchy', async () => {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera();
  const geometry = new THREE.BoxGeometry();
  const meshes = Array.from({length: 50}, () => new THREE.Mesh(geometry, new THREE.MeshStandardMaterial()));
  scene.add(...meshes);
  const keys = meshes.map(mesh => mesh.material.customProgramCacheKey());
  const disposed = vi.fn();
  const signal = new AbortController();
  const getUniforms = vi.fn();
  const programs = [{ getUniforms }];
  const compileAsync = vi.fn(async (group: THREE.Group, view: THREE.Camera, target: THREE.Scene) => {
    programs.push({ getUniforms });
    expect(view).toBe(camera);
    expect(target).toBe(scene);
    const samples = group.children.filter(o => o instanceof THREE.Mesh);
    expect(samples.length).toBeLessThanOrEqual(24);
    for (const sample of samples) {
      expect(sample.geometry).toBe(geometry);
      expect(sample.material.customProgramCacheKey()).toContain('music-interior-diffuse');
      const shader = { ...THREE.ShaderLib.standard };
      sample.material.onBeforeCompile(shader, renderer);
      expect(shader.fragmentShader).toContain('musicLanternWeight');
      expect(shader.vertexShader).toContain('vMusicInteriorWorldPosition');
      sample.material.addEventListener('dispose', disposed);
    }
    if (compileAsync.mock.calls.length === 3) signal.abort();
  });
  const renderer = { info: { programs }, getContext: () => ({ isContextLost: () => false }), extensions: { has: () => true }, compileAsync } as unknown as THREE.WebGLRenderer;
  await warmMusicLighting(renderer, camera, scene, true, signal.signal);
  expect(compileAsync).toHaveBeenCalledTimes(3);
  expect(getUniforms).toHaveBeenCalledTimes(2);
  expect(disposed).toHaveBeenCalledTimes(50);
  expect(meshes.map(mesh => mesh.material.customProgramCacheKey())).toEqual(keys);
  expect(scene.children).toEqual(meshes);
  expect(meshes.every(mesh => mesh.parent === scene && mesh.material.version === 0)).toBe(true);
  geometry.dispose();
  for (const mesh of meshes) mesh.material.dispose();
});
