import assert from 'node:assert/strict';
import { readWebPSize } from './read-webp-size';

type Slice = { buffer: number; byteOffset?: number; byteLength: number; byteStride?: number };
type View = Slice & { extensions?: { EXT_meshopt_compression?: Slice & { count: number; byteStride: number } } };
type Accessor = { bufferView: number; count: number; componentType: number; type: string; byteOffset?: number };
type Attributes = Record<string, number>;
type Primitive = { attributes: Attributes; material?: number; indices?: number; mode?: number; targets?: Attributes[] };
type Model = {
  asset: { version: string };
  buffers: { byteLength: number; uri?: string; extensions?: { EXT_meshopt_compression?: { fallback: boolean } } }[];
  bufferViews: View[]; accessors: Accessor[];
  scene?: number; scenes?: { nodes?: number[] }[];
  nodes: { children?: number[]; mesh?: number; extensions?: { EXT_mesh_gpu_instancing?: { attributes: Attributes } } }[];
  meshes: { primitives: Primitive[] }[];
  materials?: Record<string, unknown>[];
  textures?: { source?: number; sampler?: number; extensions?: { EXT_texture_webp?: { source: number } } }[];
  images?: { bufferView: number; mimeType: string; uri?: string }[];
  samplers?: unknown[];
};

function at<T>(list: T[], index: number, label: string): T {
  assert(Number.isSafeInteger(index) && list[index] != null, `${label} 引用无效（${index}）`);
  return list[index];
}
const positive = (n: number) => Number.isSafeInteger(n) && n > 0;
function bounds(offset: number, size: number, limit: number) {
  assert(Number.isSafeInteger(offset) && offset >= 0 && positive(size) && offset + size <= limit, 'GLB 数据范围越界');
}

// Only read headers. Never allocate decoded pixel buffers for an asset check.
function dimensions(bytes: Buffer, mime: string): [number, number] {
  if (mime === 'image/webp') return readWebPSize(bytes);
  if (mime === 'image/png' && bytes.toString('hex', 0, 16) === '89504e470d0a1a0a0000000d49484452') {
    return [bytes.readUInt32BE(16), bytes.readUInt32BE(20)];
  }
  if (mime === 'image/jpeg' && bytes.readUInt16BE() === 0xffd8) {
    for (let i = 2; i + 4 <= bytes.length && bytes[i] === 0xff;) {
      if (bytes[i + 1] === 0xff) { i++; continue; }
      const marker = bytes[i + 1], size = bytes.readUInt16BE(i + 2);
      if (size < 2 || i + size + 2 > bytes.length || marker === 0xda) break;
      if (size >= 8 && marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
        return [bytes.readUInt16BE(i + 7), bytes.readUInt16BE(i + 5)];
      }
      i += size + 2;
    }
  }
  throw new Error('GLB 内嵌图片无效或格式不受支持');
}

