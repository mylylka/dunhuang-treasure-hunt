import { expect, it } from 'vitest';
import { inspectWorldGlb } from '../../scripts/inspect-world-glb';

// A triangle placed once normally and twice via GPU instancing. Only image headers are inspected.
function fixture(overrides: Record<string, unknown> = {}, edge = 128) {
  const bin = Buffer.alloc(96);
  bin.set([0, 1, 2], 36);
  bin.write('RIFF', 64);
  bin.writeUInt32LE(22, 68);
  bin.write('WEBPVP8X', 72);
  bin.writeUInt32LE(10, 80);
  bin.writeUIntLE(edge - 1, 88, 3);
  bin.writeUIntLE(63, 91, 3);
  const json = Buffer.from(JSON.stringify({
    asset: { version: '2.0' },
    scene: 0, scenes: [{ nodes: [0, 1] }],
    nodes: [{ mesh: 0 }, { mesh: 0, extensions: { EXT_mesh_gpu_instancing: { attributes: { TRANSLATION: 2 } } } }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1, material: 0 }] }],
    materials: [{ pbrMetallicRoughness: { baseColorTexture: { index: 0 } } }],
    textures: [{ source: 0 }], images: [{ bufferView: 3, mimeType: 'image/webp' }],
    buffers: [{ byteLength: 94 }],
    bufferViews: [
      { buffer: 0, byteLength: 36 }, { buffer: 0, byteOffset: 36, byteLength: 3 },
      { buffer: 0, byteOffset: 40, byteLength: 24 }, { buffer: 0, byteOffset: 64, byteLength: 30 },
    ],
    accessors: [
      { bufferView: 0, type: 'VEC3', count: 3, componentType: 5126 },
      { bufferView: 1, type: 'SCALAR', count: 3, componentType: 5121 },
      { bufferView: 2, type: 'VEC3', count: 2, componentType: 5126 },
    ],
    ...overrides,
  }));
  const jsonBytes = Math.ceil(json.length / 4) * 4;
  const glb = Buffer.alloc(28 + jsonBytes + bin.length, 32);
  glb.write('glTF');
  glb.writeUInt32LE(2, 4);
  glb.writeUInt32LE(glb.length, 8);
  glb.writeUInt32LE(jsonBytes, 12);
  glb.write('JSON', 16);
  json.copy(glb, 20);
  glb.writeUInt32LE(bin.length, 20 + jsonBytes);
  glb.write('BIN\0', 24 + jsonBytes);
  bin.copy(glb, 28 + jsonBytes);
  return glb;
}

it('counts every mesh placement while charging shared textures only once', () => {
  const { metrics, warnings, errors } = inspectWorldGlb(fixture());
  expect(metrics).toMatchObject({ objects: 2, meshes: 1, materials: 1, instances: 3, reusedInstances: 2,
    triangles: 3, maxTextureEdge: 128, textureBytes: 128 * 64 * 4 });
  expect([...warnings, ...errors]).toEqual([]);
  expect(inspectWorldGlb(fixture({}, 8192)).warnings.join()).toContain('8192');
});

it('rejects corrupt containers, broken references and geometry outside its buffer', () => {
  const data = fixture();
  expect(() => inspectWorldGlb(data.subarray(0, -1))).toThrow(/长度/);
  data[data.length - 96 + 37] = 3;
  expect(() => inspectWorldGlb(data)).toThrow(/顶点索引/);
  data[0] = 0;
  expect(() => inspectWorldGlb(data)).toThrow(/头/);
  expect(() => inspectWorldGlb(fixture({ nodes: [{ mesh: 1 }, { mesh: 0 }] }))).toThrow(/mesh/);
  expect(() => inspectWorldGlb(fixture({ textures: [{ source: 9 }] }))).toThrow(/image/);
  expect(() => inspectWorldGlb(fixture({ images: [{ uri: 'missing.png' }] }))).toThrow(/bufferView/);
  expect(() => inspectWorldGlb(fixture({ bufferViews: [{ buffer: 0, byteLength: 95 }] }))).toThrow(/越界/);
});

it('checks meshopt storage separately from its logical fallback buffer', () => {
  const packed = (offset: number) => fixture({
    buffers: [{ byteLength: 94 }, { byteLength: 36, extensions: { EXT_meshopt_compression: { fallback: true } } }],
    bufferViews: [
      { buffer: 1, byteLength: 36, extensions: { EXT_meshopt_compression: {
        buffer: 0, byteOffset: offset, byteLength: 28, count: 3, byteStride: 12, mode: 'ATTRIBUTES',
      } } },
      { buffer: 0, byteOffset: 36, byteLength: 3 }, { buffer: 0, byteOffset: 40, byteLength: 24 },
      { buffer: 0, byteOffset: 64, byteLength: 30 },
    ],
  });
  expect(inspectWorldGlb(packed(0)).metrics.compressedViews).toBe(1);
  expect(() => inspectWorldGlb(packed(80))).toThrow(/越界/);
});
