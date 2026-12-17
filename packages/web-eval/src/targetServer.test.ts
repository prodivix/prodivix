import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { launchChromiumBrowser } from './browserProbe.js';
import { evaluateWebsite } from './evaluateWebsite.js';
import {
  detectStaticBasePath,
  renderTsxPreviewHtml,
  startStaticDirectoryServer,
} from './targetServer.js';

const SAMPLE_TSX = `import React, { useState } from 'react';
import { Sparkles } from 'lucide-react';

export default function NotesWidget() {
  const [count, setCount] = useState(0);
  const hint = 'Safe </script> literal';

  return (
    <main className="max-w-2xl mx-auto p-6 space-y-4 bg-white text-gray-900">
      <h1 className="text-3xl font-bold tracking-tight">Quick Notes</h1>
      <p className="text-gray-600">{hint}</p>
      <button
        type="button"
        onClick={() => setCount((n) => n + 1)}
        className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-gray-900 text-white cursor-pointer"
      >
        <Sparkles size={16} />
        Add Note ({count})
      </button>
    </main>
  );
}
`;

describe('renderTsxPreviewHtml', () => {
  it('returns self-contained HTML, lifted PIR, and data-pir-id instrumented source with safe inline script escaping', async () => {
    const result = await renderTsxPreviewHtml(SAMPLE_TSX, {
      sourcePath: 'NotesWidget.tsx',
      title: 'Notes Preview',
    });

    expect(result.pir.framework).toBe('react-tsx');
    expect(result.pir.stats.elementCount).toBeGreaterThanOrEqual(4);
    expect(result.instrumentedSource).toContain('data-pir-id=');
    expect(result.html).toContain('<!doctype html>');
    expect(result.html).toContain('<title>Notes Preview</title>');
    expect(result.html).toContain('<div id="root"></div>');
    expect(result.html).toContain('</body>');
    expect(result.html).not.toContain('Safe </script> literal');

    const uninstrumented = await renderTsxPreviewHtml(SAMPLE_TSX, {
      sourcePath: 'NotesWidget.tsx',
      instrumentPirIds: false,
    });
    expect(uninstrumented.instrumentedSource).not.toContain('data-pir-id=');
  });

  it('mounts cleanly inside an offline srcDoc page preserving data-pir-id attributes and React interactivity', async () => {
    const result = await renderTsxPreviewHtml(SAMPLE_TSX, {
      sourcePath: 'NotesWidget.tsx',
      title: 'Notes Live',
    });

    const browser = await launchChromiumBrowser();
    try {
      const context = await browser.newContext({
        viewport: { width: 1024, height: 768 },
      });
      const page = await context.newPage();
      const pageErrors: string[] = [];
      page.on('pageerror', (err) => pageErrors.push(err.message));

      await page.setContent(result.html, { waitUntil: 'load' });

      expect(pageErrors).toHaveLength(0);

      const domCheck = await page.evaluate(() => {
        const heading = document.querySelector('h1');
        const button = document.querySelector('button');
        const icon = document.querySelector('svg[data-icon="Sparkles"]');
        return {
          headingText: heading?.textContent?.trim() ?? '',
          headingPirId: heading?.getAttribute('data-pir-id') ?? '',
          buttonText: button?.textContent?.trim() ?? '',
          buttonPirId: button?.getAttribute('data-pir-id') ?? '',
          hasIcon: icon !== null,
        };
      });

      expect(domCheck.headingText).toBe('Quick Notes');
      expect(domCheck.headingPirId).toBeTruthy();
      expect(domCheck.buttonText).toContain('Add Note (0)');
      expect(domCheck.buttonPirId).toBeTruthy();
      expect(domCheck.hasIcon).toBe(true);
      expect(result.pir.nodes[domCheck.buttonPirId]).toBeDefined();

      await page.locator('button').click();
      const updatedText = await page.locator('button').textContent();
      expect(updatedText).toContain('Add Note (1)');
    } finally {
      await browser.close();
    }
  });
});