/** Inspect self-contained Blender GLBs and the project's meshopt derivatives without loading Three.js. */
export function inspectWorldGlb(data: Buffer): { metrics: Record<string, number>; warnings: string[]; errors: string[] } {
  assert(data.length >= 28 && data.readUInt32LE() === 0x46546c67 && data.readUInt32LE(4) === 2, 'GLB 头或版本错误');
  assert(data.readUInt32LE(8) === data.length, 'GLB 文件长度不符');
  const end = 20 + data.readUInt32LE(12);
  assert(end % 4 === 0 && end + 8 <= data.length && data.readUInt32LE(16) === 0x4e4f534a, 'GLB JSON 块错误');
  const model: Model = JSON.parse(data.toString('utf8', 20, end));
  const bin = data.subarray(end + 8);
  assert(bin.length % 4 === 0 && data.readUInt32LE(end) === bin.length && data.readUInt32LE(end + 4) === 0x004e4942, 'GLB BIN 块错误');
  const { buffers, bufferViews, accessors, nodes, meshes, scenes = [], materials = [], textures = [], images = [] } = model;
  const size = buffers[0].byteLength;
  assert(model.asset.version === '2.0' && positive(size) && bin.length >= size && bin.length - size < 4, 'GLB 缓冲长度或版本错误');
  for (const [i, buffer] of buffers.entries()) {
    assert(buffer.uri === undefined && (!i || buffer.extensions?.EXT_meshopt_compression?.fallback), 'GLB 缺少内嵌缓冲');
  }
  let compressedViews = 0;
  for (const view of bufferViews) {
    bounds(view.byteOffset ?? 0, view.byteLength, at(buffers, view.buffer, 'buffer').byteLength);
    const packed = view.extensions?.EXT_meshopt_compression;
    if (packed) {
      assert(packed.buffer === 0 && packed.count * packed.byteStride === view.byteLength, 'meshopt 数据长度错误');
      bounds(packed.byteOffset ?? 0, packed.byteLength, size);
      compressedViews++;
    } else assert(view.buffer === 0, 'GLB 缺少压缩数据');
  }
  const widths: Record<number, number> = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };
  const components: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT2: 4, MAT3: 9, MAT4: 16 };
  for (const a of accessors) {
    const view = at(bufferViews, a.bufferView, 'bufferView');
    const width = widths[a.componentType] * components[a.type], stride = view.byteStride ?? width;
    assert(positive(a.count) && positive(stride) && stride >= width, 'GLB accessor 尺寸错误');
    bounds(a.byteOffset ?? 0, (a.count - 1) * stride + width, view.byteLength);
  }

  const accessor = (i: number) => at(accessors, i, 'accessor');
  const faces = meshes.map(mesh => {
    assert(mesh.primitives.length, 'GLB 空网格');
    let total = 0;
    for (const p of mesh.primitives) {
      const vertices = accessor(p.attributes.POSITION).count;
      for (const group of [p.attributes, ...(p.targets ?? [])]) {
        for (const id of Object.values(group)) assert(accessor(id).count === vertices, 'GLB 顶点属性数量不符');
      }
      if (p.material !== undefined) at(materials, p.material, 'material');
      let count = vertices;
      if (p.indices !== undefined) {
        const a = accessor(p.indices), view = bufferViews[a.bufferView];
        assert(a.type === 'SCALAR' && [5121, 5123, 5125].includes(a.componentType), 'GLB 索引类型无效');
        count = a.count;
        if (!view.extensions?.EXT_meshopt_compression) {
          const width = widths[a.componentType], start = (view.byteOffset ?? 0) + (a.byteOffset ?? 0);
          const stride = view.byteStride ?? width;
          for (let i = 0; i < count; i++) {
            assert(bin.readUIntLE(start + i * stride, width) < vertices, 'GLB 顶点索引越界');
          }
        }
      }
      const mode = p.mode ?? 4;
      assert(Number.isInteger(mode) && mode >= 0 && mode <= 6 && (mode !== 4 || count % 3 === 0), 'GLB 图元数量或模式无效');
      total += mode === 4 ? count / 3 : mode >= 5 ? Math.max(0, count - 2) : 0;
    }
    return total;
  });
  if (model.scene !== undefined) at(scenes, model.scene, 'scene');
  for (const scene of scenes) for (const root of scene.nodes ?? []) at(nodes, root, 'node');
  let triangles = 0, instances = 0;
  const used = new Set<number>();
  for (const node of nodes) {
    for (const child of node.children ?? []) at(nodes, child, 'node');
    if (node.mesh === undefined) continue;
    const gpu = node.extensions?.EXT_mesh_gpu_instancing;
    const counts = gpu ? Object.values(gpu.attributes).map(id => accessor(id).count) : [1];
    assert(counts.length && counts.every(n => n === counts[0]), '实例属性数量不符');
    triangles += at(faces, node.mesh, 'mesh') * counts[0];
    instances += counts[0];
    used.add(node.mesh);
  }
  assert(instances > 0, 'GLB 未放置任何网格');
  for (const material of materials) {
    for (const [name, entry] of Object.entries({ ...material, ...(material.pbrMetallicRoughness as object) })) {
      if (name.endsWith('Texture')) at(textures, (entry as { index: number }).index, 'texture');
    }
  }
  for (const item of textures) {
    const webp = item.extensions?.EXT_texture_webp;
    if (webp) at(images, webp.source, 'image');
    if (!webp || item.source !== undefined) at(images, item.source!, 'image');
    if (item.sampler !== undefined) at(model.samplers ?? [], item.sampler, 'sampler');
  }
  let textureBytes = 0, maxTextureEdge = 0;
  const warnings: string[] = [];
  for (const [i, image] of images.entries()) {
    const view = at(bufferViews, image.bufferView, 'image.bufferView'), start = view.byteOffset ?? 0;
    assert(image.uri === undefined && view.buffer === 0, 'GLB 贴图未内嵌');
    const [w, h] = dimensions(bin.subarray(start, start + view.byteLength), image.mimeType);
    assert(positive(w) && positive(h) && positive(w * h * 4), 'GLB 贴图尺寸无效');
    textureBytes += w * h * 4;
    maxTextureEdge = Math.max(w, h, maxTextureEdge);
    if (Math.max(w, h) > 4096) warnings.push(`图片 ${i} 尺寸 ${w}×${h}，请核查实际视距及内存`);
  }
  if (used.size < meshes.length) warnings.push(`${meshes.length - used.size} 份网格未被节点引用`);
  return { errors: [], warnings, metrics: {
    objects: nodes.length, meshes: meshes.length, materials: materials.length, images: images.length,
    instances, reusedInstances: instances - used.size, triangles, compressedViews, maxTextureEdge, textureBytes,
  } };
}
