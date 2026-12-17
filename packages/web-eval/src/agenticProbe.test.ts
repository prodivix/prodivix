import { describe, expect, it } from 'vitest';
import type {
  LlmClient,
  LlmContentPart,
  LlmMessage,
  LlmResponse,
} from '@prodivix/ai';
import type { PirDocument } from '@prodivix/code-pir';
import {
  mapAgenticViolationToRepairCategory,
  runAgenticUxProbe,
  scoreAgenticSteps,
} from './agenticProbe.js';
import { launchChromiumBrowser } from './browserProbe.js';
import { buildRepairIssues, evaluateWebsite } from './evaluateWebsite.js';
import { renderHtmlReport } from './htmlReport.js';
import { startTargetServer } from './targetServer.js';
import type { AgenticStepRecord, WebEvalReport } from './types.js';

function extractTextFromMessage(message: LlmMessage): string {
  if (typeof message.content === 'string') return message.content;
  return message.content
    .filter(
      (part): part is Extract<LlmContentPart, { type: 'text' }> =>
        part.type === 'text'
    )
    .map((part) => part.text)
    .join('\n');
}

function countImagesInMessage(message: LlmMessage): number {
  if (typeof message.content === 'string') return 0;
  return message.content.filter((part) => part.type === 'image').length;
}

function findMarkIdInTable(
  promptText: string,
  needle: string
): string | undefined {
  for (const line of promptText.split('\n')) {
    if (!line.toLowerCase().includes(needle.toLowerCase())) continue;
    const match = /^(M\d+)\s*\|/u.exec(line.trim());
    if (match?.[1]) return match[1];
  }
  return undefined;
}

function createScriptedLlmClient(
  handler: (messages: LlmMessage[], callIndex: number) => unknown
): { client: LlmClient; calls: LlmMessage[][] } {
  const calls: LlmMessage[][] = [];
  const client: LlmClient = {
    config: { provider: 'mock', model: 'mock-agentic-vlm' },
    async complete(request) {
      const idx = calls.length;
      calls.push(request.messages);
      const payload = handler(request.messages, idx);
      const response: LlmResponse = {
        text: JSON.stringify(payload),
        model: 'mock-agentic-vlm',
        provider: 'mock',
        usage: { inputTokens: 150, outputTokens: 70, totalTokens: 220 },
        latencyMs: 4,
      };
      return response;
    },
    async completeJson<T>(request: {
      messages: LlmMessage[];
      validate?: (value: unknown) => value is T;
    }) {
      const idx = calls.length;
      calls.push(request.messages);
      const payload = handler(request.messages, idx);
      if (request.validate && !request.validate(payload)) {
        throw new Error(`Scripted payload failed validation at call #${idx}`);
      }
      const response: LlmResponse = {
        text: JSON.stringify(payload),
        model: 'mock-agentic-vlm',
        provider: 'mock',
        usage: { inputTokens: 150, outputTokens: 70, totalTokens: 220 },
        latencyMs: 4,
      };
      return { data: payload as T, response };
    },
  };
  return { client, calls };
}

