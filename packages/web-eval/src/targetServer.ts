import http from 'node:http';
import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';
import {
  instrumentSourceWithPirIds,
  liftCodeToPir,
  type PirDocument,
} from '@prodivix/code-pir';
import { compareUnicodeCodePoints } from '@prodivix/shared/canonical';
import type { EvalTarget } from './types.js';

export type RunningEvalTarget = {
  url: string;
  pir?: PirDocument;
  close: () => Promise<void>;
};

export interface StaticDirectoryServerHandle {
  url: string;
  basePath: string;
  close: () => Promise<void>;
}

export interface RenderTsxPreviewOptions {
  sourcePath?: string;
  title?: string;
  instrumentPirIds?: boolean;
}

export interface RenderTsxPreviewResult {
  html: string;
  pir: PirDocument;
  instrumentedSource: string;
}

const MIME_TYPES: Readonly<Record<string, string>> = Object.freeze({
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.cjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8',
});

/**
 * Lightweight offline utility stylesheet so standalone React/TSX components
 * using common Tailwind utility classes render with real geometry, spacing,
 * responsive layout, and readable contrast even with zero network access.
 */
const OFFLINE_UTILITY_CSS = `
*, *::before, *::after { box-sizing: border-box; }
html, body { margin: 0; padding: 0; font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; line-height: 1.5; color: #111827; background: #ffffff; }
img, svg, video, canvas { display: block; max-width: 100%; }
button, input, select, textarea { font: inherit; color: inherit; }
a { color: inherit; }
:focus-visible { outline: 2px solid #2563eb; outline-offset: 2px; }
.sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0; }
.block { display: block; }
.inline-block { display: inline-block; }
.inline { display: inline; }
.flex { display: flex; }
.inline-flex { display: inline-flex; }
.grid { display: grid; }
.hidden { display: none; }
.flex-col { flex-direction: column; }
.flex-row { flex-direction: row; }
.flex-wrap { flex-wrap: wrap; }
.flex-1 { flex: 1 1 0%; }
.flex-auto { flex: 1 1 auto; }
.grow { flex-grow: 1; }
.shrink-0 { flex-shrink: 0; }
.items-center { align-items: center; }
.items-start { align-items: flex-start; }
.items-end { align-items: flex-end; }
.items-baseline { align-items: baseline; }
.justify-start { justify-content: flex-start; }
.justify-between { justify-content: space-between; }
.justify-center { justify-content: center; }
.justify-end { justify-content: flex-end; }
.self-center { align-self: center; }
.grid-cols-1 { grid-template-columns: repeat(1, minmax(0, 1fr)); }
.grid-cols-2 { grid-template-columns: repeat(2, minmax(0, 1fr)); }
.grid-cols-3 { grid-template-columns: repeat(3, minmax(0, 1fr)); }
.grid-cols-4 { grid-template-columns: repeat(4, minmax(0, 1fr)); }
.col-span-2 { grid-column: span 2 / span 2; }
.gap-1 { gap: 0.25rem; } .gap-1\\.5 { gap: 0.375rem; } .gap-2 { gap: 0.5rem; } .gap-3 { gap: 0.75rem; } .gap-4 { gap: 1rem; } .gap-5 { gap: 1.25rem; } .gap-6 { gap: 1.5rem; } .gap-8 { gap: 2rem; } .gap-10 { gap: 2.5rem; } .gap-12 { gap: 3rem; }
.space-y-1 > :not([hidden]) ~ :not([hidden]) { margin-top: 0.25rem; }
.space-y-2 > :not([hidden]) ~ :not([hidden]) { margin-top: 0.5rem; }
.space-y-3 > :not([hidden]) ~ :not([hidden]) { margin-top: 0.75rem; }
.space-y-4 > :not([hidden]) ~ :not([hidden]) { margin-top: 1rem; }
.space-y-5 > :not([hidden]) ~ :not([hidden]) { margin-top: 1.25rem; }
.space-y-6 > :not([hidden]) ~ :not([hidden]) { margin-top: 1.5rem; }
.space-y-8 > :not([hidden]) ~ :not([hidden]) { margin-top: 2rem; }
.space-x-2 > :not([hidden]) ~ :not([hidden]) { margin-left: 0.5rem; }
.space-x-3 > :not([hidden]) ~ :not([hidden]) { margin-left: 0.75rem; }
.space-x-4 > :not([hidden]) ~ :not([hidden]) { margin-left: 1rem; }
.p-1 { padding: 0.25rem; } .p-2 { padding: 0.5rem; } .p-3 { padding: 0.75rem; } .p-4 { padding: 1rem; } .p-5 { padding: 1.25rem; } .p-6 { padding: 1.5rem; } .p-8 { padding: 2rem; } .p-10 { padding: 2.5rem; }
.px-2 { padding-left: 0.5rem; padding-right: 0.5rem; } .px-2\\.5 { padding-left: 0.625rem; padding-right: 0.625rem; } .px-3 { padding-left: 0.75rem; padding-right: 0.75rem; } .px-4 { padding-left: 1rem; padding-right: 1rem; } .px-5 { padding-left: 1.25rem; padding-right: 1.25rem; } .px-6 { padding-left: 1.5rem; padding-right: 1.5rem; } .px-8 { padding-left: 2rem; padding-right: 2rem; } .px-10 { padding-left: 2.5rem; padding-right: 2.5rem; }
.py-0\\.5 { padding-top: 0.125rem; padding-bottom: 0.125rem; } .py-1 { padding-top: 0.25rem; padding-bottom: 0.25rem; } .py-1\\.5 { padding-top: 0.375rem; padding-bottom: 0.375rem; } .py-2 { padding-top: 0.5rem; padding-bottom: 0.5rem; } .py-2\\.5 { padding-top: 0.625rem; padding-bottom: 0.625rem; } .py-3 { padding-top: 0.75rem; padding-bottom: 0.75rem; } .py-4 { padding-top: 1rem; padding-bottom: 1rem; } .py-6 { padding-top: 1.5rem; padding-bottom: 1.5rem; } .py-8 { padding-top: 2rem; padding-bottom: 2rem; } .py-10 { padding-top: 2.5rem; padding-bottom: 2.5rem; } .py-12 { padding-top: 3rem; padding-bottom: 3rem; } .py-16 { padding-top: 4rem; padding-bottom: 4rem; } .py-20 { padding-top: 5rem; padding-bottom: 5rem; } .py-24 { padding-top: 6rem; padding-bottom: 6rem; }
.pt-4 { padding-top: 1rem; } .pt-6 { padding-top: 1.5rem; } .pb-4 { padding-bottom: 1rem; } .pb-6 { padding-bottom: 1.5rem; } .pl-4 { padding-left: 1rem; } .pl-5 { padding-left: 1.25rem; } .pl-6 { padding-left: 1.5rem; } .pr-4 { padding-right: 1rem; }
.m-0 { margin: 0; } .mx-auto { margin-left: auto; margin-right: auto; } .my-4 { margin-top: 1rem; margin-bottom: 1rem; } .my-6 { margin-top: 1.5rem; margin-bottom: 1.5rem; } .my-8 { margin-top: 2rem; margin-bottom: 2rem; }
.mt-1 { margin-top: 0.25rem; } .mt-2 { margin-top: 0.5rem; } .mt-3 { margin-top: 0.75rem; } .mt-4 { margin-top: 1rem; } .mt-6 { margin-top: 1.5rem; } .mt-8 { margin-top: 2rem; } .mt-10 { margin-top: 2.5rem; } .mt-12 { margin-top: 3rem; } .mt-16 { margin-top: 4rem; }
.mb-1 { margin-bottom: 0.25rem; } .mb-2 { margin-bottom: 0.5rem; } .mb-3 { margin-bottom: 0.75rem; } .mb-4 { margin-bottom: 1rem; } .mb-6 { margin-bottom: 1.5rem; } .mb-8 { margin-bottom: 2rem; } .mb-10 { margin-bottom: 2.5rem; } .mb-12 { margin-bottom: 3rem; }
.w-auto { width: auto; } .w-fit { width: fit-content; } .w-full { width: 100%; } .w-1\\/2 { width: 50%; } .h-full { height: 100%; } .h-8 { height: 2rem; } .h-10 { height: 2.5rem; } .h-12 { height: 3rem; } .h-16 { height: 4rem; } .min-h-screen { min-height: 100vh; }
.max-w-md { max-width: 28rem; } .max-w-lg { max-width: 32rem; } .max-w-xl { max-width: 36rem; } .max-w-2xl { max-width: 42rem; } .max-w-3xl { max-width: 48rem; } .max-w-4xl { max-width: 56rem; } .max-w-5xl { max-width: 64rem; } .max-w-6xl { max-width: 72rem; } .max-w-7xl { max-width: 80rem; }
.text-left { text-align: left; } .text-center { text-align: center; } .text-right { text-align: right; }
.text-xs { font-size: 0.75rem; line-height: 1rem; } .text-sm { font-size: 0.875rem; line-height: 1.25rem; } .text-base { font-size: 1rem; line-height: 1.5rem; } .text-lg { font-size: 1.125rem; line-height: 1.75rem; } .text-xl { font-size: 1.25rem; line-height: 1.75rem; } .text-2xl { font-size: 1.5rem; line-height: 2rem; } .text-3xl { font-size: 1.875rem; line-height: 2.25rem; } .text-4xl { font-size: 2.25rem; line-height: 2.5rem; } .text-5xl { font-size: 3rem; line-height: 1.1; } .text-6xl { font-size: 3.75rem; line-height: 1.05; }
.font-normal { font-weight: 400; } .font-medium { font-weight: 500; } .font-semibold { font-weight: 600; } .font-bold { font-weight: 700; } .font-extrabold { font-weight: 800; }
.font-mono { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
.italic { font-style: italic; } .uppercase { text-transform: uppercase; } .lowercase { text-transform: lowercase; } .capitalize { text-transform: capitalize; }
.underline { text-decoration: underline; } .no-underline { text-decoration: none; }
.tracking-tight { letter-spacing: -0.025em; } .tracking-wide { letter-spacing: 0.025em; } .tracking-wider { letter-spacing: 0.05em; }
.leading-tight { line-height: 1.25; } .leading-snug { line-height: 1.375; } .leading-relaxed { line-height: 1.625; }
.list-none { list-style: none; padding-left: 0; } .list-disc { list-style: disc; }
.rounded { border-radius: 0.25rem; } .rounded-md { border-radius: 0.375rem; } .rounded-lg { border-radius: 0.5rem; } .rounded-xl { border-radius: 0.75rem; } .rounded-2xl { border-radius: 1rem; } .rounded-3xl { border-radius: 1.5rem; } .rounded-full { border-radius: 9999px; }
.border { border: 1px solid #e5e7eb; } .border-2 { border: 2px solid #e5e7eb; } .border-b { border-bottom: 1px solid #e5e7eb; } .border-t { border-top: 1px solid #e5e7eb; } .border-r { border-right: 1px solid #e5e7eb; } .border-l { border-left: 1px solid #e5e7eb; }
.divide-y > :not([hidden]) ~ :not([hidden]) { border-top: 1px solid #e5e7eb; }
.border-gray-200, .border-slate-200, .border-neutral-200, .border-zinc-200 { border-color: #e5e7eb; }
.border-gray-300, .border-slate-300, .border-neutral-300, .border-zinc-300 { border-color: #d1d5db; }
.border-gray-700, .border-slate-700, .border-neutral-700, .border-zinc-700 { border-color: #374151; }
.border-gray-800, .border-slate-800, .border-neutral-800, .border-zinc-800 { border-color: #1f2937; }
.border-gray-900, .border-slate-900, .border-neutral-900, .border-zinc-900 { border-color: #111827; }
.bg-transparent { background-color: transparent; }
.bg-white { background-color: #ffffff; }
.bg-gray-50, .bg-slate-50, .bg-neutral-50, .bg-zinc-50 { background-color: #f9fafb; }
.bg-gray-100, .bg-slate-100, .bg-neutral-100, .bg-zinc-100 { background-color: #f3f4f6; }
.bg-gray-200, .bg-slate-200, .bg-neutral-200, .bg-zinc-200 { background-color: #e5e7eb; }
.bg-gray-800, .bg-slate-800, .bg-neutral-800, .bg-zinc-800 { background-color: #1f2937; }
.bg-gray-900, .bg-slate-900, .bg-neutral-900, .bg-zinc-900 { background-color: #111827; }
.bg-gray-950, .bg-slate-950, .bg-neutral-950, .bg-zinc-950 { background-color: #030712; }
.bg-black { background-color: #000000; }
.bg-blue-50 { background-color: #eff6ff; } .bg-blue-600 { background-color: #2563eb; } .bg-indigo-50 { background-color: #eef2ff; } .bg-indigo-600 { background-color: #4f46e5; } .bg-emerald-50 { background-color: #ecfdf5; } .bg-emerald-600 { background-color: #059669; } .bg-amber-50 { background-color: #fffbeb; } .bg-amber-500 { background-color: #f59e0b; } .bg-red-50 { background-color: #fef2f2; } .bg-red-600 { background-color: #dc2626; } .bg-sky-600 { background-color: #0284c7; } .bg-violet-600 { background-color: #7c3aed; }
.text-white { color: #ffffff; }
.text-black { color: #000000; }
.text-gray-300, .text-slate-300, .text-neutral-300, .text-zinc-300 { color: #d1d5db; }
.text-gray-400, .text-slate-400, .text-neutral-400, .text-zinc-400 { color: #9ca3af; }
.text-gray-500, .text-slate-500, .text-neutral-500, .text-zinc-500 { color: #6b7280; }
.text-gray-600, .text-slate-600, .text-neutral-600, .text-zinc-600 { color: #4b5563; }
.text-gray-700, .text-slate-700, .text-neutral-700, .text-zinc-700 { color: #374151; }
.text-gray-800, .text-slate-800, .text-neutral-800, .text-zinc-800 { color: #1f2937; }
.text-gray-900, .text-slate-900, .text-neutral-900, .text-zinc-900 { color: #111827; }
.text-blue-600 { color: #2563eb; } .text-blue-700 { color: #1d4ed8; } .text-indigo-600 { color: #4f46e5; } .text-emerald-600 { color: #059669; } .text-emerald-700 { color: #047857; } .text-amber-700 { color: #b45309; } .text-red-600 { color: #dc2626; } .text-red-700 { color: #b91c1c; }
.shadow-sm { box-shadow: 0 1px 2px rgba(0,0,0,0.05); }
.shadow { box-shadow: 0 1px 3px rgba(0,0,0,0.1); }
.shadow-md { box-shadow: 0 4px 6px rgba(0,0,0,0.1); }
.shadow-lg { box-shadow: 0 10px 15px -3px rgba(0,0,0,0.1); }
.opacity-75 { opacity: 0.75; } .opacity-90 { opacity: 0.9; }
.transition, .transition-colors { transition: color 150ms ease, background-color 150ms ease, border-color 150ms ease, opacity 150ms ease; }
.cursor-pointer { cursor: pointer; }
.relative { position: relative; } .absolute { position: absolute; } .fixed { position: fixed; } .sticky { position: sticky; } .inset-0 { inset: 0; } .top-0 { top: 0; } .z-10 { z-index: 10; } .z-20 { z-index: 20; }
.overflow-hidden { overflow: hidden; } .overflow-x-auto { overflow-x: auto; } .overflow-y-auto { overflow-y: auto; }
.whitespace-nowrap { white-space: nowrap; }
.object-cover { object-fit: cover; } .aspect-video { aspect-ratio: 16 / 9; }
@media (min-width: 640px) {
  .sm\\:flex { display: flex; }
  .sm\\:flex-row { flex-direction: row; }
  .sm\\:grid-cols-2 { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .sm\\:px-6 { padding-left: 1.5rem; padding-right: 1.5rem; }
}
@media (min-width: 768px) {
  .md\\:flex { display: flex; }
  .md\\:grid { display: grid; }
  .md\\:hidden { display: none; }
  .md\\:flex-row { flex-direction: row; }
  .md\\:grid-cols-2 { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .md\\:grid-cols-3 { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .md\\:grid-cols-4 { grid-template-columns: repeat(4, minmax(0, 1fr)); }
  .md\\:text-5xl { font-size: 3rem; line-height: 1.1; }
}
@media (min-width: 1024px) {
  .lg\\:flex { display: flex; }
  .lg\\:grid-cols-3 { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .lg\\:grid-cols-4 { grid-template-columns: repeat(4, minmax(0, 1fr)); }
  .lg\\:px-8 { padding-left: 2rem; padding-right: 2rem; }
}
`;

