import { isMobilePhone } from './services/mobile-landscape';
import { preloadSelectionImages } from './services/world-entry-preload';

// A 2D deep link must not download the 3D world (and Three.js) first.
// The normal world entry still owns its initial station/session setup.
const path = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean);
async function openEntry() {
  if (path.length) return import('./main');
  if (document.getElementById('root')?.dataset.connectedGalleries !== 'v001' ||
    new URLSearchParams(location.search).has('view')) {
    // Inspection stations must establish their session before React reads it.
    return (await import('./world/first-gallery-preview-v001')).mainReady;
  }
  preloadSelectionImages(isMobilePhone());
  // No checkpoint setup on a normal connected visit. Keep CSS insertion
  // order while removing the preview module → main network waterfall.
  await Promise.all([import('./world/first-gallery-world-styles'), import('./main')]);
}
const opening = openEntry();
void opening.catch(() => {
  const startup = document.getElementById('startup');
  if (!startup) return;
  startup.replaceChildren();
  const message = document.createElement('span');
  message.textContent = '游戏暂未加载成功';
  const retry = document.createElement('button');
  retry.type = 'button'; retry.textContent = '重新打开';
  retry.addEventListener('click', () => location.reload());
  startup.append(message, retry);
});
export {};
