import * as THREE from 'three';
import { DESERT_OASIS_PLACEMENTS as placements, type OasisPlacement } from '../content/world/desert-oasis-layout-v013';
import { ENVIRONMENT_STATIC_SHADOW_LAYER } from './terrain-environment-lighting-v001';
import { TERRAIN_ROUTES } from '../content/world/terrain-layout-v001';
import { installOasisMaterial, oasisToneIndex } from './desert-oasis-material-v013';

interface Point { x: number; z: number }
type SourceMesh = THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
interface Prototype { mesh: SourceMesh; normalize: THREE.Matrix4 }
interface RidgeWorld {
  scene: THREE.Scene;
  firstGalleryVista?: boolean;
  musicSceneryOnly?: boolean;
  load(path: string, signal: AbortSignal, priority?: RequestPriority): Promise<THREE.Object3D>;
  receiveShadows(root: THREE.Object3D): void;
  forgetMeshes(root: THREE.Object3D): void;
  release(root: THREE.Object3D): void;

}
const road = TERRAIN_ROUTES[0].points;
function alongApproach(p: OasisPlacement) {
  // Follow the actual switchback all the way to the threshold. Include the
  // planted pockets on the valley-facing side even where they leave the verge.
  if (p.x <= 211 && p.z >= -37) return true;
  return road.some((b,i) => {
    if (i === 0) return false;
    const a = road[i-1], dx = b.x-a.x, dz = b.z-a.z;
    const t = THREE.MathUtils.clamp(((p.x-a.x)*dx+(p.z-a.z)*dz)/(dx*dx+dz*dz || 1),0,1);
    return (p.x-a.x-t*dx)**2 + (p.z-a.z-t*dz)**2 <= 18**2;
  });
}
const zone = placements.map(p => {
  if (p.id === '大树9' || (p.area === 'entrance' && p.x < 117)) return null;
  if (alongApproach(p)) return 'road';
  return p.area === 'cliff' ? null : 'shore';
});
const volumePath = 'desert-decoration/v014/route-volume.glb';

