import {
  ENVIRONMENT_GROUND_BOUNDS as bounds, ENVIRONMENT_GROUND_CONTROL_SIZE as size, sampleGroundControls,
} from '../content/world/environment-ground-v001';

// Keep worker and fallback on the same texel centres and byte rounding.
export function writeGroundControlRows(pixels: Uint8Array, first: number, end: number) {
  for (let row = first; row < end; row++) {
    const z = bounds.minZ + (row + .5) / size * (bounds.maxZ - bounds.minZ);
    for (let col = 0; col < size; col++) {
      const x = bounds.minX + (col + .5) / size * (bounds.maxX - bounds.minX);
      const value = sampleGroundControls(x, z), offset = (row * size + col) * 4;
      for (let channel = 0; channel < 4; channel++) pixels[offset + channel] = Math.round(value[channel] * 255);
    }
  }
}
