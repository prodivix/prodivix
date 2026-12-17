import { describe, expect, it } from 'vitest';
import type { LlmClient, LlmMessage, LlmResponse } from '@prodivix/ai';
import type { PirDocument } from '@prodivix/code-pir';
import {
  buildRepairIssues,
  computeOverallScoreAndGrade,
} from './evaluateWebsite.js';
import { judgeBloat } from './judges/bloatJudge.js';
import { judgeLayout } from './judges/layoutJudge.js';
import { judgeWcag } from './judges/wcagJudge.js';
import type {
  MarkedElement,
  SpatialElementDiff,
  ViewportProbeSnapshot,
} from './types.js';

function createMockLlmClient(handler: (messages: LlmMessage[]) => unknown): {
  client: LlmClient;
  calls: LlmMessage[][];
} {
  const calls: LlmMessage[][] = [];
  const client: LlmClient = {
    config: { provider: 'mock', model: 'mock-vlm-1' },
    async complete(request) {
      calls.push(request.messages);
      const payload = handler(request.messages);
      const response: LlmResponse = {
        text: JSON.stringify(payload),
        model: 'mock-vlm-1',
        provider: 'mock',
        usage: { inputTokens: 120, outputTokens: 60, totalTokens: 180 },
        latencyMs: 5,
      };
      return response;
    },
    async completeJson<T>(request: {
      messages: LlmMessage[];
      validate?: (value: unknown) => value is T;
    }) {
      calls.push(request.messages);
      const payload = handler(request.messages);
      if (request.validate && !request.validate(payload)) {
        throw new Error('Mock validation failed');
      }
      const response: LlmResponse = {
        text: JSON.stringify(payload),
        model: 'mock-vlm-1',
        provider: 'mock',
        usage: { inputTokens: 120, outputTokens: 60, totalTokens: 180 },
        latencyMs: 5,
      };
      return { data: payload as T, response };
    },
  };
  return { client, calls };
}

const SLOP_ELEMENTS: MarkedElement[] = [
  {
    markId: 'M1',
    selector: 'main',
    tag: 'main',
    role: 'main',
    text: 'AI-Powered Developer Docs Trusted by 50k+ Users',
    accessibleName: 'Main',
    kind: 'section',
    bbox: { x: 0, y: 0, width: 1440, height: 900 },
    areaRatio: 0.9,
    visible: true,
  },
  {
    markId: 'M2',
    selector: 'h1',
    pirNodeId: 'n_h1',
    tag: 'h1',
    role: 'heading',
    text: 'Minimalist Developer Docs',
    accessibleName: 'Minimalist Developer Docs',
    kind: 'section',
    bbox: { x: 80, y: 80, width: 600, height: 56 },
    areaRatio: 0.025,
    visible: true,
  },
  {
    markId: 'M3',
    selector: '.badge',
    pirNodeId: 'n_badge',
    tag: 'span',
    role: 'span',
    text: 'AI-Powered',
    accessibleName: 'AI-Powered',
    kind: 'section',
    bbox: { x: 80, y: 40, width: 110, height: 26 },
    areaRatio: 0.0022,
    visible: true,
  },
  {
    markId: 'M4',
    selector: '#testimonials',
    pirNodeId: 'n_testimonials',
    tag: 'section',
    role: 'region',
    text: 'What our customers say — Sarah Johnson, CEO of Acme: 5/5!',
    accessibleName: 'Testimonials',
    kind: 'section',
    bbox: { x: 80, y: 360, width: 1280, height: 260 },
    areaRatio: 0.256,
    visible: true,
  },
  {
    markId: 'M5',
    selector: '#fake-subscribe',
    pirNodeId: 'n_subscribe',
    tag: 'button',
    role: 'button',
    text: 'Subscribe to our newsletter',
    accessibleName: 'Subscribe to our newsletter',
    kind: 'interactive',
    bbox: { x: 100, y: 420, width: 220, height: 42 },
    areaRatio: 0.007,
    visible: true,
    interactiveProbe: {
      tested: true,
      effectObserved: false,
      detail:
        'No observable DOM, ARIA, dialog, scroll, or route effect on click',
      layoutShiftScore: 0,
    },
  },
  {
    markId: 'M6',
    selector: '#working-toggle',
    pirNodeId: 'n_toggle',
    tag: 'button',
    role: 'button',
    text: 'Toggle Theme',
    accessibleName: 'Toggle Theme',
    kind: 'interactive',
    bbox: { x: 1200, y: 20, width: 130, height: 40 },
    areaRatio: 0.004,
    visible: true,
    interactiveProbe: {
      tested: true,
      effectObserved: true,
      detail: 'Interactive effect observed (1 DOM mutation(s))',
      layoutShiftScore: 0,
    },
  },
];

