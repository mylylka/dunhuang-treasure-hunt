import { afterEach, describe, expect, it, vi } from 'vitest';
import { Group, Mesh, MeshBasicMaterial, PerspectiveCamera, Scene, ShaderMaterial, Texture } from 'three';
import { createMogaoStairRenderer, isMogaoStairArea } from '../../src/world/mogao-stair-rendering';

function fixture(parallel = false) {
  const scene = new Scene();
  const camera = new PerspectiveCamera();
  function group(name: string, parent = scene as Group | Scene) {
    const result = new Group();
    result.name = name;
    parent.add(result);
    return result;
  }
  const cliff = group('terrain-region-cliff');
  const parts = {
    traveler: group('traveler'), buddhaRoot: group('statue', cliff), mogaoUpperRoot: group('upper', cliff),
    building: group('connected-cliff-building', cliff), shell: group('exterior', cliff),
    terrain: group('continuous-terrain-v001'), courtyard: group('terrain-region-courtyard'),
    music: group('terrain-region-music'), oasis: group('desert-oasis-v013'), rocks: group('Scene'),
  };
  group('environment-yardang-clusters-v001', parts.rocks);
  parts.oasis.visible = false;
  const visibility = () => Object.fromEntries(Object.entries(parts).map(([key, node]) => [key, node.visible]));
  const renderer = {
    render: vi.fn(visibility), extensions: { has: () => parallel }, properties: { has: () => false },
    compileAsync: vi.fn(async () => scene), initTexture: vi.fn(),
  };
  const draw = createMogaoStairRenderer(renderer, { scene, ...parts });
  return { parts, renderer, draw, camera, visibility };
}

describe('Mogao stair rendering', () => {
  afterEach(() => vi.restoreAllMocks());

  it('limits the outdoor pause to the exhibit stairs and halls', () => {
    expect(['stair-entry', 'flight-4', 'landing-0', 'landing-4', 'hall-a', 'hall-b'].every(isMogaoStairArea)).toBe(true);
    for (const surface of [undefined, 'ground', 'entry-tunnel', 'flight-5', 'view-a', 'view-link-b',
      'music-stairs', 'hall-c', 'landing-10']) expect(isMogaoStairArea(surface)).toBe(false);
  });

  it.each([
    ['stair-entry', true, true], ['landing-0', true, true], ['flight-1', false, false],
    ['landing-1', false, false], ['flight-2', true, false], ['landing-2', true, false],
    ['flight-3', false, false], ['landing-3', false, false], ['flight-4', true, false],
    ['landing-4', true, false], ['hall-a', true, true], ['hall-b', true, true],
  ] as const)('guards sight lines and restores visibility on %s', (surface, terrain, buddhaRoot) => {
    const { renderer, draw, camera, visibility } = fixture();
    const before = visibility();
    draw(camera, surface);
    expect(renderer.render.mock.results[0].value).toEqual({
      traveler: true, buddhaRoot, terrain, shell: true, building: true, mogaoUpperRoot: true,
      courtyard: false, music: false, oasis: false, rocks: false,
    });
    expect(visibility()).toEqual(before);
  });

  it('leaves children alone if the cliff region is already hidden', () => {
    const { parts, renderer, draw, camera } = fixture();
    parts.buddhaRoot.parent!.visible = false;
    draw(camera, 'flight-1');
    expect(renderer.render.mock.results[0].value.buddhaRoot).toBe(true);
  });

  it('restores even when a render fails and preserves nodes already hidden by normal streaming', () => {
    const { renderer, draw, camera, visibility } = fixture();
    const before = visibility();
    renderer.render.mockImplementationOnce(() => { throw new Error('render failed'); });
    expect(() => draw(camera, 'flight-1')).toThrow('render failed');
    expect(visibility()).toEqual(before);
  });

  it('spreads preparation over frames, reuses materials, and notices late images', () => {
    const now = vi.spyOn(performance, 'now').mockReturnValue(1);
    const { parts, camera, renderer, draw } = fixture(true);
    const map = new Texture();
    const mat = new MeshBasicMaterial({ map });
    parts.mogaoUpperRoot.add(new Mesh(undefined, mat), new Mesh(undefined, mat));
    draw(camera, 'flight-1');
    expect(renderer.compileAsync).toHaveBeenCalledTimes(1);
    expect(renderer.initTexture).not.toHaveBeenCalled();
    map.image = { width: 16, height: 16 };
    now.mockReturnValue(200);
    draw(camera, 'flight-1');
    expect(renderer.initTexture).toHaveBeenCalledExactlyOnceWith(map);
    const a = new ShaderMaterial(), b = new ShaderMaterial();
    parts.mogaoUpperRoot.add(new Mesh(undefined, a), new Mesh(undefined, b));
    now.mockReturnValue(400);
    draw(camera, 'flight-2');
    now.mockReturnValue(411);
    draw(camera, 'flight-2');
    expect(renderer.compileAsync).toHaveBeenCalledTimes(2);
    now.mockReturnValue(435);
    draw(camera, 'landing-2');
    expect(renderer.compileAsync).toHaveBeenCalledTimes(3);
    expect(renderer.initTexture).toHaveBeenCalledTimes(1);
  });

  it('does not compile synchronously, upload an abandoned texture, or warm during a hall introduction', () => {
    const now = vi.spyOn(performance, 'now').mockReturnValue(1);
    const { parts, camera, renderer, draw } = fixture();
    const meshes = [1, 2].map(() => {
      const map = new Texture();
      map.image = { width: 32, height: 32 };
      return new Mesh(undefined, new MeshBasicMaterial({ map }));
    });
    parts.mogaoUpperRoot.add(...meshes);
    draw(camera, 'hall-a');
    expect(renderer.initTexture).not.toHaveBeenCalled();
    draw(camera, 'flight-3');
    expect(renderer.initTexture).toHaveBeenCalledExactlyOnceWith(meshes[0].material.map);
    meshes[1].removeFromParent();
    now.mockReturnValue(52);
    draw(camera, 'flight-3');
    expect(renderer.initTexture).toHaveBeenCalledTimes(1);
    expect(renderer.compileAsync).not.toHaveBeenCalled();
  });
});
