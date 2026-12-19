// Set this before Playwright is loaded, including in its Chromium/WebKit workers.
// Avoid shell-specific environment assignment and Windows .cmd shims.
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

process.env.PLAYWRIGHT_BROWSERS_PATH ??= resolve(import.meta.dirname, '../work/browsers');
if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  await import('@playwright/test/cli');
}