const PACKAGE_ROOT = fileURLToPath(new URL('..', import.meta.url));
const WORKSPACE_ROOT = path.resolve(PACKAGE_ROOT, '../..');

function escapeHtmlText(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function escapeInlineScript(script: string): string {
  return script
    .replaceAll('</script', '<\\/script')
    .replaceAll('<!--', '<\\!--');
}

function buildTsxPreviewHtmlShell(title: string, scriptTag: string): string {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtmlText(title)}</title>
  <style>${OFFLINE_UTILITY_CSS}</style>
</head>
<body>
  <div id="root"></div>
  ${scriptTag}
</body>
</html>`;
}

function collectNamedImports(source: string, packageName: string): string[] {
  const escaped = packageName.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
  const pattern = new RegExp(
    `import\\s*\\{([^}]*)\\}\\s*from\\s*['"]${escaped}['"]`,
    'gu'
  );
  const names = new Set<string>();
  for (const match of source.matchAll(pattern)) {
    const raw = match[1] ?? '';
    for (const part of raw.split(',')) {
      const cleaned = part.trim().replace(/^type\s+/u, '');
      const exported = cleaned.split(/\s+as\s+/u)[0]?.trim();
      if (exported && /^[A-Za-z_$][A-Za-z0-9_$]*$/u.test(exported)) {
        names.add(exported);
      }
    }
  }
  return [...names];
}

