import { join } from 'node:path';
import { existsSync } from 'node:fs';
import { chromium } from 'playwright';
import type { Inspection } from './world-production';
import { playTarget } from './world-paths';

// Deliberately use the normal three-gallery home page and a new profile, without save or camera overrides.
export async function inspectEntry(mobile: boolean, pictures: string, url?: string): Promise<Inspection> {
  const home = playTarget(url);
  const errors = new Set<string>();
  const channel = process.platform === 'darwin' && existsSync('/Applications/Google Chrome.app') ? 'chrome'
    : existsSync(chromium.executablePath()) ? undefined : process.platform === 'win32' ? 'msedge' : 'chrome';
  const browser = await chromium.launch({ channel }).catch(() => {
    throw new Error('未能启动本机浏览器，请检查本机浏览器或项目 work/browsers/ 中的 Chromium');
  });
  try {
    const viewport = mobile ? { width: 844, height: 390 } : { width: 1280, height: 720 };
    const page = await browser.newPage({ viewport, isMobile: mobile, hasTouch: mobile, serviceWorkers: 'block' });
    let models = 0, assets = 0, compressed = 0, cacheable = 0;
    page.on('pageerror', () => errors.add('页面出现未捕获异常'));
    page.on('response', r => {
      const path = new URL(r.url()).pathname;
      if (!path.includes('/assets/')) return;
      assets++;
      if (r.status() >= 400) errors.add((url ? '运行资源' : path) + ' HTTP ' + r.status());
      const headers = r.headers();
      if (/\b(br|gzip|zstd|deflate)\b/i.test(headers['content-encoding'] ?? '')) compressed++;
      const cache = headers['cache-control'] ?? '';
      if (/\bmax-age=[1-9]\d*/i.test(cache) && !/no-(cache|store)/i.test(cache)) cacheable++;
    });
    page.on('request', r => { if (new URL(r.url()).pathname.endsWith('.glb')) models++; });
    await page.goto(home, { waitUntil: 'domcontentloaded' }).catch(() => { throw new Error('游戏首页无法访问'); });
    await page.locator('#root[data-connected-galleries="v001"]').waitFor({ state: 'attached', timeout: 5000 });
    const start = page.getByRole('button', { name: '开启敦煌之旅' });
    await start.waitFor();
    if (models) errors.add('确认旅人前请求了漫游模型');
    // Measure in page time, from the confirmation event until React marks the world ready.
    await start.evaluate(button => {
      button.addEventListener('click', () => {
        performance.mark('confirm-world');
        new MutationObserver((_, observer) => {
          if (!document.querySelector('[data-testid="world-host"][data-ready="true"] canvas')) return;
          performance.measure('load-world', 'confirm-world');
          observer.disconnect();
        }).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-ready'] });
      }, { capture: true, once: true });
    });
    if (mobile) await start.tap();
    else await start.click();
    await page.waitForFunction(() => performance.getEntriesByName('load-world').length > 0, null, { timeout: 75000 });
    const metrics = await page.evaluate(async () => {
      const frames: number[] = [];
      let previous = await new Promise<number>(r => requestAnimationFrame(r));
      while (frames.length < 60) {
        const now = await new Promise<number>(r => requestAnimationFrame(r));
        frames.push(now - previous);
        previous = now;
      }
      frames.sort((a, b) => a - b);
      const state = (window as unknown as { __terrain: { inspect(): { stats: { triangles: number; calls: number } } } }).__terrain.inspect();
      const canvas = document.querySelector<HTMLCanvasElement>('[data-testid="world-host"] canvas')!;
      const network = performance.getEntriesByType('resource') as PerformanceResourceTiming[];
      const sameOrigin = network.filter(r => new URL(r.name).origin === location.origin);
      return { ...state.stats, width: canvas.width, height: canvas.height,
        transferredBytes: sameOrigin.reduce((sum,r) => sum + r.transferSize, 0),
        loadMs: Math.round(performance.getEntriesByName('load-world')[0].duration),
        frameMedianMs: Number(frames[29].toFixed(2)), frameP95Ms: Number(frames[56].toFixed(2)) };
    });
    if (!metrics.triangles || !models) errors.add('未检测到三维模型或实际绘制');
    await page.screenshot({ path: join(pictures, mobile ? 'mobile.png' : 'desktop.png') });
    return { browser: (channel ?? 'chromium') + ' ' + browser.version(),
      metrics: { ...metrics, modelRequests: models, assetResponses: assets, compressedResponses: compressed,
        cacheableResponses: cacheable }, warnings: [], errors: [...errors] };
  } finally {
    await browser.close();
  }
}