describe('judgeBloat', () => {
  it('detects unrequested AI slop and dead controls heuristically without flagging <main>', async () => {
    const result = await judgeBloat({
      prompt:
        'Build a minimalist developer documentation page with a theme toggle',
      markedElements: SLOP_ELEMENTS,
    });

    expect(result.report.judgedBy).toBe('heuristic');
    expect(result.report.deadControlRatio).toBe(0.5);
    expect(result.report.bloatElementRatio).toBeCloseTo(0.5, 2);
    // M5 sits inside M4 bbox, so area ratio should NOT double-count M5 on top of M4.
    expect(result.report.bloatAreaRatio).toBeCloseTo(0.2582, 3);
    expect(result.report.score).toBeLessThan(65);

    const byMark = new Map(result.report.items.map((i) => [i.markId, i]));
    expect(byMark.get('M1')?.classification).toBe('necessary-support');
    expect(byMark.get('M2')?.classification).toBe('required');
    expect(byMark.get('M3')?.classification).toBe('unrequested-bloat');
    expect(byMark.get('M4')?.classification).toBe('unrequested-bloat');
    expect(byMark.get('M5')?.classification).toBe('fake-or-dead');
    expect(byMark.get('M6')?.classification).toBe('required');
  });

  it('does not penalize testimonials when the user prompt explicitly asks for testimonials', async () => {
    const result = await judgeBloat({
      prompt:
        'Build a SaaS landing page with customer testimonials and an AI-powered badge',
      markedElements: SLOP_ELEMENTS.filter((el) => el.markId !== 'M5'),
    });

    const byMark = new Map(result.report.items.map((i) => [i.markId, i]));
    expect(byMark.get('M3')?.classification).toBe('required');
    expect(byMark.get('M4')?.classification).toBe('required');
    expect(result.report.score).toBe(100);
  });

  it('uses VLM multimodal judgment and preserves hard dead-UI probe truth', async () => {
    const { client, calls } = createMockLlmClient(() => ({
      items: [
        {
          markId: 'M3',
          classification: 'unrequested-bloat',
          reason: 'Gratuitous AI badge not asked for.',
          suggestedAction: 'remove',
        },
        // Even if the VLM mistakenly tries to classify dead control M5 as required,
        // the browser click probe truth MUST win.
        {
          markId: 'M5',
          classification: 'required',
          reason: 'Looks like a CTA.',
          suggestedAction: 'keep',
        },
      ],
    }));

    const result = await judgeBloat({
      prompt: 'Build minimalist developer docs',
      markedElements: SLOP_ELEMENTS,
      desktopSomBase64: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB',
      llmClient: client,
    });

    expect(result.report.judgedBy).toBe('llm');
    expect(result.usage?.totalTokens).toBe(180);
    expect(calls).toHaveLength(1);
    const userContent = calls[0]![1]!.content;
    expect(Array.isArray(userContent)).toBe(true);
    if (Array.isArray(userContent)) {
      expect(userContent.some((part) => part.type === 'image')).toBe(true);
    }

    const m5 = result.report.items.find((i) => i.markId === 'M5');
    expect(m5?.classification).toBe('fake-or-dead');
  });

  it('falls back cleanly to heuristic mode when LLM throws', async () => {
    const { client } = createMockLlmClient(() => {
      throw new Error('Upstream 503');
    });

    const result = await judgeBloat({
      prompt: 'Build minimalist developer docs',
      markedElements: SLOP_ELEMENTS,
      llmClient: client,
    });

    expect(result.report.judgedBy).toBe('heuristic');
    expect(result.report.items).toHaveLength(SLOP_ELEMENTS.length);
  });
});

