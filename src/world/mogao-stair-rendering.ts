import { InstancedMesh, Mesh, MeshBasicMaterial, ShaderMaterial, SkinnedMesh } from 'three';
import type { Camera, Material, Object3D, Scene, Texture, WebGLRenderer } from 'three';

const outdoorGroups = new Set([
  'terrain-region-music', 'terrain-region-courtyard', 'bactrian-caravans-v001',
  'connected-desert-decoration', 'desert-oasis-v013', 'desert-oasis-distant-tree-shadows-v013',
  'desert-oasis-route-v013', 'oasis-ridge-v014', 'environment-yardang-clusters-v001',
]);
const terrainName = 'continuous-terrain-v001';

export function isMogaoStairArea(surface?: string | null): surface is string {
  return /^(?:stair-entry|flight-[1-4]|landing-[0-4]|hall-[ab])$/.test(surface ?? '');
}

interface StairWorld {
  scene: Scene;
  traveler: Object3D;
  readonly buddhaRoot: Object3D | null;
  readonly mogaoUpperRoot: Object3D | null;
}

type StairRenderer = Pick<WebGLRenderer, 'render' | 'compileAsync' | 'initTexture'> & {
  extensions: Pick<WebGLRenderer['extensions'], 'has'>;
  properties: Pick<WebGLRenderer['properties'], 'has'>;
};

type SurfaceMaterial = Material & { map?: Texture | null; normalMap?: Texture | null; fog?: boolean };
type Work = { mesh: Mesh; material: SurfaceMaterial; texture?: Texture };

function programKey(mesh: Mesh, m: SurfaceMaterial) {
  // The two barrier effects have different GLSL even when their material flags match.
  return [m.type, m instanceof ShaderMaterial ? m.id : 0, m.side, m.transparent, m.alphaTest > 0,
    !!m.map, !!m.normalMap, m.vertexColors, mesh instanceof InstancedMesh, mesh instanceof SkinnedMesh,
    m.fog, m.toneMapped, m.customProgramCacheKey()].join('|');
}

function textureReady(texture: Texture) {
  const image = texture.image as { width?: number; height?: number } | null;
  return !!image?.width && !!image.height;
}

// One queue per world. No frame callbacks or timers outlive the owning runtime.
function createPreparation(renderer: StairRenderer, world: StairWorld) {
  const parallel = renderer.extensions.has('KHR_parallel_shader_compile');
  const programs = new Set<string>();
  const textures = new WeakSet<Texture>();
  const seen = new WeakMap<Mesh, { material: SurfaceMaterial; version: number; map?: Texture | null }>();
  const queue: Work[] = [];
  let nextJob = 0, nextScan = 0, started = false;

  function enqueue(node: Object3D) {
    if (!(node instanceof Mesh) || Array.isArray(node.material)) return;
    const material: SurfaceMaterial = node.material;
    const { map, version } = material;
    const previous = seen.get(node);
    if (previous?.material === material && previous.version === version && previous.map === map) return;
    if (parallel) {
      const key = programKey(node, material);
      if (!programs.has(key)) {
        programs.add(key);
        queue.push({ mesh: node, material });
      }
    }
    if (map && material instanceof MeshBasicMaterial && !textures.has(map)) {
      if (!textureReady(map)) return; // Revisit the material when the image finishes decoding.
      textures.add(map);
      if (!renderer.properties.has(map)) queue.push({ mesh: node, material, texture: map });
    }
    seen.set(node, { material, version, map });
  }

  return (camera: Camera, surface: string) => {
    if (!/^(?:stair-entry|landing-[0-3]|flight-[1-4])$/.test(surface)) return;
    const upper = world.mogaoUpperRoot;
    const now = performance.now();
    if (!upper || now < nextJob) return;
    if (now >= nextScan) {
      nextScan = now + 160;
      if (!started) {
        started = true;
        world.traveler.traverse(enqueue);
        world.scene.children.find(node => node.name === terrainName)?.traverseVisible(node => {
          if (node.name.startsWith('terrain-following-stone-road') || node.name.includes('crescent-water')) enqueue(node);
        });
      }
      upper.traverseVisible(enqueue);
    }
    const job = queue.shift();
    if (!job) return;
    nextJob = now + 29;
    const { mesh, material, texture } = job;
    if (!mesh.parent || mesh.material !== material) return;
    // Preparation is optional. A lost context or failed compile must not abort navigation.
    const warn = (error: unknown) => console.warn('Mogao stair preparation failed', error);
    try {
      if (texture) {
        if (material.map === texture && textureReady(texture) && !renderer.properties.has(texture)) {
          renderer.initTexture(texture);
        }
      } else {
        void renderer.compileAsync(mesh, camera, world.scene).catch(warn);
      }
    } catch (error) {
      warn(error);
    }
  };
}

export function createMogaoStairRenderer(renderer: StairRenderer, world: StairWorld) {
  const hidden: Object3D[] = [];
  let prepare: ReturnType<typeof createPreparation> | undefined;
  function hide(node: Object3D) {
    if (!node.visible) return;
    hidden.push(node);
    node.visible = false;
  }

  return (camera: Camera, surface: string) => {
    // Keep the tower and cliff shell. The terrain is visible through openings
    // on even flights, at the entrance and in the halls.
    const hideTerrain = /^(?:flight|landing)-[13]$/.test(surface);
    try {
      for (const node of world.scene.children) {
        if (!node.visible) continue;
        if (outdoorGroups.has(node.name) || (hideTerrain && node.name === terrainName) ||
            (node.name === 'Scene' && node.children.some(child => outdoorGroups.has(child.name)))) {
          hide(node);
        }
      }
      const buddha = world.buddhaRoot;
      if (buddha?.parent?.visible && /^(?:flight|landing)-[1-4]$/.test(surface)) hide(buddha);
      renderer.render(world.scene, camera);
    } finally {
      for (const node of hidden) node.visible = true;
      hidden.length = 0;
    }
    prepare ??= createPreparation(renderer, world);
    prepare(camera, surface);
  };
}