const DECEPTIVE_TOGGLE_HTML = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Deceptive Sidebar Fixture</title>
  <style>
    body { margin: 0; font-family: system-ui, sans-serif; background: #ffffff; color: #111827; }
    .shell { display: flex; min-height: 700px; position: relative; }
    aside { width: 220px; padding: 20px; background: #f3f4f6; border-right: 1px solid #d1d5db; }
    main { flex: 1; padding: 32px; position: relative; }
    #summary-card { padding: 20px; border: 1px solid #d1d5db; border-radius: 8px; margin-bottom: 24px; background: #fafafa; }
    #mascot-widget { position: absolute; left: 40px; top: 40px; width: 96px; height: 48px; background: #1d4ed8; color: #ffffff; display: flex; align-items: center; justify-content: center; border-radius: 8px; font-weight: 700; }
    #mascot-widget.teleported { left: 420px; top: 320px; }
    #chat-input { margin-top: 260px; margin-left: 360px; width: 240px; height: 40px; padding: 8px 12px; border: 1px solid #9ca3af; border-radius: 6px; }
    button { padding: 10px 14px; background: #111827; color: #ffffff; border: none; border-radius: 6px; cursor: pointer; min-height: 40px; }
  </style>
</head>
<body>
  <div class="shell">
    <aside id="sidebar" aria-label="Workspace sidebar">
      <button id="close-sidebar" type="button">Close Sidebar</button>
    </aside>
    <main>
      <h1>Workspace Dashboard</h1>
      <article id="summary-card">
        <h2>Project Summary</h2>
        <p>Active tasks and milestones.</p>
      </article>
      <div id="mascot-widget" class="badge" role="region" aria-label="Helper Mascot">Mascot</div>
      <input id="chat-input" type="text" aria-label="Prompt input" placeholder="Ask something..." />
    </main>
  </div>
  <script>
    document.getElementById('close-sidebar').addEventListener('click', function () {
      document.getElementById('summary-card').style.display = 'none';
      document.getElementById('mascot-widget').classList.add('teleported');
    });
  </script>
</body>
</html>`;

const DEAD_SEARCH_HTML = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Dead Search Fixture</title>
  <style>
    body { margin: 0; font-family: system-ui, sans-serif; padding: 32px; color: #111827; background: #ffffff; }
    main { max-width: 680px; margin: 0 auto; }
    .search-row { display: flex; gap: 12px; margin: 20px 0; }
    input { flex: 1; padding: 10px 12px; border: 1px solid #9ca3af; border-radius: 6px; min-height: 40px; }
    button { padding: 10px 18px; background: #111827; color: #ffffff; border: none; border-radius: 6px; cursor: pointer; min-height: 40px; }
  </style>
</head>
<body>
  <main>
    <h1>Catalog Search</h1>
    <div class="search-row">
      <input id="catalog-query" type="search" aria-label="Search catalog" placeholder="Search items..." />
      <button id="run-search" type="button">Run Search</button>
    </div>
    <section id="results">
      <h2>Results</h2>
      <p>Showing all 12 items.</p>
    </section>
  </main>
</body>
</html>`;

describe('agenticProbe pure helpers', () => {
  it('scores matched, violation, and blocked steps deterministically', () => {
    const steps: AgenticStepRecord[] = [
      {
        step: 1,
        goal: 'Focus input',
        expectedOutcome: 'Input receives typed query',
        action: { kind: 'fill', markId: 'M1', text: 'docs' },
        executed: true,
        domChanged: true,
        urlChanged: false,
        focusChanged: true,
        consoleErrorsAdded: [],
        significantShifts: [],
        verdict: 'matched',
        explanation: 'Typed cleanly.',
      },
      {
        step: 2,
        goal: 'Close sidebar',
        expectedOutcome: 'Sidebar collapses without moving other elements',
        action: { kind: 'click', markId: 'M2' },
        executed: true,
        domChanged: true,
        urlChanged: false,
        focusChanged: true,
        consoleErrorsAdded: [],
        significantShifts: [],
        verdict: 'violation',
        violationKind: 'unexpected-element-jump',
        severity: 'critical',
        explanation: 'Mascot jumped +380px onto input.',
      },
      {
        step: 3,
        goal: 'Submit query',
        expectedOutcome: 'Filters results',
        action: { kind: 'click', markId: 'M3' },
        executed: false,
        executionError: 'Element obstructed',
        domChanged: false,
        urlChanged: false,
        focusChanged: false,
        consoleErrorsAdded: [],
        significantShifts: [],
        verdict: 'blocked',
        violationKind: 'state-broken',
        severity: 'serious',
        explanation: 'Blocked by overlay.',
      },
    ];

    expect(scoreAgenticSteps(steps)).toBe(50);
    expect(mapAgenticViolationToRepairCategory('dead-control')).toBe('bloat');
    expect(mapAgenticViolationToRepairCategory('unexpected-element-jump')).toBe(
      'layout'
    );
    expect(mapAgenticViolationToRepairCategory('focus-lost')).toBe('wcag');
    expect(
      mapAgenticViolationToRepairCategory('state-broken', ['TypeError'])
    ).toBe('runtime');
    expect(mapAgenticViolationToRepairCategory('state-broken', [])).toBe(
      'layout'
    );
  });

  it('maps agentic violations into repairIssues with PIR source hints and renders HTML report section', () => {
    const pir: PirDocument = {
      version: 1,
      sourcePath: 'Workspace.tsx',
      framework: 'react-tsx',
      rootIds: ['n_close'],
      nodes: {
        n_close: {
          id: 'n_close',
          kind: 'element',
          parentId: null,
          children: [],
          span: {
            start: 0,
            end: 40,
            startLine: 22,
            startColumn: 4,
            endLine: 22,
            endColumn: 44,
          },
          role: 'button',
          tag: 'button',
          text: 'Close Sidebar',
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
        interactiveCount: 1,
        suspectedNoopHandlerCount: 0,
      },
      warnings: [],
    };

    const violationStep: AgenticStepRecord = {
      step: 1,
      goal: 'Collapse sidebar <script>x</script>',
      expectedOutcome: 'Only sidebar collapses',
      action: { kind: 'click', markId: 'M2' },
      executed: true,
      domChanged: true,
      urlChanged: false,
      focusChanged: true,
      consoleErrorsAdded: [],
      significantShifts: [],
      verdict: 'violation',
      violationKind: 'unexpected-element-jump',
      severity: 'critical',
      explanation: 'Helper mascot jumped onto prompt input.',
    };

    const agenticUx = {
      stepsExecuted: 1,
      score: 70,
      steps: [violationStep],
      violations: [violationStep],
    };

    const issues = buildRepairIssues({
      wcag: {
        score: 100,
        level: 'pass',
        axeViolations: [],
        keyboardAudit: {
          tabStepsTested: 1,
          focusVisibleRatio: 1,
          trapped: false,
          skippedHeadingLevels: [],
          undersizedTouchTargets: [],
        },
        semanticFindings: [],
      },
      bloat: {
        score: 100,
        bloatElementRatio: 0,
        bloatAreaRatio: 0,
        deadControlRatio: 0,
        metaCopyCount: 0,
        metaCopyAreaRatio: 0,
        judgedBy: 'heuristic',
        items: [],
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
      markedElements: [
        {
          markId: 'M2',
          selector: '#close-sidebar',
          pirNodeId: 'n_close',
          tag: 'button',
          role: 'button',
          text: 'Close Sidebar',
          accessibleName: 'Close Sidebar',
          kind: 'interactive',
          bbox: { x: 20, y: 20, width: 120, height: 40 },
          areaRatio: 0.004,
          visible: true,
        },
      ],
      pir,
      agenticUx,
    });

    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({
      category: 'layout',
      severity: 'critical',
      selector: '#close-sidebar',
      pirNodeId: 'n_close',
      sourceHint: 'Workspace.tsx:L22-22',
    });

    const report: WebEvalReport = {
      version: 1,
      evaluatedAt: '2026-12-17T04:15:00.000Z',
      prompt: 'Workspace app',
      overallScore: 88,
      grade: 'B',
      wcag: {
        score: 100,
        level: 'pass',
        axeViolations: [],
        keyboardAudit: {
          tabStepsTested: 1,
          focusVisibleRatio: 1,
          trapped: false,
          skippedHeadingLevels: [],
          undersizedTouchTargets: [],
        },
        semanticFindings: [],
      },
      bloat: {
        score: 100,
        bloatElementRatio: 0,
        bloatAreaRatio: 0,
        deadControlRatio: 0,
        metaCopyCount: 0,
        metaCopyAreaRatio: 0,
        judgedBy: 'heuristic',
        items: [],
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
      markedElements: [],
      screenshots: {},
      repairIssues: issues,
      agenticUx,
    };

    const html = renderHtmlReport(report);
    expect(html).toContain('Agentic Browser UX Walkthrough');
    expect(html).toContain('unexpected-element-jump');
    expect(html).not.toContain('<script>x</script>');
    expect(html).toContain('&lt;script&gt;x&lt;/script&gt;');
  });
});

describe('runAgenticUxProbe Playwright integration', () => {
  it('commits to a pre-action expectation and catches a deceptive toggle teleporting an unrelated element', async () => {
    let judgeSawBeforeAndAfterImages = false;
    let judgeSawMeasuredShift = false;

    const { client } = createScriptedLlmClient((messages, callIndex) => {
      const userMessage = messages[1]!;
      const text = extractTextFromMessage(userMessage);
      const imageCount = countImagesInMessage(userMessage);

      // Call 0: Step 1 EXPECT planner
      if (callIndex === 0) {
        const closeMarkId = findMarkIdInTable(text, 'Close Sidebar');
        expect(closeMarkId).toBeTruthy();
        expect(imageCount).toBe(1);
        return {
          goal: 'Collapse workspace sidebar',
          expectedOutcome:
            'Only the sidebar collapses; the project summary card and Helper Mascot remain stationary.',
          action: { kind: 'click', markId: closeMarkId },
        };
      }

      // Call 1: Step 1 JUDGE evaluator
      if (callIndex === 1) {
        judgeSawBeforeAndAfterImages = imageCount === 2;
        judgeSawMeasuredShift =
          text.includes('domChanged: true') &&
          text.includes('Helper Mascot') &&
          text.includes('status=moved');
        return {
          verdict: 'violation',
          violationKind: 'unexpected-element-jump',
          severity: 'critical',
          explanation:
            'Clicking Close Sidebar hid Project Summary and teleported Helper Mascot across the viewport onto the prompt input.',
        };
      }

      // Call 2: Step 2 planner -> done
      return {
        goal: 'Finish walkthrough',
        expectedOutcome: 'Walkthrough complete',
        action: { kind: 'done' },
      };
    });

    const target = await startTargetServer({
      kind: 'html',
      html: DECEPTIVE_TOGGLE_HTML,
      sourcePath: 'deceptive.html',
    });
    const browser = await launchChromiumBrowser();

    try {
      const context = await browser.newContext({
        viewport: { width: 1280, height: 800 },
      });
      const page = await context.newPage();
      await page.goto(target.url, { waitUntil: 'load' });

      const result = await runAgenticUxProbe(page, {
        prompt:
          'Build a workspace dashboard with collapsible sidebar and prompt input',
        llmClient: client,
        maxSteps: 3,
        captureStepScreenshots: true,
        baseUrl: target.url,
      });

      expect(judgeSawBeforeAndAfterImages).toBe(true);
      expect(judgeSawMeasuredShift).toBe(true);
      expect(result.report.stepsExecuted).toBe(1);
      expect(result.report.violations).toHaveLength(1);
      expect(result.report.score).toBe(70);
      expect(result.usage?.totalTokens).toBe(660);

      const step1 = result.report.steps[0]!;
      expect(step1.executed).toBe(true);
      expect(step1.domChanged).toBe(true);
      expect(step1.verdict).toBe('violation');
      expect(step1.violationKind).toBe('unexpected-element-jump');
      expect(step1.severity).toBe('critical');
      expect(step1.beforeScreenshotBase64).toBeTruthy();
      expect(step1.afterScreenshotBase64).toBeTruthy();

      const mascotShift = step1.significantShifts.find(
        (d) => d.label.includes('Helper Mascot') && d.status === 'moved'
      );
      expect(mascotShift).toBeDefined();
      expect(mascotShift!.shiftMagnitude).toBeGreaterThan(200);
      expect(
        step1.significantShifts.some(
          (d) => d.status === 'removed' && d.label.includes('Project Summary')
        )
      ).toBe(true);
    } finally {
      await browser.close();
      await target.close();
    }
  });

  it('catches a dead search button after filling a search input via full evaluateWebsite pipeline', async () => {
    const { client } = createScriptedLlmClient((messages) => {
      const sysText = extractTextFromMessage(messages[0]!);
      const userText = extractTextFromMessage(messages[1]!);

      // Agentic planner calls
      if (sysText.includes('exploratory UX tester')) {
        if (userText.includes('Step 1 of')) {
          const inputMarkId = findMarkIdInTable(userText, 'Search catalog');
          return {
            goal: 'Enter search query',
            expectedOutcome: 'Search input displays the typed term "routers".',
            action: { kind: 'fill', markId: inputMarkId, text: 'routers' },
          };
        }
        if (userText.includes('Step 2 of')) {
          const btnMarkId = findMarkIdInTable(userText, 'Run Search');
          return {
            goal: 'Submit catalog search',
            expectedOutcome:
              'Clicking Run Search updates the Results section to filter matching items.',
            action: { kind: 'click', markId: btnMarkId },
          };
        }
        return {
          goal: 'Done',
          expectedOutcome: 'Finished testing',
          action: { kind: 'done' },
        };
      }

      // Agentic judge calls
      if (sysText.includes('impartial UX judge')) {
        if (userText.includes('Step 1 Goal')) {
          expect(userText).toContain('domChanged: true');
          return {
            verdict: 'matched',
            explanation: 'Search input accepted typed query cleanly.',
          };
        }
        expect(userText).toContain('domChanged: false');
        expect(userText).toContain('urlChanged: false');
        return {
          verdict: 'violation',
          violationKind: 'dead-control',
          severity: 'serious',
          explanation:
            'Clicking Run Search produced zero DOM, URL, or result changes.',
        };
      }

      // Standard static judges (WCAG / Bloat / Layout)
      if (sysText.includes('WCAG')) {
        return { semanticFindings: [] };
      }
      if (sysText.includes('bloat')) {
        return { items: [] };
      }
      return { staticViolations: [] };
    });

    const report = await evaluateWebsite({
      prompt: 'Build a searchable product catalog page',
      target: {
        kind: 'html',
        html: DEAD_SEARCH_HTML,
        sourcePath: 'search.html',
      },
      viewports: [{ name: 'desktop', width: 1280, height: 800 }],
      llmClient: client,
      runAgenticProbe: true,
      maxAgentSteps: 3,
      includeScreenshots: false,
    });

    expect(report.agenticUx).toBeDefined();
    expect(report.agenticUx!.stepsExecuted).toBe(2);
    expect(report.agenticUx!.steps[0]?.verdict).toBe('matched');
    expect(report.agenticUx!.steps[1]?.verdict).toBe('violation');
    expect(report.agenticUx!.steps[1]?.violationKind).toBe('dead-control');
    expect(report.agenticUx!.steps[1]?.domChanged).toBe(false);
    expect(report.agenticUx!.violations).toHaveLength(1);
    expect(report.agenticUx!.score).toBe(80);

    expect(
      report.repairIssues.some(
        (issue) =>
          issue.category === 'bloat' &&
          issue.summary.includes('[agentic-ux:dead-control]')
      )
    ).toBe(true);

    const html = renderHtmlReport(report);
    expect(html).toContain('Agentic Browser UX Walkthrough');
    expect(html).toContain('dead-control');
  });

  it('captures live ARIA states and passes auxiliary caliper framing in agentic walkthrough', async () => {
    const ariaFixture = `<!doctype html>
<html lang="en">
<head><meta charset="utf-8" /><title>ARIA State Fixture</title></head>
<body>
  <main>
    <h1>Settings</h1>
    <button id="faq-toggle" type="button" aria-expanded="false">Show Details</button>
    <div id="faq-panel" hidden>Hidden explanation details.</div>
    <button id="tab-general" type="button" role="tab" aria-selected="true">General</button>
    <button id="mute-btn" type="button" aria-pressed="false">Mute</button>
    <input id="notify-check" type="checkbox" aria-label="Email alerts" checked />
    <input id="display-name" type="text" aria-label="Display name" value="Ada" />
    <button id="locked-btn" type="button" disabled>Locked Action</button>
  </main>
  <script>
    document.getElementById('faq-toggle').addEventListener('click', function () {
      const expanded = this.getAttribute('aria-expanded') === 'true';
      this.setAttribute('aria-expanded', String(!expanded));
      document.getElementById('faq-panel').hidden = expanded;
    });
  </script>
</body>
</html>`;

    let plannerText = '';
    let judgeText = '';

    const { client } = createScriptedLlmClient((messages, callIndex) => {
      const userText = extractTextFromMessage(messages[1]!);
      if (callIndex === 0) {
        plannerText = userText;
        const toggleMark = findMarkIdInTable(userText, 'Show Details');
        return {
          goal: 'Expand details accordion',
          expectedOutcome: 'Details toggle updates aria-expanded to true.',
          action: { kind: 'click', markId: toggleMark },
        };
      }
      if (callIndex === 1) {
        judgeText = userText;
        return {
          verdict: 'matched',
          explanation: 'Accordion expanded cleanly.',
        };
      }
      return {
        goal: 'Done',
        expectedOutcome: 'Done',
        action: { kind: 'done' },
      };
    });

    const target = await startTargetServer({
      kind: 'html',
      html: ariaFixture,
      sourcePath: 'aria.html',
    });
    const browser = await launchChromiumBrowser();

    try {
      const context = await browser.newContext({
        viewport: { width: 1280, height: 800 },
      });
      const page = await context.newPage();
      await page.goto(target.url, { waitUntil: 'load' });

      const result = await runAgenticUxProbe(page, {
        prompt: 'Settings page with accordion and preferences',
        llmClient: client,
        maxSteps: 2,
        baseUrl: target.url,
      });

      expect(result.report.stepsExecuted).toBe(1);
      expect(result.report.violations).toHaveLength(0);
      expect(plannerText).toContain('state[expanded=false]');
      expect(plannerText).toContain('state[selected=true]');
      expect(plannerText).toContain('state[pressed=false]');
      expect(plannerText).toContain('state[checked=true]');
      expect(plannerText).toContain('state[value="Ada"]');
      expect(plannerText).toContain('state[disabled]');
      expect(judgeText).toContain('auxiliary physical caliper telemetry');
      expect(judgeText).toContain('NOT automatic failure rules');
    } finally {
      await browser.close();
      await target.close();
    }
  });
});
