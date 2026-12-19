import * as THREE from 'three';
import { worldAssetUrl } from '../content/world/assets';

type HallTexture = THREE.Texture<ImageBitmap>;
type Acquire = (owner: AbortSignal) => Promise<HallTexture>;
export type MusicGroundFloorTextures = Map<string, Acquire>;

async function fetchAsset(name: string, signal: AbortSignal) {
  const response = await fetch(worldAssetUrl(`music-ground-floor-mural/v001/${name}`), { signal });
  if (!response.ok) throw new Error(`music-ground-floor-request-failed: ${name}`);
  return response.blob();
}

/** Each panel keeps its own timeout. Its signal also ends its ownership on
 * failure or disposal, so only the last owner can cancel or close the image. */
export function loadMusicGroundFloorTexture(name: string, textureLimit: number, owner: AbortSignal,
  textures: MusicGroundFloorTextures, loadAsset = fetchAsset) {
  const key = `${name}:${textureLimit}`;
  const existing = textures.get(key);
  if (existing) return existing(owner);

  const controller = new AbortController();
  const { signal } = controller;
  let owners = 0, texture: HallTexture | undefined;
  const ready = (async () => {
    const blob = await loadAsset(name, signal);
    signal.throwIfAborted();
    let bitmap = await createImageBitmap(blob, { imageOrientation: 'flipY', premultiplyAlpha: 'none' });
    if (!signal.aborted && Math.max(bitmap.width, bitmap.height) > textureLimit) {
      const original = bitmap, scale = textureLimit / Math.max(bitmap.width, bitmap.height);
      try {
        bitmap = await createImageBitmap(original, {
          imageOrientation: 'none', resizeWidth: Math.max(1, Math.floor(original.width * scale)),
          resizeHeight: Math.max(1, Math.floor(original.height * scale)), resizeQuality: 'high',
        });
      } finally { original.close(); }
    }
    if (signal.aborted) { bitmap.close(); throw signal.reason; }
    texture = new THREE.Texture(bitmap);
    texture.flipY = false;
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 8;
    texture.needsUpdate = true;
    return texture;
  })();
  const acquire: Acquire = panel => new Promise((resolve, reject) => {
    owners++;
    panel.addEventListener('abort', () => {
      if (--owners === 0) {
        textures.delete(key);
        controller.abort();
        texture?.dispose();
        texture?.image.close();
      }
      reject(panel.reason);
    }, { once: true });
    ready.then(resolve, reject);
  });
  textures.set(key, acquire);
  return acquire(owner);
}
