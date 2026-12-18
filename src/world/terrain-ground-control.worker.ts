import { ENVIRONMENT_GROUND_CONTROL_SIZE as size } from '../content/world/environment-ground-v001';
import { writeGroundControlRows } from './terrain-ground-control';

const pixels = new Uint8Array(size * size * 4);
writeGroundControlRows(pixels, 0, size);
self.postMessage(pixels, { transfer: [pixels.buffer] });
