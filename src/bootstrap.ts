import { isMobilePhone } from './services/mobile-landscape';
import { preloadSelectionImages } from './services/world-entry-preload';

// A 2D deep link must not download the 3D world (and Three.js) first.
const path = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean);
async function openEntry() {
  const entry = document.getElementById('root')?.dataset;
  const connected = entry?.connectedGalleries === 'v001';
  const selectsTraveler = connected || entry?.caissonOnly === 'v001';
  const hasInspection = new URLSearchParams(location.search).has('view');
  // Preserve the standalone three-gallery preview's explicit station even
  // when opening a deep link before returning to the world.
  const prepareStation = hasInspection && (connected || !path.length);
  if (path.length && !prepareStation) return import('./main');
  if (!path.length && selectsTraveler) preloadSelectionImages(isMobilePhone());
  if (prepareStation || !selectsTraveler) {
    // Inspection stations must establish their session before React reads it.
    return (await import('./world/first-gallery-preview-v001')).mainReady;
  }
  // Normal visits only need the styles and app before traveler confirmation.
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
