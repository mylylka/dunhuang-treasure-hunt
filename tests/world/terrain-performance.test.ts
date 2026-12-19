import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { environmentSampleAxes, environmentSurfaceHeight, environmentVisualHeight, ENVIRONMENT_GROUND_OFFSET } from '../../src/content/world/environment-layout-v001';
import { LAKE_WATER_LEVEL, terrainHeight } from '../../src/content/world/terrain-layout-v001';
import { clearCameraPosition } from '../../src/world/camera';
import { clearTerrainCamera, settleTerrainCamera } from '../../src/world/terrain-camera-v001';
import { terrainSurfaceHeight } from '../../src/world/terrain-rules-v001';
import { createTerrainScene } from '../../src/world/terrain-scene-v001';
import { prepareTerrainCourtyardShadows } from '../../src/world/terrain-shadow-v005';

describe('三馆地面、阴影与镜头的等效性', () => {
  it('在两侧三角片、远景和网格边缘重复采样仍与原始双精度插值完全一致', () => {
    const { xs, zs } = environmentSampleAxes();
    for (const i of [0, 90, 183, 190, 237, xs.length - 2]) for (const j of [0, 120, 158, 170, zs.length - 2]) {
      const x0 = xs[i], x1 = xs[i + 1], z0 = zs[j], z1 = zs[j + 1];
      const a = environmentVisualHeight(x0, z0), b = environmentVisualHeight(x0, z1);
      const c = environmentVisualHeight(x1, z0), d = environmentVisualHeight(x1, z1);
      for (const t of [0, .26, .79, .26]) {
        const x = x0 + (x1 - x0) * t, z = z0 + (z1 - z0) * t;
        const u = (x - x0) / (x1 - x0), v = (z - z0) / (z1 - z0);
        const y = u + v <= 1 ? a + (c - a) * u + (b - a) * v : d + (b - d) * (1 - u) + (c - d) * (1 - v);
        expect(environmentSurfaceHeight(x, z)).toBe(y + ENVIRONMENT_GROUND_OFFSET);
      }
    }
  });

  it.each([false, true])('地表没有缺格，等尺寸分块共用索引，拼缝光照一致，横屏模式 %s', compact => {
    const scene = new THREE.Scene(), terrain = createTerrainScene(scene, true, true, compact);
    try {
      const { xs, zs } = environmentSampleAxes();
      const tiles = terrain.root.children.filter(o => o.name === 'continuous-sand-heightfield') as THREE.Mesh[];
      const templates = new Map<string, THREE.BufferAttribute>();
      const seams = new Map<string, string>();
      let triangles = 0, shared = 0;
      for (const tile of tiles) {
        const { position: p, normal: n, color: c } = tile.geometry.attributes;
        const index = tile.geometry.getIndex()!;
        const stride = index.getX(1), count = p.count / stride;
        const key = stride + 'x' + count;
        if (templates.has(key)) expect(index).toBe(templates.get(key));
        else templates.set(key, index);
        triangles += index.count / 3;
        expect(tile.castShadow && tile.receiveShadow).toBe(true);
        for (let i = 0; i < p.count; i++) {
          if (i >= stride && i < p.count - stride && i % stride !== 0 && i % stride !== stride - 1) continue;
          const at = p.getX(i) + ',' + p.getZ(i);
          const attrs = [p.getY(i), n.getX(i), n.getY(i), n.getZ(i), c.getX(i), c.getY(i), c.getZ(i)].join(',');
          if (seams.has(at)) {
            shared++;
            if (attrs !== seams.get(at)) throw new Error('地块接缝不一致 ' + at);
          } else seams.set(at, attrs);
        }
      }
      expect(shared).toBeGreaterThan(0);
      expect(templates.size).toBeLessThan(tiles.length);
      expect(triangles).toBe((xs.length - 1) * (zs.length - 1) * 2);
      expect(terrain.root.getObjectByName('terrain-following-stone-road-0')!.castShadow).toBe(!compact);
      if (compact) return;
      const lake = terrain.root.getObjectByName('terrain-calm-crescent-water-v001') as THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
      const { depthSampler, depthOrigin, depthExtent, maxDepth } = lake.material.uniforms;
      const { data, width, height } = depthSampler.value.image;
      let peak = 0, mismatches = 0;
      for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
        const worldX = depthOrigin.value.x + x / (width - 1) * depthExtent.value.x;
        const worldZ = depthOrigin.value.y + y / (height - 1) * depthExtent.value.y;
        const depth = Math.max(0, LAKE_WATER_LEVEL - terrainHeight(worldX, worldZ));
        peak = Math.max(peak, depth);
        if (data[y * width + x] !== Math.round(Math.fround(depth) / maxDepth.value * 255)) mismatches++;
      }
      expect(maxDepth.value).toBe(peak);
      expect(mismatches).toBe(0);
    } finally { terrain.dispose(); }
  });

  it('复用相同的地形视线时，调用方改变向量不会污染后续避障结果', () => {
    const from = new THREE.Vector3(110, 18, 12), eye = new THREE.Vector3(110, 20, 18);
    const expected = eye.clone();
    const result = clearTerrainCamera(from, eye);
    result.set(-1, -2, -3);
    expect(clearTerrainCamera(from, eye)).toEqual(expected);
    expect(eye).toEqual(expected);
    eye.y = -4;
    const corrected = clearTerrainCamera(from, eye);
    expect(corrected.y).toBeGreaterThan(0);
    expect(clearTerrainCamera(from, eye)).toEqual(corrected);
    from.y = -15;
    expect(clearTerrainCamera(from, eye)).toEqual(from);
  });

  it('地形把镜头抬回原位时仍保留之前算出的低矮遮挡', () => {
    const y = terrainSurfaceHeight({ x: 110, z: 12 });
    const target = new THREE.Vector3(110, y + .26, 12);
    const eye = new THREE.Vector3(110, y + .32, 12);
    const slab = new THREE.Box3(new THREE.Vector3(109, y + .29, 11), new THREE.Vector3(111, y + .30, 13));
    const space = { boxes: [slab], cylinders: [] };
    expect(clearTerrainCamera(target, target)).toEqual(eye);
    expect(settleTerrainCamera(target, eye, eye, space, target)).toEqual(target);
  });

  it('只过滤不可能命中的障碍，保留镜头端点后四厘米的安全距离、旋转墙和起点重叠处理', () => {
    const origin = new THREE.Vector3(), eye = new THREE.Vector3(0, 0, 5);
    const wall = new THREE.Box3(new THREE.Vector3(-1, -1, 5.02), new THREE.Vector3(1, 1, 6));
    const far = wall.clone().translate(new THREE.Vector3(20, 0, 0));
    const inverse = new THREE.Matrix4().makeRotationY(Math.PI / 3).setPosition(11, 1, 3);
    const rotated = wall.clone().applyMatrix4(inverse);
    const ray = new THREE.Ray(origin.clone(), eye.clone().normalize()).applyMatrix4(inverse);
    const hit = ray.intersectBox(rotated, new THREE.Vector3())!;
    const measured = clearCameraPosition(origin, eye, { boxes: [far], cylinders: [], orientedBoxes: [{ bounds: rotated, inverse }] });
    expect(measured.z).toBeCloseTo(ray.origin.distanceTo(hit) - .04, 12);
    expect(clearCameraPosition(origin, eye, { boxes: [wall], cylinders: [] }).z).toBeCloseTo(4.98, 12);
    expect(clearCameraPosition(origin, eye, { boxes: [far], cylinders: [] })).toEqual(eye);
    expect(clearCameraPosition(origin, eye, { boxes: [wall.translate(new THREE.Vector3(0, 0, -5.5))], cylinders: [] })).toEqual(origin);
  });

  it('保留未索引网格接缝和退化三角形规则，非流形边不算封闭', () => {
    const cube = new THREE.BoxGeometry(), flat = cube.toNonIndexed();
    const indexed = cube.getIndex()!;
    const valid = cube.clone().setIndex([...indexed.array, 0, 0, 1]);
    const broken = cube.clone().setIndex([...indexed.array, ...indexed.array.slice(0, 3)]);
    for (const geometry of [flat, valid, broken]) {
      const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial());
      mesh.userData.cameraRole = 'solid';
      expect(prepareTerrainCourtyardShadows(mesh).closedMeshes).toBe(geometry === broken ? 0 : 1);
      mesh.material.dispose(); geometry.dispose();
    }
    cube.dispose();
  });
});
