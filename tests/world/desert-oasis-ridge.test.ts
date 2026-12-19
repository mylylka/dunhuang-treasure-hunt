import * as THREE from 'three';
import { expect, it } from 'vitest';
import { DESERT_OASIS_PLACEMENTS as placements } from '../../src/content/world/desert-oasis-layout-v013';
import { oasisToneIndex } from '../../src/world/desert-oasis-material-v013';
import { createOasisRidgeV014 } from '../../src/world/desert-oasis-ridge-v014';

it('keeps ridge transforms and tones in placement order while the camera crosses and revisits the valley', async () => {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(60, 1.5, .1, 80);
  camera.rotation.x = -Math.PI / 2;
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
  mesh.geometry.setAttribute('color', mesh.geometry.getAttribute('normal').clone());
  mesh.userData.oasisModel = 'shrub-2';
  const normalize = new THREE.Matrix4().makeScale(.5, .5, .5);
  const bases = placements.map(p => -p.burial);
  const bounds = placements.map((p, i) => new THREE.Sphere(new THREE.Vector3(p.x, bases[i], p.z), 1));
  const ridge = createOasisRidgeV014({
    scene, load: async () => mesh, receiveShadows() {}, forgetMeshes() {}, release() {},
  }, bases, bounds, id => id === 'shrub-2' ? { mesh, normalize } : undefined, async () => {});
  const traveler = { x: 173, z: 15 };
  await ridge.prepareAt(traveler, camera);
  const batch = (tier: string) => scene.getObjectByName(`oasis-ridge-${tier}:shrub-2`) as THREE.InstancedMesh;
  const original = batch('original'), volume = batch('volume'), shadow = batch('shadow');
  const shrubs = placements.flatMap((p, i) => ridge.owns(i) ? [i] : []);
  expect(shrubs).toHaveLength(225);
  expect(shadow.castShadow).toBe(true);
  expect(ridge.takeShadowChange()).toBe(true);

  function check(draw: THREE.InstancedMesh, indices: number[]) {
    expect(draw.visible).toBe(indices.length > 0);
    expect(draw.count).toBe(indices.length);
    const matrices = indices.flatMap(i => {
      const p = placements[i];
      const pose = new THREE.Matrix4().makeRotationY(p.yaw).scale(new THREE.Vector3().setScalar(p.height))
        .setPosition(p.x, bases[i], p.z);
      return (draw === original ? pose.multiply(normalize) : pose).elements;
    });
    expect(draw.instanceMatrix.array.slice(0, draw.count * 16)).toEqual(Float32Array.from(matrices));
    const tones = draw.geometry.getAttribute('oasisTone');
    expect(tones.array.slice(0, draw.count)).toEqual(Float32Array.from(indices, i => oasisToneIndex[placements[i].tone]));
  }
  const versions = (draw: THREE.InstancedMesh) =>
    [draw.instanceMatrix.version, (draw.geometry.getAttribute('oasisTone') as THREE.BufferAttribute).version];
  const staticVersions = versions(shadow);
  // Only low roadside shrubs fall within 22 m of this fixed traveler.
  const near = (i: number) => Math.hypot(placements[i].x - traveler.x, placements[i].z - traveler.z) < 22;
  for (const [x, z] of [[164, 12], [180, 8], [132, 10], [0, 0], [180, 8], [164, 12]]) {
    camera.position.set(x, 30, z);
    ridge.cull(camera);
    const frustum = new THREE.Frustum().setFromProjectionMatrix(
      new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    const visible = shrubs.filter(i => frustum.intersectsSphere(bounds[i]));
    check(original, visible.filter(near));
    check(volume, visible.filter(i => !near(i)));
    check(shadow, shrubs);
    expect(ridge.takeShadowChange()).toBe(false);
    expect(versions(shadow)).toEqual(staticVersions);
    const before = [original, volume].map(versions);
    ridge.cull(camera);
    expect([original, volume].map(versions)).toEqual(before);
  }
  ridge.dispose();
});
