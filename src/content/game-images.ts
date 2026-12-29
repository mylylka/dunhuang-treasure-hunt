import variants from './game-images-v001.json' with { type: 'json' };
import { getHiddenObjectRuntimeImagePath } from './hidden-object/runtime-images';

export type ImageUse = 'full' | 'card' | 'overlay';
const images: Record<string, Partial<Record<ImageUse, string>>> = variants;

/** Match the exact registered revision. A new source can never inherit an older thumbnail. */
export function getGameImagePath(source: string, use: ImageUse = 'full'): string {
  const entry = images[source];
  return entry?.[use] ?? entry?.full ?? getHiddenObjectRuntimeImagePath(source);
}
