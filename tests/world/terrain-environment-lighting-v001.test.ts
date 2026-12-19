import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createEnvironmentLighting } from '../../src/world/terrain-environment-lighting-v001';

afterEach(() => vi.unstubAllGlobals());

async function fixture(actor?: THREE.Object3D) {
  const scheduled: FrameRequestCallback[] = [];
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => scheduled.push(callback));
  const scene = new THREE.Scene(), traveler = new THREE.Group(), sun = new THREE.DirectionalLight();
  if (actor) traveler.add(actor);
  scene.add(traveler, sun, sun.target);
  scene.userData.environmentShadowBounds = new THREE.Box3(new THREE.Vector3(-160,-10,-270), new THREE.Vector3(815,175,400));
  const draws: string[] = [];
  // Use Three's actual shadow matrices and frusta even in the headless unit test.
  const renderer = {
    shadowMap: { type: THREE.PCFShadowMap }, capabilities: { maxTextureSize: 4096 },
    getContext: () => ({ isContextLost: () => false }),
    getRenderTarget() {}, getActiveCubeFace() {}, getActiveMipmapLevel() {},
    getViewport() {}, getScissor() {}, getScissorTest() {},
    setRenderTarget() {}, setViewport() {}, setScissor() {}, setScissorTest() {},
    render() {
      scene.updateMatrixWorld();
      sun.shadow.updateMatrices(sun);
      draws.push(sun.shadow.map!.texture.name);
    },
  } as unknown as THREE.WebGLRenderer;
  const lighting = createEnvironmentLighting(scene, traveler);
  await lighting.prepare(renderer, new THREE.PerspectiveCamera());
  expect(draws).toHaveLength(4);
  function refresh() {
    draws.length = 0;
    lighting.refresh(renderer);
    while (scheduled.length) scheduled.shift()!(0);
    return draws.slice();
  }
  return { scene, lighting, refresh, traveler, renderer };
}

describe('streamed environment PCF shadows', () => {
  it('copies the final animated pose once per draw, including a hidden first-person traveler', async () => {
    const actor = new THREE.Group(), body = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
    body.name = 'body'; body.castShadow = true;
    actor.add(body);
    const { scene, lighting, traveler, renderer } = await fixture(actor);
    const proxy = scene.getObjectByName('shadow-only-body')!;
    const update = vi.spyOn(traveler, 'updateWorldMatrix');
    const camera = new THREE.PerspectiveCamera();
    function draw() {
      if (scene.matrixWorldAutoUpdate) scene.updateMatrixWorld();
      scene.onBeforeRender(renderer, scene, camera, body.geometry, body.material, actor);
    }
    traveler.position.set(1, 2, 3); traveler.visible = false;
    lighting.updateTraveler(traveler.position);
    actor.rotation.y = .8; body.position.set(1, 0, 0);
    draw();
    expect(update).not.toHaveBeenCalled();
    expect(proxy.matrixWorld.equals(body.matrixWorld)).toBe(true);
    expect(proxy.visible).toBe(true);
    actor.visible = false;
    draw();
    expect(proxy.visible).toBe(false);
    scene.matrixWorldAutoUpdate = false;
    actor.visible = true; traveler.position.x += 2;
    draw();
    expect(update).toHaveBeenCalledOnce();
    expect(proxy.matrixWorld.equals(body.matrixWorld)).toBe(true);
    lighting.dispose();
    body.geometry.dispose(); body.material.dispose();
  });

  it('retains identical depth maps and updates old and new regions when a caster moves or disappears', async () => {
    const { scene, lighting, refresh } = await fixture();
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
    mesh.position.set(330, 10, 90);
    const group = new THREE.Group();
    group.add(mesh);
    scene.add(group);
    expect(refresh()).toEqual([]);
    const caster = mesh.clone();
    caster.castShadow = true;
    group.add(caster);
    const cliff = refresh();
    expect(cliff).toEqual(['environment-static-world-unused-r8', 'environment-static-cliff-unused-r8']);
    expect(refresh()).toEqual([]);
    caster.position.set(110, 12, 12);
    const moved = refresh();
    expect(moved).toContain('environment-static-cliff-unused-r8');
    expect(moved).toContain('environment-static-courtyard-unused-r8');
    expect(refresh()).toEqual([]);
    group.visible = false;
    const hidden = refresh();
    expect(hidden).toContain('environment-static-courtyard-unused-r8');
    expect(hidden).not.toContain('environment-static-cliff-unused-r8');
    expect(refresh()).toEqual([]);
    lighting.dispose();
  });

  it('invalidates instance data, geometry, depth sides and custom casters', async () => {
    const { scene, lighting, refresh } = await fixture();
    const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial(), 2);
    mesh.position.set(330, 10, 90);
    mesh.castShadow = true;
    scene.add(mesh);
    const draws = refresh();
    expect(draws.length).toBeGreaterThan(0);
    expect(refresh()).toEqual([]);
    mesh.instanceMatrix.needsUpdate = true;
    expect(refresh()).toEqual(draws);
    mesh.count = 1;
    expect(refresh()).toEqual(draws);
    mesh.geometry.attributes.position.needsUpdate = true;
    expect(refresh()).toEqual(draws);
    mesh.material.shadowSide = THREE.BackSide;
    expect(refresh()).toEqual(draws);
    expect(refresh()).toEqual([]);
    mesh.customDepthMaterial = new THREE.MeshDepthMaterial();
    expect(refresh()).toEqual(draws);
    expect(refresh()).toEqual(draws);
    mesh.removeFromParent();
    expect(refresh()).toEqual(draws);
    expect(refresh()).toEqual([]);
    lighting.dispose();
  });
});