async function bundleTsxForPreview(
  instrumentedSource: string,
  sourcePath: string
): Promise<string> {
  const virtualUserId = 'virtual:prodivix-eval-user-app';
  const entrySource = `
import * as React from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import * as UserModule from '${virtualUserId}';

function resolveRootComponent(mod) {
  if (typeof mod.default === 'function') return mod.default;
  for (const key of Object.keys(mod)) {
    const value = mod[key];
    if (typeof value === 'function' && /^[A-Z]/.test(key)) {
      return value;
    }
  }
  return null;
}

const rootEl = document.getElementById('root');
if (rootEl) {
  const App = resolveRootComponent(UserModule);
  if (App) {
    const root = createRoot(rootEl);
    try {
      flushSync(() => {
        root.render(React.createElement(App));
      });
    } catch {
      root.render(React.createElement(App));
    }
  } else {
    rootEl.textContent = 'No React component export found in TSX source.';
  }
}
`;

  const stubIconsPlugin: esbuild.Plugin = {
    name: 'prodivix-eval-virtual-and-stubs',
    setup(build) {
      build.onResolve({ filter: /^virtual:prodivix-eval-user-app$/ }, () => ({
        path: virtualUserId,
        namespace: 'prodivix-virtual',
      }));

      build.onLoad({ filter: /.*/, namespace: 'prodivix-virtual' }, () => ({
        contents: instrumentedSource,
        loader: sourcePath.endsWith('.jsx') ? 'jsx' : 'tsx',
        resolveDir: PACKAGE_ROOT,
      }));

      build.onResolve({ filter: /^lucide-react$/ }, async (args) => {
        const data = args.pluginData as { skipIconStub?: boolean } | undefined;
        if (data?.skipIconStub) {
          return null;
        }
        const resolved = await build.resolve(args.path, {
          kind: args.kind,
          resolveDir: PACKAGE_ROOT,
          pluginData: { skipIconStub: true },
        });
        if (resolved.errors.length === 0 && resolved.path) {
          return { path: resolved.path };
        }
        return {
          path: args.path,
          namespace: 'prodivix-icon-stub',
        };
      });

      build.onLoad(
        { filter: /.*/, namespace: 'prodivix-icon-stub' },
        (args) => {
          const importedNames = collectNamedImports(
            instrumentedSource,
            args.path
          );
          const lines = [
            `import * as React from 'react';`,
            `function createStubIcon(name) {`,
            `  return function StubIcon(props) {`,
            `    const size = props && props.size ? props.size : 20;`,
            `    return React.createElement('svg', { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, 'aria-hidden': props && props['aria-label'] ? undefined : 'true', 'data-icon': name, ...props }, React.createElement('rect', { x: 4, y: 4, width: 16, height: 16, rx: 3 }));`,
            `  };`,
            `}`,
          ];
          for (const name of importedNames) {
            lines.push(
              `export const ${name} = createStubIcon(${JSON.stringify(name)});`
            );
          }
          lines.push(`export default createStubIcon('Icon');`);
          return {
            contents: lines.join('\n'),
            loader: 'js',
            resolveDir: PACKAGE_ROOT,
          };
        }
      );
    },
  };

  const result = await esbuild.build({
    stdin: {
      contents: entrySource,
      resolveDir: PACKAGE_ROOT,
      sourcefile: '__prodivix_eval_entry__.tsx',
      loader: 'tsx',
    },
    bundle: true,
    write: false,
    format: 'iife',
    platform: 'browser',
    target: ['es2022'],
    jsx: 'automatic',
    nodePaths: [
      path.resolve(PACKAGE_ROOT, 'node_modules'),
      path.resolve(WORKSPACE_ROOT, 'node_modules'),
    ],
    plugins: [stubIconsPlugin],
  });

  const output = result.outputFiles?.[0];
  if (!output) {
    throw new Error('esbuild did not produce a preview bundle for TSX target.');
  }
  return output.text;
}

