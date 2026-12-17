import { describe, expect, it } from 'vitest';
import { renderHtmlReport } from './htmlReport.js';
import type { WebEvalReport } from './types.js';

describe('renderHtmlReport', () => {
  it('renders a standalone monochrome HTML report and safely escapes untrusted strings', () => {
    const sampleReport: WebEvalReport = {
      version: 1,
      evaluatedAt: '2026-12-17T04:00:00.000Z',
      prompt: 'Build docs <script>alert("xss")</script>',
      editPrompt: 'Rename CTA <b>Start</b>',
      overallScore: 84,
      grade: 'B',
      wcag: {
        score: 92,
        level: 'pass',
        axeViolations: [],
        keyboardAudit: {
          tabStepsTested: 5,
          focusVisibleRatio: 1,
          trapped: false,
          skippedHeadingLevels: [],
          undersizedTouchTargets: [],
        },
        semanticFindings: [],
      },
      bloat: {
        score: 76,
        bloatElementRatio: 0.25,
        bloatAreaRatio: 0.12,
        deadControlRatio: 0.2,
        metaCopyCount: 1,
        metaCopyAreaRatio: 0.015,
        judgedBy: 'heuristic',
        items: [
          {
            markId: 'M1',
            selector: '.badge',
            label: '<img src=x onerror=alert(1)>',
            bbox: { x: 10, y: 10, width: 100, height: 24 },
            areaRatio: 0.002,
            classification: 'unrequested-bloat',
            reason: 'Unrequested badge',
            suggestedAction: 'remove',
          },
          {
            markId: 'M2',
            selector: '.eyebrow',
            label: 'LOCAL-FIRST · ZERO BACKEND',
            bbox: { x: 10, y: 40, width: 220, height: 20 },
            areaRatio: 0.015,
            classification: 'meta-copy',
            metaCopyKind: 'prompt-leakage',
            ruleRef: 'points/no-prompt-leakage',
            reason: 'Leaks prompt constraints into UI copy.',
            suggestedAction: 'remove',
          },
        ],
      },
      layout: {
        score: 80,
        judgedBy: 'heuristic',
        overflowCheck: [
          { viewport: 'desktop', hasHorizontalOverflow: false, overflowPx: 0 },
          { viewport: 'mobile', hasHorizontalOverflow: false, overflowPx: 0 },
        ],
        overlapCount: 0,
        interactionJumps: [],
        editLocality: {
          editPrompt: 'Rename CTA <b>Start</b>',
          editLocalityScore: 75,
          diffs: [
            {
              key: 'n_nav',
              beforeMarkId: 'M1',
              afterMarkId: 'M1',
              label: 'Primary Nav',
              status: 'moved',
              dx: 64,
              dy: 40,
              dw: 0,
              dh: 0,
              shiftMagnitude: 75.5,
            },
          ],
          violations: [
            {
              markId: 'M1',
              label: 'Primary Nav',
              expectedByEdit: false,
              severity: 'critical',
              reason: 'Navbar shifted outside edit scope.',
              dx: 64,
              dy: 40,
            },
          ],
        },
        staticViolations: [],
      },
      runtime: {
        score: 100,
        consoleErrors: [],
        pageErrors: [],
        failedRequests: [],
        brokenImages: 0,
      },
      markedElements: [],
      screenshots: {
        desktopCleanBase64: 'CLEAN_PNG_B64',
        desktopSomBase64: 'SOM_PNG_B64',
        editDiffBase64: 'DIFF_PNG_B64',
      },
      repairIssues: [
        {
          category: 'bloat',
          severity: 'moderate',
          summary: 'Remove <script>bad()</script> badge',
          selector: '.badge',
          suggestedAction: 'Delete badge',
        },
      ],
    };

    const html = renderHtmlReport(sampleReport);

    expect(html).toContain('<!doctype html>');
    expect(html).toContain('prefers-color-scheme: dark');
    expect(html).toContain('Grade B (84/100)');
    expect(html).toContain('data:image/png;base64,CLEAN_PNG_B64');
    expect(html).toContain('data:image/png;base64,SOM_PNG_B64');
    expect(html).toContain('data:image/png;base64,DIFF_PNG_B64');
    expect(html).toContain('Edit Locality &amp; Spatial Diff');
    expect(html).toContain('Meta-copy: 1 (1.5%)');
    expect(html).toContain('prompt-leakage');
    expect(html).toContain('points/no-prompt-leakage');

    // XSS payloads must be escaped, never rendered raw.
    expect(html).not.toContain('<script>alert("xss")</script>');
    expect(html).not.toContain('<img src=x onerror=alert(1)>');
    expect(html).not.toContain('<script>bad()</script>');
    expect(html).toContain(
      '&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;'
    );
  });
});
