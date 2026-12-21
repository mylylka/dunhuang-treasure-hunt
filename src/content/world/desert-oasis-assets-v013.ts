import models from './desert-oasis-models-v013.json';

export interface OasisModelV013 {
  url: string;
  lodUrl: string;
  midUrl?: string;
  midTriangles?: number;
  width: number;
  height: number;
  depth: number;
  triangles: number;
  lodTriangles: number;
}

// Keep the generated v013 catalog reproducible. Only the courtyard tree has new detail levels.
const courtyardTree: OasisModelV013 = {
  ...models['大树9'],
  url: 'assets/world/desert-decoration/v015/tree-9.glb',
  lodUrl: 'assets/world/desert-decoration/v015/tree-9-far.glb',
  triangles: 25735,
  lodTriangles: 9303,
};

export function oasisModelV013(model: string): OasisModelV013 {
  if (model === '大树9') return courtyardTree;
  const asset: OasisModelV013 | undefined = (models as Record<string, OasisModelV013>)[model];
  if (!asset) throw new Error('Unknown desert oasis model: ' + model);
  return asset;
}