function listenEphemeralServer(
  handler: http.RequestListener
): Promise<{ url: string; close: () => Promise<void> }> {
  return new Promise((resolve, reject) => {
    const server = http.createServer(handler);
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (!address || typeof address === 'string') {
        server.close(() =>
          reject(
            new Error('Failed to bind ephemeral HTTP server on 127.0.0.1.')
          )
        );
        return;
      }
      resolve({
        url: `http://127.0.0.1:${address.port}/`,
        close: () =>
          new Promise<void>((closeResolve) => {
            server.close(() => closeResolve());
          }),
      });
    });
  });
}

function tryLiftAndInstrument(
  source: string,
  framework: 'html' | 'react-tsx',
  sourcePath: string
): { pir?: PirDocument; instrumentedSource: string } {
  try {
    const pir = liftCodeToPir(source, { sourcePath, framework });
    const instrumentedSource = instrumentSourceWithPirIds(source, pir);
    return { pir, instrumentedSource };
  } catch {
    return { instrumentedSource: source };
  }
}

/**
 * Lifts a standalone React TSX/JSX source file to PIR, optionally instruments
 * it with `data-pir-id` attributes, bundles it completely offline with esbuild,
 * and returns a self-contained HTML preview document suitable for `<iframe srcDoc>`.
 */
