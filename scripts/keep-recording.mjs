import { open, rename, stat } from 'node:fs/promises';
import { basename, dirname, extname, join } from 'node:path';

// Use after closing a local Playwright context. Never replace an earlier take.
export async function keepRecording(video, target) {
  const raw = await video.path();
  const source = await stat(raw);
  if (!source.isFile() || source.size === 0 || source.dev !== (await stat(dirname(target))).dev) {
    throw new Error('Recording must be complete and on the destination volume.');
  }
  const ext = extname(target);
  let path = target;
  let reservation;
  try {
    reservation = await open(path, 'wx');
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
    path = join(dirname(target), basename(target, ext) + '-' + basename(raw, ext) + ext);
    reservation = await open(path, 'wx');
  }
  await reservation.close();
  await rename(raw, path);
  return path;
}
