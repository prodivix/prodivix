import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { LlmClient, LlmMessage, LlmResponse } from '@prodivix/ai';
import { judgeBloat } from './judges/bloatJudge.js';
import { judgeLayout } from './judges/layoutJudge.js';
import { formatRubricPackForPrompt, loadRubricPack } from './rubricPack.js';
import type { MarkedElement, ViewportProbeSnapshot } from './types.js';

function createCaptureClient(payload: unknown): {
  client: LlmClient;
  prompts: string[];
} {
  const prompts: string[] = [];
  const client: LlmClient = {
    config: { provider: 'mock', model: 'mock-rubric-vlm' },
    async complete(request) {
      const msg = request.messages[1]?.content;
      prompts.push(
        Array.isArray(msg)
          ? msg
              .filter((p) => p.type === 'text')
              .map((p) => p.text)
              .join('\n')
          : String(msg ?? '')
      );
      const response: LlmResponse = {
        text: JSON.stringify(payload),
        model: 'mock-rubric-vlm',
        provider: 'mock',
        usage: { inputTokens: 80, outputTokens: 40, totalTokens: 120 },
        latencyMs: 2,
      };
      return response;
    },
    async completeJson<T>(request: {
      messages: LlmMessage[];
      validate?: (value: unknown) => value is T;
    }) {
      const msg = request.messages[1]?.content;
      prompts.push(
        Array.isArray(msg)
          ? msg
              .filter((p) => p.type === 'text')
              .map((p) => p.text)
              .join('\n')
          : String(msg ?? '')
      );
      if (request.validate && !request.validate(payload)) {
        throw new Error('Validation failed');
      }
      const response: LlmResponse = {
        text: JSON.stringify(payload),
        model: 'mock-rubric-vlm',
        provider: 'mock',
        usage: { inputTokens: 80, outputTokens: 40, totalTokens: 120 },
        latencyMs: 2,
      };
      return { data: payload as T, response };
    },
  };
  return { client, prompts };
}

