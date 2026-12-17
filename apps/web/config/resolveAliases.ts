import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { AliasOptions } from 'vite';

const configDir = fileURLToPath(new URL('.', import.meta.url));
const webRoot = resolve(configDir, '..');
const repoRoot = resolve(webRoot, '../..');

const packageSource = (packageName: string) =>
  resolve(repoRoot, `packages/${packageName}/src`);

const packageManifest = (packageName: string) =>
  resolve(repoRoot, `packages/${packageName}/package.json`);

export const createWebResolveAliases = (): AliasOptions => ({
  '@': resolve(webRoot, 'src'),
  '@prodivix/ai': packageSource('ai'),
  '@prodivix/code-pir': packageSource('code-pir'),
  '@prodivix/web-eval': packageSource('web-eval'),
  '@prodivix/shared/canonical': resolve(packageSource('shared'), 'canonical'),
  '@prodivix/shared/safety': resolve(packageSource('shared'), 'safety'),
  '@prodivix/shared/package.json': packageManifest('shared'),
  '@prodivix/shared': packageSource('shared'),
  '@prodivix/themes/package.json': packageManifest('themes'),
  '@prodivix/themes': packageSource('themes'),
  '@prodivix/ui/package.json': packageManifest('ui'),
  '@prodivix/ui': packageSource('ui'),
});
