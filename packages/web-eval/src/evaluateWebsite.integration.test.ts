import { describe, expect, it } from 'vitest';
import { evaluateWebsite } from './evaluateWebsite.js';
import { renderHtmlReport } from './htmlReport.js';

const CLEAN_DOCS_HTML = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>PulseDocs — Minimalist API Documentation</title>
  <style>
    * { box-sizing: border-box; }
    body { margin: 0; font-family: system-ui, sans-serif; color: #111827; background: #ffffff; line-height: 1.6; }
    body.dark { color: #f9fafb; background: #111827; }
    header { display: flex; align-items: center; justify-content: space-between; padding: 16px 24px; border-bottom: 1px solid #d1d5db; }
    nav { display: flex; gap: 16px; align-items: center; }
    a { color: #1d4ed8; text-decoration: underline; padding: 6px 8px; display: inline-block; }
    body.dark a { color: #93c5fd; }
    button { background: #111827; color: #ffffff; border: 1px solid #111827; border-radius: 6px; padding: 10px 16px; cursor: pointer; min-height: 40px; }
    body.dark button { background: #f9fafb; color: #111827; }
    :focus-visible { outline: 3px solid #2563eb; outline-offset: 2px; }
    main { max-width: 860px; margin: 0 auto; padding: 48px 24px; }
    h1 { font-size: 36px; margin: 0 0 16px; }
    h2 { font-size: 24px; margin: 32px 0 12px; }
    footer { padding: 24px; text-align: center; border-top: 1px solid #e5e7eb; color: #374151; }
    body.dark footer { color: #d1d5db; }
  </style>
</head>
<body>
  <header>
    <nav aria-label="Primary navigation">
      <a href="#quickstart">Quickstart</a>
      <a href="#endpoints">Endpoints</a>
    </nav>
    <button id="theme-btn" type="button">Switch Theme</button>
  </header>
  <main>
    <section id="quickstart">
      <h1>PulseDocs API Reference</h1>
      <p>Fast, predictable REST endpoints for event telemetry.</p>
      <button id="copy-curl" type="button">Copy Quickstart Command</button>
      <p id="copy-status" aria-live="polite"></p>
    </section>
    <section id="endpoints">
      <h2>Core Endpoints</h2>
      <p>Send JSON payloads to <code>/v1/events</code> with a bearer token.</p>
    </section>
  </main>
  <footer>PulseDocs Documentation</footer>
  <script>
    document.getElementById('theme-btn').addEventListener('click', function () {
      document.body.classList.toggle('dark');
    });
    document.getElementById('copy-curl').addEventListener('click', function () {
      document.getElementById('copy-status').textContent = 'Copied curl snippet.';
    });
  </script>
</body>
</html>`;

const BLOATED_SLOP_HTML = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>PulseDocs AI</title>
  <style>
    body { margin: 0; font-family: system-ui, sans-serif; background: #ffffff; color: #111827; }
    .low-contrast { color: #cccccc; background: #ffffff; }
    .overflow-box { width: 1700px; padding: 12px; background: #f3f4f6; }
    .badge { display: inline-block; padding: 4px 10px; background: #e0e7ff; color: #3730a3; border-radius: 999px; font-size: 12px; }
    .overlap-stage { position: relative; height: 100px; margin: 16px; }
    .overlap-a { position: absolute; left: 20px; top: 10px; width: 160px; height: 48px; }
    .overlap-b { position: absolute; left: 70px; top: 18px; width: 160px; height: 48px; }
    .tiny-btn { width: 14px; height: 14px; padding: 0; font-size: 8px; }
  </style>
</head>
<body>
  <header>
    <nav>
      <a href="#">Features</a>
      <a href="#">Pricing</a>
      <a href="javascript:void(0)">Login</a>
    </nav>
  </header>
  <div>
    <span class="badge">AI-Powered</span>
    <h1>PulseDocs API</h1>
    <p class="low-contrast">Barely readable subtitle text with terrible contrast.</p>
    <img src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='80' height='40'%3E%3Crect width='80' height='40' fill='%232563eb'/%3E%3C/svg%3E" width="80" height="40" />
    <div class="overlap-stage">
      <button class="overlap-a" type="button">Dead CTA One</button>
      <button class="overlap-b" type="button">Dead CTA Two</button>
    </div>
    <button class="tiny-btn" type="button">x</button>
    <section id="stats">
      <h3>50k+ Users · 99.9% Uptime</h3>
      <p>Trusted by leading companies worldwide.</p>
    </section>
    <section id="testimonials">
      <h2>What our customers say</h2>
      <p>Sarah Johnson, CEO of Acme: 5/5 love using this platform!</p>
    </section>
    <section id="newsletter">
      <h2>Subscribe to our newsletter</h2>
      <input type="email" placeholder="Enter your email" />
      <button id="dead-subscribe" type="button">Subscribe</button>
    </section>
    <div class="overflow-box">Wide overflowing strip breaking desktop and mobile layouts</div>
  </div>
</body>
</html>`;

const BEFORE_EDIT_HTML = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Edit Locality Fixture</title>
  <style>
    body { margin: 0; font-family: system-ui, sans-serif; color: #111827; background: #ffffff; }
    #primary-nav { display: flex; gap: 20px; padding: 16px 24px; background: #f8fafc; border-bottom: 1px solid #e2e8f0; }
    main { max-width: 720px; margin: 40px auto; padding: 0 24px; }
    #hero-cta { padding: 12px 20px; background: #111827; color: #ffffff; border: none; border-radius: 6px; cursor: pointer; }
  </style>
</head>
<body>
  <header>
    <nav id="primary-nav" aria-label="Primary navigation">
      <a href="#intro">Overview</a>
      <a href="#intro">Docs</a>
    </nav>
  </header>
  <main id="intro">
    <h1>Build faster interfaces</h1>
    <p>Focused workspace for clean web components.</p>
    <button id="hero-cta" type="button" onclick="this.setAttribute('data-clicked','1')">Get Started</button>
  </main>
</body>
</html>`;

const AFTER_EDIT_REGRESSION_HTML = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Edit Locality Fixture</title>
  <style>
    body { margin: 0; font-family: system-ui, sans-serif; color: #111827; background: #ffffff; }
    #primary-nav { display: flex; gap: 20px; padding: 16px 24px; margin-left: 72px; margin-top: 44px; background: #f8fafc; border-bottom: 1px solid #e2e8f0; }
    main { max-width: 720px; margin: 40px auto; padding: 0 24px; }
    #hero-cta { padding: 12px 20px; background: #111827; color: #ffffff; border: none; border-radius: 6px; cursor: pointer; }
  </style>
</head>
<body>
  <header>
    <nav id="primary-nav" aria-label="Primary navigation">
      <a href="#intro">Overview</a>
      <a href="#intro">Docs</a>
    </nav>
  </header>
  <main id="intro">
    <h1>Build faster interfaces</h1>
    <p>Focused workspace for clean web components.</p>
    <button id="hero-cta" type="button" onclick="this.setAttribute('data-clicked','1')">Start Free</button>
  </main>
</body>
</html>`;

const SAMPLE_REACT_TSX = `import React, { useState } from 'react';
import { ArrowRight } from 'lucide-react';

export default function CounterLanding() {
  const [count, setCount] = useState(0);

  return (
    <div className="min-h-screen bg-white text-gray-900">
      <header className="border-b border-gray-200 px-6 py-4 flex items-center justify-between">
        <nav aria-label="Main navigation" className="flex items-center gap-4">
          <a href="#counter" className="inline-block px-3 py-2 text-blue-600 font-medium">Counter</a>
        </nav>
      </header>
      <main id="counter" className="max-w-3xl mx-auto px-6 py-12 space-y-6">
        <h1 className="text-4xl font-bold tracking-tight">Interactive Counter App</h1>
        <p className="text-gray-700">Current total: {count}</p>
        <button
          type="button"
          onClick={() => setCount((c) => c + 1)}
          className="inline-flex items-center gap-2 px-5 py-3 rounded-lg bg-gray-900 text-white font-medium cursor-pointer"
        >
          Increment Counter
          <ArrowRight size={16} />
        </button>
      </main>
    </div>
  );
}
`;

describe('evaluateWebsite Playwright integration', () => {
  it('scores a clean accessible website highly vs a bloated AI-slop page', async () => {
    const cleanPrompt =
      'Build a minimalist developer API documentation page with quickstart and endpoints sections plus a theme toggle and copy button.';

    const cleanReport = await evaluateWebsite({
      prompt: cleanPrompt,
      target: { kind: 'html', html: CLEAN_DOCS_HTML, sourcePath: 'clean.html' },
      includeScreenshots: true,
    });

    expect(cleanReport.version).toBe(1);
    expect(cleanReport.runtime.score).toBe(100);
    expect(cleanReport.wcag.axeViolations).toHaveLength(0);
    expect(cleanReport.wcag.level).toBe('pass');
    expect(cleanReport.bloat.deadControlRatio).toBe(0);
    expect(cleanReport.bloat.score).toBeGreaterThanOrEqual(85);
    expect(cleanReport.layout.overlapCount).toBe(0);
    expect(cleanReport.overallScore).toBeGreaterThanOrEqual(85);
    expect(cleanReport.pir).toBeDefined();
    expect(cleanReport.screenshots.desktopCleanBase64).toBeTruthy();
    expect(cleanReport.screenshots.desktopSomBase64).toBeTruthy();
    expect(cleanReport.screenshots.mobileCleanBase64).toBeTruthy();
    expect(cleanReport.screenshots.mobileSomBase64).toBeTruthy();

    const htmlOut = renderHtmlReport(cleanReport);
    expect(htmlOut).toContain('Evaluation Report');
    expect(htmlOut).toContain(
      cleanReport.screenshots.desktopSomBase64!.slice(0, 24)
    );

    const slopReport = await evaluateWebsite({
      prompt: cleanPrompt,
      target: {
        kind: 'html',
        html: BLOATED_SLOP_HTML,
        sourcePath: 'slop.html',
      },
      includeScreenshots: false,
    });

    // Real axe-core catches color-contrast & missing alt violations.
    expect(slopReport.wcag.axeViolations.length).toBeGreaterThan(0);
    const axeIds = slopReport.wcag.axeViolations.map((v) => v.id);
    expect(axeIds).toContain('color-contrast');
    expect(axeIds).toContain('image-alt');
    expect(
      slopReport.wcag.keyboardAudit.skippedHeadingLevels.length
    ).toBeGreaterThan(0);
    expect(
      slopReport.wcag.keyboardAudit.undersizedTouchTargets.length
    ).toBeGreaterThan(0);

    // Real click probe catches dead href="#" links & dead buttons.
    expect(slopReport.bloat.deadControlRatio).toBeGreaterThan(0.5);
    expect(slopReport.bloat.bloatElementRatio).toBeGreaterThan(0.3);
    expect(slopReport.bloat.bloatAreaRatio).toBeGreaterThan(0.05);
    expect(slopReport.bloat.score).toBeLessThan(cleanReport.bloat.score - 25);

    // Real layout checks catch overflow + overlapping peer buttons.
    expect(
      slopReport.layout.overflowCheck.some((o) => o.hasHorizontalOverflow)
    ).toBe(true);
    expect(slopReport.layout.overlapCount).toBeGreaterThan(0);

    expect(slopReport.overallScore).toBeLessThan(cleanReport.overallScore - 25);
    expect(slopReport.repairIssues.length).toBeGreaterThan(3);
    expect(slopReport.repairIssues.some((i) => i.category === 'wcag')).toBe(
      true
    );
    expect(slopReport.repairIssues.some((i) => i.category === 'bloat')).toBe(
      true
    );
    expect(slopReport.repairIssues.some((i) => i.category === 'layout')).toBe(
      true
    );
  });

  it('detects unintended nav shift during a before-vs-after edit evaluation', async () => {
    const report = await evaluateWebsite({
      prompt: 'Minimalist interface landing page',
      editPrompt: 'Change the hero button text to Start Free',
      beforeTarget: {
        kind: 'html',
        html: BEFORE_EDIT_HTML,
        sourcePath: 'before.html',
      },
      target: {
        kind: 'html',
        html: AFTER_EDIT_REGRESSION_HTML,
        sourcePath: 'after.html',
      },
      viewports: [{ name: 'desktop', width: 1440, height: 900 }],
      includeScreenshots: true,
    });

    expect(report.layout.editLocality).toBeDefined();
    expect(report.layout.editLocality!.editLocalityScore).toBeLessThan(90);
    expect(report.screenshots.editDiffBase64).toBeTruthy();

    const navShift = report.layout.editLocality!.diffs.find(
      (d) =>
        d.status === 'moved' && Math.abs(d.dx) >= 60 && Math.abs(d.dy) >= 35
    );
    expect(navShift).toBeDefined();
    expect(
      report.layout.editLocality!.violations.some(
        (v) => !v.expectedByEdit && Math.abs(v.dx) >= 60
      )
    ).toBe(true);
  });

  it('bundles and evaluates a standalone React TSX component completely offline', async () => {
    const report = await evaluateWebsite({
      prompt: 'Build an interactive counter app with an increment button',
      target: {
        kind: 'tsx',
        source: SAMPLE_REACT_TSX,
        sourcePath: 'CounterLanding.tsx',
        title: 'Counter App',
      },
      viewports: [{ name: 'desktop', width: 1280, height: 800 }],
      includeScreenshots: true,
    });

    expect(report.runtime.pageErrors).toHaveLength(0);
    expect(report.runtime.consoleErrors).toHaveLength(0);
    expect(report.pir).toBeDefined();
    expect(report.pir?.framework).toBe('react-tsx');

    const incrementBtn = report.markedElements.find(
      (el) => el.tag === 'button' && el.text.includes('Increment Counter')
    );
    expect(incrementBtn).toBeDefined();
    expect(incrementBtn?.pirNodeId).toBeTruthy();
    expect(incrementBtn?.interactiveProbe?.tested).toBe(true);
    expect(incrementBtn?.interactiveProbe?.effectObserved).toBe(true);
    expect(report.wcag.axeViolations).toHaveLength(0);
    expect(report.bloat.deadControlRatio).toBe(0);
    expect(report.overallScore).toBeGreaterThanOrEqual(85);
  });

  it('caps a blank unmounted SPA with 404 JS to Grade F (<= 25) and flags blankRender', async () => {
    const blankSpaHtml = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Broken SPA</title>
  <script type="module" src="/missing-bundle.js"></script>
</head>
<body>
  <div id="root"></div>
</body>
</html>`;

    const report = await evaluateWebsite({
      prompt: 'Build an interactive dashboard app',
      target: {
        kind: 'html',
        html: blankSpaHtml,
        sourcePath: 'broken.html',
      },
      viewports: [{ name: 'desktop', width: 1280, height: 800 }],
      includeScreenshots: false,
    });

    expect(report.runtime.blankRender).toBe(true);
    expect(report.runtime.visibleTextLength).toBe(0);
    expect(report.runtime.failedRequests.length).toBeGreaterThan(0);
    expect(report.runtime.score).toBeLessThanOrEqual(20);
    expect(report.wcag.score).toBe(0);
    expect(report.wcag.level).toBe('fail');
    expect(report.bloat.score).toBe(0);
    expect(report.layout.score).toBe(0);
    expect(report.overallScore).toBeLessThanOrEqual(25);
    expect(report.grade).toBe('F');
    expect(
      report.repairIssues.some(
        (issue) =>
          issue.category === 'runtime' &&
          issue.severity === 'critical' &&
          issue.summary.toLowerCase().includes('blank')
      )
    ).toBe(true);
  });
});