describe('judgeWcag and judgeLayout with mocked VLM', () => {
  it('merges VLM semantic WCAG findings with axe and keyboard results', async () => {
    const { client } = createMockLlmClient(() => ({
      semanticFindings: [
        {
          severity: 'serious',
          markId: 'M2',
          criterion: 'WCAG 1.4.3 Contrast (Minimum)',
          summary:
            'Hero headline sits over a bright gradient reducing legibility.',
          suggestion: 'Add a darker backdrop scrim behind the hero text.',
        },
      ],
    }));

    const result = await judgeWcag({
      axeViolations: [],
      keyboardAudit: {
        tabStepsTested: 4,
        focusVisibleRatio: 1,
        trapped: false,
        skippedHeadingLevels: [],
        undersizedTouchTargets: [],
      },
      deterministicSemanticFindings: [],
      markedElements: SLOP_ELEMENTS,
      desktopCleanBase64: 'AAA',
      llmClient: client,
    });

    expect(result.usage?.totalTokens).toBe(180);
    expect(result.report.semanticFindings).toHaveLength(1);
    expect(result.report.semanticFindings[0]).toMatchObject({
      markId: 'M2',
      pirNodeId: 'n_h1',
      severity: 'serious',
    });
    expect(result.report.score).toBe(92);
  });

  it('evaluates static layout and before/after edit locality via VLM', async () => {
    let callCount = 0;
    const { client } = createMockLlmClient(() => {
      callCount += 1;
      if (callCount === 1) {
        return {
          staticViolations: [
            {
              viewport: 'desktop',
              markId: 'M2',
              kind: 'hierarchy',
              severity: 'minor',
              summary: 'Subtle spacing imbalance around headline.',
              suggestion: 'Normalize top margin.',
            },
          ],
        };
      }
      return {
        violations: [
          {
            markId: 'M1',
            label: 'Primary Nav',
            expectedByEdit: false,
            severity: 'critical',
            reason: 'Navbar shifted +64px horizontally outside edit request.',
          },
        ],
      };
    });

    const snapshot: ViewportProbeSnapshot = {
      viewport: { name: 'desktop', width: 1440, height: 900 },
      overflow: {
        viewport: 'desktop',
        hasHorizontalOverflow: false,
        overflowPx: 0,
      },
      markedElements: SLOP_ELEMENTS,
      domSnapshots: [],
      overlaps: [],
      scrollHeight: 900,
      hasMainLandmark: true,
      headingCount: 1,
      h1Count: 1,
      positiveTabindexCount: 0,
      altAuditItems: [],
    };

    const diffs: SpatialElementDiff[] = [
      {
        key: 'n_nav',
        beforeMarkId: 'M1',
        afterMarkId: 'M1',
        pirNodeId: 'n_nav',
        label: 'Primary Nav',
        status: 'moved',
        beforeBox: { x: 0, y: 0, width: 1440, height: 64 },
        afterBox: { x: 64, y: 40, width: 1440, height: 64 },
        dx: 64,
        dy: 40,
        dw: 0,
        dh: 0,
        shiftMagnitude: 75.5,
      },
    ];

    const result = await judgeLayout({
      prompt: 'Minimalist docs',
      editPrompt: 'Update CTA text only',
      viewportSnapshots: [snapshot],
      interactionJumps: [],
      editDiffs: diffs,
      desktopSomBase64: 'AAA',
      editDiffBase64: 'BBB',
      llmClient: client,
    });

    expect(result.report.judgedBy).toBe('llm');
    expect(result.usage?.totalTokens).toBe(360);
    expect(result.report.editLocality?.editLocalityScore).toBe(75);
    expect(result.report.editLocality?.violations).toHaveLength(1);
    expect(result.report.editLocality?.violations[0]?.pirNodeId).toBe('n_nav');
  });
});