export async function renderTsxPreviewHtml(
  source: string,
  options?: RenderTsxPreviewOptions
): Promise<RenderTsxPreviewResult> {
  const sourcePath = options?.sourcePath ?? 'App.tsx';
  const title = options?.title ?? 'Prodivix Preview';
  const instrumentPirIds = options?.instrumentPirIds ?? true;

  const pir = liftCodeToPir(source, { sourcePath, framework: 'react-tsx' });
  const instrumentedSource = instrumentPirIds
    ? instrumentSourceWithPirIds(source, pir)
    : source;

  const bundledJs = await bundleTsxForPreview(instrumentedSource, sourcePath);
  const html = buildTsxPreviewHtmlShell(
    title,
    `<script>${escapeInlineScript(bundledJs)}</script>`
  );

  return {
    html,
    pir,
    instrumentedSource,
  };
}

/**
 * Inspects `<dirPath>/index.html` for leading subpath asset prefixes (such as
 * Vite or GitHub Pages builds configured with `base: "/MyApp/"`) whose stripped
 * remainder exists as a file on disk inside `dirPath`.
 *
 * Returns a normalized prefix with a leading slash and no trailing slash
 * (e.g. `"/NameKura"`), or `null` when assets resolve directly from `/`.
 */
export function detectStaticBasePath(dirPath: string): string | null {
  const rootDir = path.resolve(dirPath);
  const indexPath = path.join(rootDir, 'index.html');
  let html: string;
  try {
    html = fsSync.readFileSync(indexPath, 'utf8');
  } catch {
    return null;
  }

  const attrPattern = /\b(?:src|href)\s*=\s*(?:"([^"]+)"|'([^']+)')/giu;
  const counts = new Map<string, number>();

  for (const match of html.matchAll(attrPattern)) {
    const rawUrl = (match[1] ?? match[2] ?? '').trim();
    if (!rawUrl.startsWith('/') || rawUrl.startsWith('//')) continue;

    const cleanPath = rawUrl.split(/[?#]/u)[0] ?? '';
    let decodedPath: string;
    try {
      decodedPath = decodeURIComponent(cleanPath);
    } catch {
      continue;
    }

    const segments = decodedPath.split('/').filter(Boolean);
    if (segments.length < 2) continue;

    // If the unstripped path already exists directly on disk, base is root "/".
    const directCandidate = path.resolve(rootDir, segments.join(path.sep));
    if (
      directCandidate.startsWith(`${rootDir}${path.sep}`) &&
      fsSync.existsSync(directCandidate)
    ) {
      continue;
    }

    const maxPrefixDepth = Math.min(2, segments.length - 1);
    for (let depth = 1; depth <= maxPrefixDepth; depth += 1) {
      const remainder = segments.slice(depth).join(path.sep);
      const strippedCandidate = path.resolve(rootDir, remainder);
      if (!strippedCandidate.startsWith(`${rootDir}${path.sep}`)) {
        continue;
      }
      try {
        if (fsSync.statSync(strippedCandidate).isFile()) {
          const prefix = `/${segments.slice(0, depth).join('/')}`;
          counts.set(prefix, (counts.get(prefix) ?? 0) + 1);
          break;
        }
      } catch {
        // Not present at this depth; try next depth.
      }
    }
  }

  let bestPrefix: string | null = null;
  let bestCount = 0;
  for (const [prefix, count] of counts.entries()) {
    if (
      count > bestCount ||
      (count === bestCount &&
        bestPrefix !== null &&
        compareUnicodeCodePoints(prefix, bestPrefix) < 0)
    ) {
      bestPrefix = prefix;
      bestCount = count;
    }
  }
  return bestPrefix;
}

/**
 * Starts a read-only loopback static HTTP server (`127.0.0.1:0`) for a built
 * static directory. When `index.html` references subpath assets (e.g. Vite
 * `base: "/NameKura/"`), mounts directly at `http://127.0.0.1:<port>/NameKura/`
 * and redirects `/` -> `/NameKura/` cleanly with zero HTML rewriting so JS
 * dynamic imports and `import.meta.env.BASE_URL` behave identically to production.
 */
export async function startStaticDirectoryServer(
  dirPath: string
): Promise<StaticDirectoryServerHandle> {
  const rootDir = path.resolve(dirPath);
  const detectedPrefix = detectStaticBasePath(rootDir);
  const basePath = detectedPrefix ? `${detectedPrefix}/` : '/';

  const started = await listenEphemeralServer((req, res) => {
    void (async () => {
      try {
        const parsed = new URL(req.url ?? '/', 'http://127.0.0.1');
        let decodedPath = decodeURIComponent(parsed.pathname);

        if (detectedPrefix) {
          if (decodedPath === '/' || decodedPath === detectedPrefix) {
            res.writeHead(302, { Location: basePath });
            res.end();
            return;
          }
          if (decodedPath.startsWith(basePath)) {
            decodedPath = `/${decodedPath.slice(basePath.length)}`;
          }
        }

        if (decodedPath === '/') {
          decodedPath = '/index.html';
        }

        const candidate = path.resolve(rootDir, `.${decodedPath}`);
        if (
          candidate !== rootDir &&
          !candidate.startsWith(`${rootDir}${path.sep}`)
        ) {
          res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end('Forbidden');
          return;
        }

        let targetFile = candidate;
        try {
          const stat = await fs.stat(targetFile);
          if (stat.isDirectory()) {
            targetFile = path.join(targetFile, 'index.html');
          }
        } catch {
          if (decodedPath === '/favicon.ico') {
            res.writeHead(204);
            res.end();
            return;
          }
          res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end('Not Found');
          return;
        }

        const ext = path.extname(targetFile).toLowerCase();
        const contentType = MIME_TYPES[ext] ?? 'application/octet-stream';
        const data = await fs.readFile(targetFile);
        res.writeHead(200, {
          'Content-Type': contentType,
          'Cache-Control': 'no-store',
        });
        res.end(data);
      } catch {
        res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Internal Server Error');
      }
    })();
  });

  const entryUrl = new URL(basePath, started.url).href;
  return {
    url: entryUrl,
    basePath,
    close: started.close,
  };
}

/**
 * Starts an ephemeral 127.0.0.1 HTTP server for HTML, TSX, or static directory
 * evaluation targets, or passes through an existing HTTP(S) URL.
 */
export async function startTargetServer(
  target: EvalTarget
): Promise<RunningEvalTarget> {
  if (target.kind === 'url') {
    return {
      url: target.url,
      close: async () => undefined,
    };
  }

  if (target.kind === 'html') {
    const { pir, instrumentedSource } = tryLiftAndInstrument(
      target.html,
      'html',
      target.sourcePath ?? 'index.html'
    );

    const started = await listenEphemeralServer((req, res) => {
      const pathname = new URL(req.url ?? '/', 'http://127.0.0.1').pathname;
      if (pathname === '/favicon.ico') {
        res.writeHead(204);
        res.end();
        return;
      }
      if (pathname === '/' || pathname === '/index.html') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(instrumentedSource);
        return;
      }
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not Found');
    });

    return {
      url: started.url,
      ...(pir ? { pir } : {}),
      close: started.close,
    };
  }

  if (target.kind === 'tsx') {
    const sourcePath = target.sourcePath ?? 'App.tsx';
    const { pir, instrumentedSource } = tryLiftAndInstrument(
      target.source,
      'react-tsx',
      sourcePath
    );
    const bundledJs = await bundleTsxForPreview(instrumentedSource, sourcePath);
    const htmlShell = buildTsxPreviewHtmlShell(
      target.title ?? 'Prodivix Preview',
      '<script src="/app.js"></script>'
    );

    const started = await listenEphemeralServer((req, res) => {
      const pathname = new URL(req.url ?? '/', 'http://127.0.0.1').pathname;
      if (pathname === '/favicon.ico') {
        res.writeHead(204);
        res.end();
        return;
      }
      if (pathname === '/app.js') {
        res.writeHead(200, {
          'Content-Type': 'text/javascript; charset=utf-8',
        });
        res.end(bundledJs);
        return;
      }
      if (pathname === '/' || pathname === '/index.html') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(htmlShell);
        return;
      }
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not Found');
    });

    return {
      url: started.url,
      ...(pir ? { pir } : {}),
      close: started.close,
    };
  }

  // Static directory target — delegate to the single static server owner.
  const staticHandle = await startStaticDirectoryServer(target.dirPath);
  return {
    url: staticHandle.url,
    close: staticHandle.close,
  };
}