describe('detectStaticBasePath and subpath directory serving', () => {
  it('detects Vite subpath base "/MyApp" and evaluates the built directory with zero 404s', async () => {
    const tempDir = await fs.mkdtemp(
      path.join(os.tmpdir(), 'prodivix-subpath-dist-')
    );
    try {
      await fs.mkdir(path.join(tempDir, 'assets'), { recursive: true });
      await fs.writeFile(
        path.join(tempDir, 'index.html'),
        `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>MyApp Subpath Build</title>
  <link rel="stylesheet" href="/MyApp/assets/app.css" />
</head>
<body>
  <div id="root"></div>
  <script type="module" src="/MyApp/assets/app.js"></script>
</body>
</html>`,
        'utf8'
      );
      await fs.writeFile(
        path.join(tempDir, 'assets', 'app.css'),
        `body { margin: 0; font-family: system-ui, sans-serif; color: #111827; background: #ffffff; }
main { max-width: 720px; margin: 40px auto; padding: 24px; }
button { background: #111827; color: #ffffff; padding: 10px 16px; border: none; border-radius: 6px; min-height: 40px; cursor: pointer; }`,
        'utf8'
      );
      await fs.writeFile(
        path.join(tempDir, 'assets', 'app.js'),
        `const root = document.getElementById('root');
if (root) {
  root.innerHTML = '<main><h1>MyApp Workspace</h1><p>Loaded cleanly from subpath base.</p><button id="action-btn" type="button">Ping</button><p id="status"></p></main>';
  document.getElementById('action-btn')?.addEventListener('click', () => {
    const status = document.getElementById('status');
    if (status) status.textContent = 'Mounted at ' + window.location.pathname;
  });
}`,
        'utf8'
      );

      expect(detectStaticBasePath(tempDir)).toBe('/MyApp');

      const handle = await startStaticDirectoryServer(tempDir);
      try {
        expect(handle.basePath).toBe('/MyApp/');
        expect(handle.url.endsWith('/MyApp/')).toBe(true);

        const origin = new URL(handle.url).origin;
        const rootRedirect = await fetch(`${origin}/`, { redirect: 'manual' });
        expect(rootRedirect.status).toBe(302);
        expect(rootRedirect.headers.get('location')).toBe('/MyApp/');

        const subPage = await fetch(handle.url);
        expect(subPage.status).toBe(200);
        const rawHtml = await subPage.text();
        // Verify zero HTML string rewriting: original subpath asset URL is preserved verbatim.
        expect(rawHtml).toContain('src="/MyApp/assets/app.js"');
      } finally {
        await handle.close();
      }

      const report = await evaluateWebsite({
        prompt: 'Build a simple MyApp workspace page with a Ping button',
        target: { kind: 'directory', dirPath: tempDir },
        viewports: [{ name: 'desktop', width: 1280, height: 800 }],
        includeScreenshots: false,
      });

      expect(report.runtime.blankRender).toBe(false);
      expect(report.runtime.failedRequests).toHaveLength(0);
      expect(report.runtime.consoleErrors).toHaveLength(0);
      expect(report.runtime.pageErrors).toHaveLength(0);
      expect(report.runtime.score).toBe(100);
      expect(report.markedElements.length).toBeGreaterThanOrEqual(2);
      expect(report.overallScore).toBeGreaterThanOrEqual(85);
    } finally {
      await fs.rm(tempDir, { recursive: true, force: true });
    }
  });

  it('returns null when assets already resolve directly from root "/"', async () => {
    const tempDir = await fs.mkdtemp(
      path.join(os.tmpdir(), 'prodivix-root-dist-')
    );
    try {
      await fs.mkdir(path.join(tempDir, 'assets'), { recursive: true });
      await fs.writeFile(
        path.join(tempDir, 'index.html'),
        '<!doctype html><html><head><script src="/assets/main.js"></script></head><body></body></html>',
        'utf8'
      );
      await fs.writeFile(
        path.join(tempDir, 'assets', 'main.js'),
        'console.log("ok");',
        'utf8'
      );
      expect(detectStaticBasePath(tempDir)).toBeNull();
    } finally {
      await fs.rm(tempDir, { recursive: true, force: true });
    }
  });
});