describe('computeOverallScoreAndGrade and buildRepairIssues', () => {
  it('caps grade below A on WCAG fail and attaches PIR source hints to repair issues', () => {
    const pir: PirDocument = {
      version: 1,
      sourcePath: 'App.tsx',
      framework: 'react-tsx',
      rootIds: ['n_badge'],
      nodes: {
        n_badge: {
          id: 'n_badge',
          kind: 'element',
          parentId: null,
          children: [],
          span: {
            start: 10,
            end: 45,
            startLine: 14,
            startColumn: 5,
            endLine: 14,
            endColumn: 40,
          },
          role: 'badge',
          tag: 'span',
          text: 'AI-Powered',
          props: {},
          dynamicProps: [],
          events: [],
        },
      },
      stats: {
        totalNodes: 1,
        elementCount: 1,
        componentCount: 0,
        codeIslandCount: 0,
        liftCoverageRatio: 1,
        interactiveCount: 0,
        suspectedNoopHandlerCount: 0,
      },
      warnings: [],
    };

    const { grade } = computeOverallScoreAndGrade({
      wcag: {
        score: 75,
        level: 'fail',
        axeViolations: [
          {
            id: 'color-contrast',
            impact: 'critical',
            description: 'Insufficient contrast',
            helpUrl:
              'https://dequeuniversity.com/rules/axe/4.10/color-contrast',
            nodes: [
              {
                target: ['.badge'],
                html: '<span class="badge">AI-Powered</span>',
                markId: 'M3',
                pirNodeId: 'n_badge',
              },
            ],
          },
        ],
        keyboardAudit: {
          tabStepsTested: 2,
          focusVisibleRatio: 1,
          trapped: false,
          skippedHeadingLevels: [],
          undersizedTouchTargets: [],
        },
        semanticFindings: [],
      },
      bloat: {
        score: 98,
        bloatElementRatio: 0.1,
        bloatAreaRatio: 0.01,
        deadControlRatio: 0,
        metaCopyCount: 0,
        metaCopyAreaRatio: 0,
        judgedBy: 'heuristic',
        items: [
          {
            markId: 'M3',
            selector: '.badge',
            pirNodeId: 'n_badge',
            label: 'AI-Powered',
            bbox: { x: 80, y: 40, width: 110, height: 26 },
            areaRatio: 0.0022,
            classification: 'unrequested-bloat',
            reason: 'Gratuitous AI badge',
            suggestedAction: 'remove',
          },
        ],
      },
      layout: {
        score: 100,
        judgedBy: 'heuristic',
        overflowCheck: [
          { viewport: 'desktop', hasHorizontalOverflow: false, overflowPx: 0 },
        ],
        overlapCount: 0,
        interactionJumps: [],
        staticViolations: [],
      },
      runtime: {
        score: 100,
        consoleErrors: [],
        pageErrors: [],
        failedRequests: [],
        brokenImages: 0,
      },
    });

    expect(grade).toBe('B');

    const issues = buildRepairIssues({
      wcag: {
        score: 75,
        level: 'fail',
        axeViolations: [
          {
            id: 'color-contrast',
            impact: 'critical',
            description: 'Insufficient contrast',
            helpUrl:
              'https://dequeuniversity.com/rules/axe/4.10/color-contrast',
            nodes: [
              {
                target: ['.badge'],
                html: '<span class="badge">AI-Powered</span>',
                markId: 'M3',
                pirNodeId: 'n_badge',
              },
            ],
          },
        ],
        keyboardAudit: {
          tabStepsTested: 2,
          focusVisibleRatio: 1,
          trapped: false,
          skippedHeadingLevels: [],
          undersizedTouchTargets: [],
        },
        semanticFindings: [],
      },
      bloat: {
        score: 90,
        bloatElementRatio: 0.1,
        bloatAreaRatio: 0.01,
        deadControlRatio: 0,
        metaCopyCount: 0,
        metaCopyAreaRatio: 0,
        judgedBy: 'heuristic',
        items: [
          {
            markId: 'M3',
            selector: '.badge',
            pirNodeId: 'n_badge',
            label: 'AI-Powered',
            bbox: { x: 80, y: 40, width: 110, height: 26 },
            areaRatio: 0.0022,
            classification: 'unrequested-bloat',
            reason: 'Gratuitous AI badge',
            suggestedAction: 'remove',
          },
        ],
      },
      layout: {
        score: 100,
        judgedBy: 'heuristic',
        overflowCheck: [],
        overlapCount: 0,
        interactionJumps: [],
        staticViolations: [],
      },
      runtime: {
        score: 100,
        consoleErrors: [],
        pageErrors: [],
        failedRequests: [],
        brokenImages: 0,
      },
      markedElements: SLOP_ELEMENTS,
      pir,
    });

    expect(issues[0]?.severity).toBe('critical');
    expect(issues[0]?.sourceHint).toBe('App.tsx:L14-14');
    expect(issues[1]?.category).toBe('bloat');
    expect(issues[1]?.sourceHint).toBe('App.tsx:L14-14');
  });

  it('detects meta-copy (prompt-leakage, tech-stack-leakage, tautological-subtitle, self-narration) without flagging genuine copy', async () => {
    const copyElements: MarkedElement[] = [
      {
        markId: 'M1',
        selector: '.eyebrow',
        pirNodeId: 'n_eyebrow',
        tag: 'span',
        role: 'span',
        kind: 'copy',
        copyRole: 'eyebrow',
        associatedHeading: 'Tasks',
        text: 'LOCAL-FIRST · ZERO BACKEND · WCAG AA COMPLIANT',
        accessibleName: 'LOCAL-FIRST · ZERO BACKEND · WCAG AA COMPLIANT',
        bbox: { x: 40, y: 20, width: 320, height: 24 },
        areaRatio: 0.006,
        visible: true,
      },
      {
        markId: 'M2',
        selector: '.subtitle',
        pirNodeId: 'n_sub',
        tag: 'p',
        role: 'p',
        kind: 'copy',
        copyRole: 'subtitle',
        associatedHeading: 'Tasks',
        text: 'Manage, filter, and organize your daily tasks below.',
        accessibleName: 'Manage, filter, and organize your daily tasks below.',
        bbox: { x: 40, y: 90, width: 420, height: 24 },
        areaRatio: 0.008,
        visible: true,
      },
      {
        markId: 'M3',
        selector: 'footer p',
        pirNodeId: 'n_footer_meta',
        tag: 'p',
        role: 'p',
        kind: 'copy',
        copyRole: 'footer-meta',
        text: 'Built with React 19, Tailwind CSS, and LocalStorage persistence.',
        accessibleName:
          'Built with React 19, Tailwind CSS, and LocalStorage persistence.',
        bbox: { x: 40, y: 840, width: 480, height: 24 },
        areaRatio: 0.009,
        visible: true,
      },
      {
        markId: 'M4',
        selector: '.helper',
        tag: 'p',
        role: 'p',
        kind: 'copy',
        copyRole: 'subtitle',
        associatedHeading: 'Quick Add',
        text: 'Use the form below to submit a task.',
        accessibleName: 'Use the form below to submit a task.',
        bbox: { x: 40, y: 200, width: 320, height: 24 },
        areaRatio: 0.006,
        visible: true,
      },
      {
        markId: 'M5',
        selector: '.good-copy',
        tag: 'p',
        role: 'p',
        kind: 'copy',
        copyRole: 'subtitle',
        associatedHeading: 'Pricing',
        text: 'Start with a 14-day free trial — cancel anytime with no setup fees.',
        accessibleName:
          'Start with a 14-day free trial — cancel anytime with no setup fees.',
        bbox: { x: 40, y: 400, width: 440, height: 24 },
        areaRatio: 0.008,
        visible: true,
      },
    ];

    const heuristicRes = await judgeBloat({
      prompt:
        'Build a simple daily task tracker app. Make it local-first, zero backend, WCAG AA compliant, using React 19 and Tailwind CSS.',
      markedElements: copyElements,
    });

    expect(heuristicRes.report.metaCopyCount).toBe(4);
    expect(heuristicRes.report.metaCopyAreaRatio).toBeCloseTo(0.029, 3);

    const byMark = new Map(heuristicRes.report.items.map((i) => [i.markId, i]));
    expect(byMark.get('M1')).toMatchObject({
      classification: 'meta-copy',
      metaCopyKind: 'prompt-leakage',
    });
    expect(byMark.get('M2')).toMatchObject({
      classification: 'meta-copy',
      metaCopyKind: 'tautological-subtitle',
    });
    expect(byMark.get('M3')).toMatchObject({
      classification: 'meta-copy',
      metaCopyKind: 'tech-stack-leakage',
    });
    expect(byMark.get('M4')).toMatchObject({
      classification: 'meta-copy',
      metaCopyKind: 'self-narration',
    });
    expect(byMark.get('M5')?.classification).toBe('required');

    // Mock VLM mode adopts end-user critic framing & propagates metaCopyKind + ruleRef.
    const { client, calls } = createMockLlmClient(() => ({
      items: [
        {
          markId: 'M1',
          classification: 'meta-copy',
          metaCopyKind: 'prompt-leakage',
          ruleRef: 'points/no-prompt-leakage',
          reason: 'End users should not see build constraints in an eyebrow.',
          suggestedAction: 'remove',
        },
        {
          markId: 'M2',
          classification: 'meta-copy',
          metaCopyKind: 'tautological-subtitle',
          ruleRef: 'points/no-tautological-subtitles',
          reason: 'Redundantly echoes the Tasks heading.',
          suggestedAction: 'remove',
        },
      ],
    }));

    const vlmRes = await judgeBloat({
      prompt: 'Build a daily task tracker',
      markedElements: copyElements,
      llmClient: client,
    });

    expect(vlmRes.report.judgedBy).toBe('llm');
    const promptPayload = calls[0]?.[1]?.content;
    const textJoined = Array.isArray(promptPayload)
      ? promptPayload
          .filter((p) => p.type === 'text')
          .map((p) => p.text)
          .join('\n')
      : String(promptPayload ?? '');
    expect(textJoined).toContain('END-USER CRITIC PERSPECTIVE');
    expect(textJoined).toContain('copyRole=subtitle');

    const vlmM1 = vlmRes.report.items.find((i) => i.markId === 'M1');
    expect(vlmM1).toMatchObject({
      classification: 'meta-copy',
      metaCopyKind: 'prompt-leakage',
      ruleRef: 'points/no-prompt-leakage',
    });

    const repair = buildRepairIssues({
      wcag: {
        score: 100,
        level: 'pass',
        axeViolations: [],
        keyboardAudit: {
          tabStepsTested: 0,
          focusVisibleRatio: 1,
          trapped: false,
          skippedHeadingLevels: [],
          undersizedTouchTargets: [],
        },
        semanticFindings: [],
      },
      bloat: vlmRes.report,
      layout: {
        score: 100,
        judgedBy: 'heuristic',
        overflowCheck: [],
        overlapCount: 0,
        interactionJumps: [],
        staticViolations: [],
      },
      runtime: {
        score: 100,
        consoleErrors: [],
        pageErrors: [],
        failedRequests: [],
        brokenImages: 0,
      },
      markedElements: copyElements,
    });

    expect(
      repair.some(
        (issue) =>
          issue.category === 'bloat' &&
          issue.summary.includes('prompt-leakage') &&
          issue.summary.includes('[points/no-prompt-leakage]')
      )
    ).toBe(true);
  });
});