describe('loadRubricPack', () => {
  it('loads points/*.md and examples/*.md deterministically and injects bounded rubric into VLM judges', async () => {
    const tempRoot = await fs.mkdtemp(
      path.join(os.tmpdir(), 'prodivix-rubric-pack-')
    );
    try {
      await fs.mkdir(path.join(tempRoot, 'points'), { recursive: true });
      await fs.mkdir(path.join(tempRoot, 'examples'), { recursive: true });

      await fs.writeFile(
        path.join(tempRoot, 'README.md'),
        '# Ignored Readme When Subdirs Exist\nOverview text.\n',
        'utf8'
      );
      await fs.writeFile(
        path.join(tempRoot, 'points', 'no-prompt-leakage.md'),
        [
          '# Avoid Prompt & Tech Leakage',
          'Never print build constraints or stack buzzwords in user-facing UI.',
          '- Flag eyebrow badges like "Local-First · Zero Backend".',
          '- Flag footers mentioning React 19 or Tailwind CSS.',
        ].join('\n'),
        'utf8'
      );
      await fs.writeFile(
        path.join(tempRoot, 'points', 'above-the-fold-cta.md'),
        [
          '# Keep Primary CTA Visible',
          'The main action should remain immediately discoverable without awkward scrolling.',
          '- Avoid burying the primary CTA below fake marketing blocks.',
        ].join('\n'),
        'utf8'
      );
      await fs.writeFile(
        path.join(tempRoot, 'examples', 'tautological-tasks-subtitle.md'),
        [
          '# Redundant Tasks Subtitle',
          'Classic anti-pattern where a heading is immediately restated.',
          '- Bad: Heading "Tasks" + subtitle "Manage and organize your daily tasks below."',
        ].join('\n'),
        'utf8'
      );

      const pack = await loadRubricPack(tempRoot);
      expect(pack.name).toBe(path.basename(tempRoot));
      expect(pack.rules).toHaveLength(2);
      expect(pack.examples).toHaveLength(1);
      expect(pack.rules.map((r) => r.id)).toEqual([
        'points/above-the-fold-cta',
        'points/no-prompt-leakage',
      ]);
      expect(pack.rules[1]).toMatchObject({
        title: 'Avoid Prompt & Tech Leakage',
        kind: 'point',
      });
      expect(pack.rules[1]?.bullets).toHaveLength(2);
      expect(pack.examples[0]).toMatchObject({
        id: 'examples/tautological-tasks-subtitle',
        title: 'Redundant Tasks Subtitle',
        kind: 'example',
      });

      const formatted = formatRubricPackForPrompt(pack, 1500);
      expect(formatted.length).toBeLessThanOrEqual(1500);
      expect(formatted).toContain('points/no-prompt-leakage');
      expect(formatted).toContain('examples/tautological-tasks-subtitle');

      const tightFormatted = formatRubricPackForPrompt(pack, 420);
      expect(tightFormatted.length).toBeLessThanOrEqual(420);
      expect(tightFormatted).not.toMatch(/Anti-Pattern Examples:\s*$/u);

      const elements: MarkedElement[] = [
        {
          markId: 'M1',
          selector: '.eyebrow',
          tag: 'span',
          role: 'span',
          kind: 'copy',
          copyRole: 'eyebrow',
          text: 'Local-First · Zero Backend',
          accessibleName: 'Local-First · Zero Backend',
          bbox: { x: 20, y: 20, width: 220, height: 24 },
          areaRatio: 0.004,
          visible: true,
        },
      ];

      const bloatMock = createCaptureClient({
        items: [
          {
            markId: 'M1',
            classification: 'meta-copy',
            metaCopyKind: 'prompt-leakage',
            ruleRef: 'points/no-prompt-leakage',
            reason: 'Matches rubric anti-pattern for prompt leakage.',
            suggestedAction: 'remove',
          },
        ],
      });

      const bloatRes = await judgeBloat({
        prompt: 'Build a personal notes app',
        markedElements: elements,
        rubricPack: pack,
        llmClient: bloatMock.client,
      });

      expect(bloatMock.prompts[0]).toContain('External UX Rubric Reference');
      expect(bloatMock.prompts[0]).toContain('points/no-prompt-leakage');
      expect(bloatRes.report.items[0]?.ruleRef).toBe(
        'points/no-prompt-leakage'
      );

      const layoutMock = createCaptureClient({
        staticViolations: [
          {
            viewport: 'desktop',
            markId: 'M1',
            kind: 'hierarchy',
            severity: 'moderate',
            ruleRef: 'points/above-the-fold-cta',
            summary: 'Primary action pushed down by meta-copy banner.',
            suggestion: 'Move primary action above the fold.',
          },
        ],
      });

      const snapshot: ViewportProbeSnapshot = {
        viewport: { name: 'desktop', width: 1440, height: 900 },
        overflow: {
          viewport: 'desktop',
          hasHorizontalOverflow: false,
          overflowPx: 0,
        },
        markedElements: elements,
        domSnapshots: [],
        overlaps: [],
        scrollHeight: 900,
        hasMainLandmark: true,
        headingCount: 1,
        h1Count: 1,
        positiveTabindexCount: 0,
        altAuditItems: [],
      };

      const layoutRes = await judgeLayout({
        prompt: 'Build a personal notes app',
        viewportSnapshots: [snapshot],
        interactionJumps: [],
        rubricPack: pack,
        llmClient: layoutMock.client,
      });

      expect(layoutMock.prompts[0]).toContain('External UX Rubric Reference');
      expect(layoutMock.prompts[0]).toContain(
        'Auxiliary physical caliper telemetry'
      );
      expect(layoutRes.report.staticViolations[0]?.ruleRef).toBe(
        'points/above-the-fold-cta'
      );
    } finally {
      await fs.rm(tempRoot, { recursive: true, force: true });
    }
  });
});