interface Cohort {
  id: string;
  indices: number[];
  high: Uint8Array;
  original?: Batch;
  volume?: Batch;
  caster?: THREE.InstancedMesh;
}
interface Batch {
  mesh: THREE.InstancedMesh;
  transforms: Float32Array;
  tones: THREE.InstancedBufferAttribute;
  selected: Int32Array;
  firstChanged: number;
  lastChanged: number;
}
export function createOasisRidgeV014(world: RidgeWorld, bases: readonly number[], bounds: readonly THREE.Sphere[],
  original: (id: string) => Prototype | undefined, loadOriginal: (id: string) => Promise<void>) {
  const group = new THREE.Group();
  group.name = 'oasis-ridge-v014';
  group.matrixAutoUpdate = false;
  group.visible = false;
  world.scene.add(group);
  const indices = new Map<string,number[]>();
  const idsByZone = new Set<string>();
  const target = {road: 0, shore: 0};
  placements.forEach((p,i) => {
    const layer = zone[i];
    if (!layer || (world.musicSceneryOnly && p.area === 'cliff')) return;
    let same = indices.get(p.id);
    if (!same) indices.set(p.id,same=[]);
    same.push(i);
    if (layer === 'road') idsByZone.add(p.id);
    target[layer]++;
  });
  const cohorts: Cohort[] = [...indices].map(([id,list])=>({id,indices:list,high:new Uint8Array(list.length)}));
  const owned = new Uint8Array(placements.length);
  // The vista uses the common volume models at a distance. Its nearby plants keep
  // the ordinary streaming budget for the courtyard, with no road-wide preloading.
  const modelIds = [...idsByZone,...Array.from(indices.keys()).filter(id => !idsByZone.has(id))];
  const volumes = new Map<string,Prototype>();
  let volumeSource: THREE.Object3D | undefined, request: AbortController | undefined;
  let preparation: Promise<void> | undefined, retryAfter = 0, disposed = false;
  const ridgeMaterials: THREE.MeshStandardMaterial[] = [];
  const matrix = new THREE.Matrix4(), transform = new THREE.Object3D();
  const projection = new THREE.Matrix4(), previousProjection = new THREE.Matrix4(), frustum = new THREE.Frustum();
  let viewDirty=true;
  let active = false, changed = false, suspended = false, roadOriginal = 0, roadVolume = 0, shoreReal = 0;
  let draws = 0, triangles = 0;
  async function loadVolume() {
    const controller = new AbortController();
    request = controller;
    const timeout = setTimeout(() => controller.abort(),18_000);
    try {
      const source = await world.load(volumePath,controller.signal,world.firstGalleryVista ? 'low' : 'high');
      if (disposed || controller.signal.aborted) { world.release(source); return; }
      const identity = new THREE.Matrix4();
      const shared = new Map<boolean,THREE.MeshStandardMaterial>();
      source.traverse(mesh => {
        if (!(mesh instanceof THREE.Mesh) || !(mesh.material instanceof THREE.MeshStandardMaterial)) return;
        const id = mesh.userData.oasisModel;
        if (typeof id !== 'string' || !mesh.geometry.hasAttribute('color') || !mesh.geometry.hasAttribute('normal')) return;
        const grass = id === 'g02' || id === 'w01b' || id.startsWith('W01');
        let material = shared.get(grass);
        if (!material) {
          material = mesh.material.clone();
          installOasisMaterial(material,id,true);
          material.userData.oasisRidgeFoliage=true;
          shared.set(grass,material); ridgeMaterials.push(material);
        }
        volumes.set(id,{mesh:new THREE.Mesh(mesh.geometry,material),normalize:identity});
      });
      volumeSource = source;
    } catch { /* Keep the existing atlas while an interrupted file is retried. */ }
    finally { clearTimeout(timeout); request=undefined; }
  }
  function prepare() {
    if (disposed || suspended || preparation || performance.now()<retryAfter) return preparation;
    const missing = world.firstGalleryVista ? [] : modelIds.filter(id => !original(id));
    if (volumeSource && !missing.length) return;
    const pool = async () => {
      while (!disposed && !suspended && missing.length) await loadOriginal(missing.shift()!);
    };
    preparation = Promise.all([volumeSource ? undefined : loadVolume(),pool(),pool(),pool()]).then(() => {
      retryAfter = performance.now()+2400;
    }).finally(() => { preparation=undefined; });
    return preparation;
  }
  function instantiate(set: Cohort, proto: Prototype, tier: 'original'|'volume'|'shadow') {
    const source = proto.mesh.geometry;
    const geo = new THREE.BufferGeometry();
    for (const [key,attr] of Object.entries(source.attributes)) if (key !== 'oasisTone') geo.setAttribute(key,attr);
    geo.setIndex(source.index);
    if (!source.boundingSphere) source.computeBoundingSphere();
    geo.boundingSphere=source.boundingSphere!.clone();
    const tones = new THREE.InstancedBufferAttribute(Float32Array.from(set.indices,i=>oasisToneIndex[placements[i].tone]),1);
    geo.setAttribute('oasisTone',tones);
    let material=proto.mesh.material;
    if (tier==='original') {
      // Streamed near models can be reused at the cliff; only the fixed valley
      // receives the outdoor shadow sampling variant.
      material=material.clone();
      installOasisMaterial(material,set.id);
      material.userData.oasisRidgeFoliage=true;
      ridgeMaterials.push(material);
    }
    const mesh = new THREE.InstancedMesh(geo,material,set.indices.length);
    mesh.name='oasis-ridge-'+tier+':'+set.id;
    mesh.matrixAutoUpdate=false; mesh.raycast=()=>{};
    const caster=tier==='shadow';
    mesh.castShadow=caster; mesh.receiveShadow=!caster;
    group.add(mesh);
    if (caster) {
      // Only the visible mesh is compacted. Its full, fixed matrix table can
      // also back the shadow caster without a second copy or a second bake.
      mesh.instanceMatrix.array=set.volume!.transforms;
      mesh.layers.set(ENVIRONMENT_STATIC_SHADOW_LAYER);
      mesh.computeBoundingSphere(); set.caster=mesh;
      changed=true;
      return;
    }
    const transforms = new Float32Array(set.indices.length*16);
    for (let n=0;n<set.indices.length;n++) {
      const i=set.indices[n], p=placements[i], w=p.height*(p.id==='w01b'?1.18:1);
      transform.position.set(p.x,bases[i],p.z); transform.rotation.set(0,p.yaw,0);
      transform.scale.set(w,p.height,w); transform.updateMatrix();
      matrix.multiplyMatrices(transform.matrix,proto.normalize).toArray(transforms,n*16);
    }
    const batch: Batch={mesh,transforms,tones,selected:new Int32Array(set.indices.length).fill(-1),
      firstChanged:Infinity,lastChanged:-1};
    mesh.frustumCulled=false; mesh.count=0; mesh.visible=false;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); tones.setUsage(THREE.DynamicDrawUsage);
    world.receiveShadows(mesh);
    set[tier]=batch;
  }
  function update(on: boolean, position: Point, camera: THREE.PerspectiveCamera) {
    if (!on && !active) return false;
    active=true; group.visible=true;
    let swap=false;
    roadOriginal=0; roadVolume=0; shoreReal=0;
    const firstGalleryVista = world.firstGalleryVista;
    for (const set of cohorts) {
      const native=firstGalleryVista ? undefined : original(set.id), volume=volumes.get(set.id);
      if (volume && !set.volume) {
        instantiate(set,volume,'volume');
        instantiate(set,volume,'shadow');
      }
      if (native && !set.original) instantiate(set,native,'original');
      for (let n=0;n<set.indices.length;n++) {
        const i=set.indices[n], p=placements[i];
        const road=zone[i]==='road';
        // Keep the original along the verge and around tall silhouettes. The
        // same placements farther along the road can use the solid shore mesh.
        const near=road && !firstGalleryVista ? THREE.MathUtils.clamp(p.height*6,22,42) : 15;
        const range=near+(set.high[n]===2 ? 8 : 0);
        const close=(p.x-position.x)**2+(p.z-position.z)**2<range*range;
        const tier = firstGalleryVista ? Number(!!set.volume && !close)
          : set.original && (close || !set.volume) ? 2 : set.volume ? 1 : 0;
        if (tier!==set.high[n]) {
          set.high[n]=tier; owned[i]=Number(tier>0); swap=true;
        }
        if (road && tier===2) roadOriginal++;
        if (road && tier===1) roadVolume++;
        if (!road && tier) shoreReal++;
      }
    }
    viewDirty ||= swap;
    cull(camera);
    return swap;
  }
  // The compacted GPU slots retain their contents even when the draw count
  // shrinks. A camera turn only needs to replace slots whose owner changed.
  function writeSlot(batch:Batch, slot:number, n:number, index:number) {
    if (batch.selected[slot] === n) return;
    batch.selected[slot] = n;
    const target = batch.mesh.instanceMatrix.array;
    for (let j=0; j<16; j++) target[slot*16+j] = batch.transforms[n*16+j];
    batch.tones.setX(slot,oasisToneIndex[placements[index].tone]);
    if (batch.lastChanged < 0) batch.firstChanged = slot;
    batch.lastChanged = slot;
  }
  function present(batch:Batch | undefined, count:number) {
    if (!batch) return;
    const {mesh,tones,firstChanged,lastChanged}=batch;
    mesh.visible=count>0; mesh.count=count;
    if (lastChanged >= 0) {
      const length=lastChanged-firstChanged+1;
      mesh.instanceMatrix.addUpdateRange(firstChanged*16,length*16);
      tones.addUpdateRange(firstChanged,length);
      mesh.instanceMatrix.needsUpdate=true; tones.needsUpdate=true;
      batch.lastChanged=-1;
    }
    if (mesh.visible) {
      draws++; triangles+=mesh.count*(mesh.geometry.index?.count ?? mesh.geometry.attributes.position.count)/3;
    }
  }
  function cull(camera:THREE.PerspectiveCamera) {
    if (!active) return;
    camera.updateMatrixWorld();
    projection.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
    if (!viewDirty && previousProjection.equals(projection)) return;
    previousProjection.copy(projection); viewDirty=false; draws=0; triangles=0;
    frustum.setFromProjectionMatrix(projection,camera.coordinateSystem,camera.reversedDepth);
    for (const set of cohorts) {
      let native=0, volume=0;
      for (let n=0;n<set.indices.length;n++) {
        const index=set.indices[n], tier=set.high[n];
        if (!tier || !frustum.intersectsSphere(bounds[index])) continue;
        if (tier===2) writeSlot(set.original!,native++,n,index);
        else writeSlot(set.volume!,volume++,n,index);
      }
      present(set.original,native); present(set.volume,volume);
    }
  }
  // Build fixed batches while the initial gallery is loading. All later
  // updates can reuse the same transforms and baked world shadows.
  async function prepareAt(position: Point, camera: THREE.PerspectiveCamera) {
    await prepare();
    if (!disposed && !suspended) update(true,position,camera);
  }
  return { prepare, prepareAt, update, cull,
    suspend() { suspended=true; request?.abort(); },
    resume() { suspended=false; },
    owns(i:number) {return !!owned[i];},
    pinned(key:string) {return !world.firstGalleryVista && key.endsWith(':near') && modelIds.includes(key.slice(0,-5));},
    takeShadowChange() {const value=changed;changed=false;return value;},
    inspect() {
      const corridorInstances = roadOriginal + roadVolume;
      return {corridorPlacements:target.road,corridorInstances,corridorOriginalInstances:roadOriginal,corridorVolumeInstances:roadVolume,corridorReady:corridorInstances===target.road,
        shorePlacements:target.shore,shoreVolumeInstances:shoreReal,shoreReady:shoreReal===target.shore,
        ridgeOriginalModels:world.firstGalleryVista ? 0 : modelIds.length,
        ridgeResidentModels:world.firstGalleryVista ? 0 : modelIds.filter(id=>original(id)).length,
        ridgeDraws:draws,ridgeTriangles:triangles};
    },
    dispose() {
      disposed=true; request?.abort();
      for (const set of cohorts) for (const mesh of [set.volume?.mesh,set.original?.mesh,set.caster]) {
        if (mesh) {world.forgetMeshes(mesh); mesh.dispose(); mesh.geometry.dispose();}
      }
      group.removeFromParent();
      for (const material of ridgeMaterials) material.dispose();
      if (volumeSource) world.release(volumeSource);
    },
  };
}
