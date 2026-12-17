import type {
  EvalIssueForRepair,
  LlmClient,
  LlmContentPart,
  LlmMessage,
  LlmUsage,
} from '@prodivix/ai';
import type { ConsoleMessage, Dialog, Page } from 'playwright';
import {
  buildPngImagePart,
  clampScore,
  formatMarkedElementsTable,
  formatSpatialDiffsTable,
  isRecord,
  mergeLlmUsage,
  normalizeSeverity,
  readString,
} from './judges/shared.js';
import {
  extractPageStructure,
  removeSomOverlay,
  renderSomOverlay,
} from './somOverlay.js';
import { computeSpatialDiff } from './spatialDiff.js';
import type {
  AgenticBrowserAction,
  AgenticBrowserActionKind,
  AgenticStepRecord,
  AgenticStepVerdict,
  AgenticUxReport,
  AgenticViolationKind,
  EvalSeverity,
  MarkedElement,
  SpatialElementDiff,
} from './types.js';

export type RunAgenticUxProbeOptions = {
  prompt: string;
  llmClient: LlmClient;
  maxSteps?: number;
  captureStepScreenshots?: boolean;
  baseUrl?: string;
};

export type RunAgenticUxProbeResult = {
  report: AgenticUxReport;
  usage?: LlmUsage;
};

type RawPlanResponse = {
  goal?: string;
  expectedOutcome?: string;
  action: {
    kind: string;
    markId?: string;
    text?: string;
    key?: string;
    viewport?: { width?: number; height?: number };
  };
};

type RawJudgeResponse = {
  verdict: string;
  violationKind?: string;
  severity?: string;
  explanation?: string;
};

const ACTION_KINDS: ReadonlySet<string> = new Set([
  'click',
  'fill',
  'press',
  'hover',
  'resize',
  'done',
]);

const VERDICTS: ReadonlySet<string> = new Set([
  'matched',
  'violation',
  'blocked',
]);

const VIOLATION_KINDS: ReadonlySet<string> = new Set([
  'dead-control',
  'unexpected-element-jump',
  'control-mismatch',
  'focus-lost',
  'state-broken',
  'other',
]);

function isActionKind(value: unknown): value is AgenticBrowserActionKind {
  return typeof value === 'string' && ACTION_KINDS.has(value);
}

function isVerdict(value: unknown): value is AgenticStepVerdict {
  return typeof value === 'string' && VERDICTS.has(value);
}

function isViolationKind(value: unknown): value is AgenticViolationKind {
  return typeof value === 'string' && VIOLATION_KINDS.has(value);
}

function validatePlanPayload(value: unknown): value is RawPlanResponse {
  if (!isRecord(value) || !isRecord(value.action)) return false;
  return isActionKind(value.action.kind);
}

function validateJudgePayload(value: unknown): value is RawJudgeResponse {
  if (!isRecord(value)) return false;
  return isVerdict(value.verdict);
}

function normalizeAction(raw: RawPlanResponse['action']): AgenticBrowserAction {
  const kind: AgenticBrowserActionKind = isActionKind(raw.kind)
    ? raw.kind
    : 'done';
  const markId = readString(raw as Record<string, unknown>, 'markId');
  const text = typeof raw.text === 'string' ? raw.text : undefined;
  const key = readString(raw as Record<string, unknown>, 'key');

  let viewport: { width: number; height: number } | undefined;
  if (isRecord(raw.viewport)) {
    const rawW = raw.viewport.width;
    const rawH = raw.viewport.height;
    if (
      typeof rawW === 'number' &&
      Number.isFinite(rawW) &&
      typeof rawH === 'number' &&
      Number.isFinite(rawH)
    ) {
      viewport = {
        width: Math.max(280, Math.min(2560, Math.round(rawW))),
        height: Math.max(320, Math.min(1800, Math.round(rawH))),
      };
    }
  }

  return {
    kind,
    ...(markId ? { markId } : {}),
    ...(text !== undefined ? { text } : {}),
    ...(key ? { key } : {}),
    ...(viewport ? { viewport } : {}),
  };
}

/**
 * Maps an agentic UX violation kind to the corresponding repair category
 * expected by `@prodivix/ai`'s `refineWebsiteFromEval`.
 */
export function mapAgenticViolationToRepairCategory(
  kind: AgenticViolationKind | undefined,
  consoleErrorsAdded: readonly string[] = []
): EvalIssueForRepair['category'] {
  if (consoleErrorsAdded.length > 0 && kind === 'state-broken') {
    return 'runtime';
  }
  switch (kind) {
    case 'dead-control':
      return 'bloat';
    case 'focus-lost':
      return 'wcag';
    case 'state-broken':
      return consoleErrorsAdded.length > 0 ? 'runtime' : 'layout';
    case 'unexpected-element-jump':
    case 'control-mismatch':
    case 'other':
    case undefined:
      return 'layout';
  }
}

/**
 * Computes a 0–100 score from recorded agentic walkthrough steps.
 */
export function scoreAgenticSteps(steps: readonly AgenticStepRecord[]): number {
  let penalty = 0;
  for (const step of steps) {
    if (step.verdict === 'matched') continue;
    const severity: EvalSeverity = step.severity ?? 'moderate';
    switch (severity) {
      case 'critical':
        penalty += 30;
        break;
      case 'serious':
        penalty += 20;
        break;
      case 'moderate':
        penalty += 12;
        break;
      case 'minor':
        penalty += 6;
        break;
    }
  }
  return clampScore(100 - penalty);
}

function filterSignificantShifts(
  diffs: readonly SpatialElementDiff[]
): SpatialElementDiff[] {
  return diffs.filter(
    (diff) =>
      diff.status === 'added' ||
      diff.status === 'removed' ||
      diff.shiftMagnitude >= 8 ||
      Math.abs(diff.dw) >= 12 ||
      Math.abs(diff.dh) >= 12
  );
}

async function captureSomPngBase64(
  page: Page,
  elements: readonly MarkedElement[]
): Promise<string> {
  await renderSomOverlay(page, elements);
  try {
    const buffer = await page.screenshot({ type: 'png', fullPage: false });
    return buffer.toString('base64');
  } finally {
    await removeSomOverlay(page);
  }
}

async function readPageStateSnapshot(page: Page): Promise<{
  activeKey: string;
  domSignature: string;
}> {
  return page.evaluate(() => {
    const active = document.activeElement;
    let activeKey = 'body';
    if (
      active &&
      active !== document.body &&
      active !== document.documentElement
    ) {
      activeKey =
        active.getAttribute('data-prodivix-mark-id') ??
        active.getAttribute('id') ??
        `${active.tagName.toLowerCase()}:${(active.textContent ?? '').trim().slice(0, 32)}`;
    }
    const bodyText = (document.body.innerText ?? '')
      .replace(/\s+/gu, ' ')
      .trim();
    const elementCount = document.body.querySelectorAll('*').length;
    const inputValues = Array.from(
      document.body.querySelectorAll('input, textarea, select')
    )
      .slice(0, 30)
      .map((node) => {
        if (node instanceof HTMLInputElement) {
          return node.type === 'checkbox' || node.type === 'radio'
            ? String(node.checked)
            : node.value;
        }
        if (
          node instanceof HTMLTextAreaElement ||
          node instanceof HTMLSelectElement
        ) {
          return node.value;
        }
        return '';
      })
      .join('|');
    const domSignature = `${elementCount}:${bodyText.length}:${inputValues}:${bodyText.slice(0, 240)}`;
    return { activeKey, domSignature };
  });
}

async function startMutationCounter(page: Page): Promise<void> {
  await page.evaluate(() => {
    const win = window as Window & {
      __prodivixAgenticProbe?: {
        observer: MutationObserver;
        mutationCount: number;
      };
    };
    win.__prodivixAgenticProbe?.observer.disconnect();
    const state = { mutationCount: 0 };
    const observer = new MutationObserver((records) => {
      for (const rec of records) {
        if (
          rec.type === 'attributes' &&
          (rec.attributeName === 'data-prodivix-mark-id' ||
            rec.attributeName === 'data-prodivix-kb-id')
        ) {
          continue;
        }
        state.mutationCount += 1;
      }
    });
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      characterData: true,
    });
    win.__prodivixAgenticProbe = {
      observer,
      get mutationCount() {
        return state.mutationCount;
      },
    };
  });
}

async function stopMutationCounter(page: Page): Promise<number> {
  return page.evaluate(() => {
    const win = window as Window & {
      __prodivixAgenticProbe?: {
        observer: MutationObserver;
        mutationCount: number;
      };
    };
    const probe = win.__prodivixAgenticProbe;
    if (!probe) return 0;
    probe.observer.disconnect();
    const count = probe.mutationCount;
    delete win.__prodivixAgenticProbe;
    return count;
  });
}

async function executeBrowserAction(
  page: Page,
  action: AgenticBrowserAction
): Promise<{ executed: boolean; executionError?: string }> {
  try {
    switch (action.kind) {
      case 'done':
        return { executed: true };

      case 'click': {
        if (!action.markId) {
          return {
            executed: false,
            executionError: 'Click action requires a target markId.',
          };
        }
        const locator = page
          .locator(`[data-prodivix-mark-id="${action.markId}"]`)
          .first();
        await locator.click({ timeout: 2500 });
        return { executed: true };
      }

      case 'fill': {
        if (!action.markId) {
          return {
            executed: false,
            executionError: 'Fill action requires a target markId.',
          };
        }
        const locator = page
          .locator(`[data-prodivix-mark-id="${action.markId}"]`)
          .first();
        await locator.fill(action.text ?? '', { timeout: 2500 });
        return { executed: true };
      }

      case 'hover': {
        if (!action.markId) {
          return {
            executed: false,
            executionError: 'Hover action requires a target markId.',
          };
        }
        const locator = page
          .locator(`[data-prodivix-mark-id="${action.markId}"]`)
          .first();
        await locator.hover({ timeout: 2500 });
        return { executed: true };
      }

      case 'press': {
        if (action.markId) {
          const locator = page
            .locator(`[data-prodivix-mark-id="${action.markId}"]`)
            .first();
          await locator.focus({ timeout: 2000 });
        }
        await page.keyboard.press(action.key ?? 'Enter');
        return { executed: true };
      }

      case 'resize': {
        const width = action.viewport?.width ?? 375;
        const height = action.viewport?.height ?? 812;
        await page.setViewportSize({ width, height });
        return { executed: true };
      }
    }
  } catch (err) {
    return {
      executed: false,
      executionError:
        err instanceof Error ? err.message.slice(0, 220) : 'Action failed',
    };
  }
}

function buildFallbackVerdict(input: {
  action: AgenticBrowserAction;
  executed: boolean;
  executionError?: string;
  domChanged: boolean;
  urlChanged: boolean;
  focusChanged: boolean;
  consoleErrorsAdded: readonly string[];
  significantShifts: readonly SpatialElementDiff[];
}): {
  verdict: AgenticStepVerdict;
  violationKind?: AgenticViolationKind;
  severity?: EvalSeverity;
  explanation: string;
} {
  if (!input.executed) {
    return {
      verdict: 'blocked',
      violationKind: 'state-broken',
      severity: 'serious',
      explanation: `Could not execute ${input.action.kind} action: ${input.executionError ?? 'unknown error'}.`,
    };
  }
  if (input.consoleErrorsAdded.length > 0) {
    return {
      verdict: 'violation',
      violationKind: 'state-broken',
      severity: 'serious',
      explanation: `Action triggered ${input.consoleErrorsAdded.length} console/page error(s): ${input.consoleErrorsAdded[0]}.`,
    };
  }
  if (
    input.action.kind === 'click' &&
    !input.domChanged &&
    !input.urlChanged &&
    !input.focusChanged
  ) {
    return {
      verdict: 'violation',
      violationKind: 'dead-control',
      severity: 'serious',
      explanation: `Clicking ${input.action.markId ?? 'target'} produced zero DOM, URL, or focus change.`,
    };
  }
  const hugeJump = input.significantShifts.find((s) => s.shiftMagnitude >= 80);
  if (hugeJump && input.action.kind !== 'resize') {
    return {
      verdict: 'violation',
      violationKind: 'unexpected-element-jump',
      severity: 'serious',
      explanation: `Element "${hugeJump.label}" jumped ${hugeJump.shiftMagnitude}px (Δx=${hugeJump.dx}, Δy=${hugeJump.dy}) after ${input.action.kind}.`,
    };
  }
  return {
    verdict: 'matched',
    explanation:
      'Observed behavior appeared consistent with expected interaction.',
  };
}

function formatHistorySummary(steps: readonly AgenticStepRecord[]): string {
  if (steps.length === 0) return 'None yet.';
  return steps
    .map(
      (s) =>
        `Step ${s.step}: goal="${s.goal}" action=${s.action.kind}(${s.action.markId ?? s.action.key ?? ''}) verdict=${s.verdict}`
    )
    .join('\n');
}

/**
 * Runs an Agentic Browser UX Evaluation (`Expect -> Act -> Observe -> Judge`) loop:
 * on each step, the multimodal LLM commits to a concrete `expectedOutcome` BEFORE
 * Playwright executes the action, eliminating hindsight bias when judging physical
 * DOM, focus, console, and bounding-box reality.
 */
export async function runAgenticUxProbe(
  page: Page,
  options: RunAgenticUxProbeOptions
): Promise<RunAgenticUxProbeResult> {
  const maxSteps = Math.max(1, Math.min(15, options.maxSteps ?? 5));
  const captureStepScreenshots = options.captureStepScreenshots ?? false;
  const steps: AgenticStepRecord[] = [];
  const usages: Array<LlmUsage | undefined> = [];

  const capturedConsoleErrors: string[] = [];
  const onConsole = (msg: ConsoleMessage): void => {
    if (msg.type() === 'error') {
      capturedConsoleErrors.push(msg.text().slice(0, 240));
    }
  };
  const onPageError = (err: Error): void => {
    capturedConsoleErrors.push(err.message.slice(0, 240));
  };
  const onDialog = (dialog: Dialog): void => {
    void dialog.dismiss().catch(() => undefined);
  };

  page.on('console', onConsole);
  page.on('pageerror', onPageError);
  page.on('dialog', onDialog);

  const initialOrigin = (() => {
    try {
      return new URL(options.baseUrl ?? page.url()).origin;
    } catch {
      return '';
    }
  })();

  try {
    for (let step = 1; step <= maxSteps; step += 1) {
      const beforeStruct = await extractPageStructure(page);
      if (beforeStruct.markedElements.length === 0) {
        break;
      }
      const beforeSomBase64 = await captureSomPngBase64(
        page,
        beforeStruct.markedElements
      );

      // Phase 1 — EXPECT: choose next realistic user action and commit to expectedOutcome BEFORE acting.
      const planParts: LlmContentPart[] = [
        {
          type: 'text',
          text: [
            `Website user request:\n"""${options.prompt}"""`,
            '',
            `Agentic UX Walkthrough — Step ${step} of ${maxSteps}.`,
            'Prior steps taken:',
            formatHistorySummary(steps),
            '',
            'Current Set-of-Mark elements (with live ARIA & control states such as expanded/selected/checked/pressed/disabled/value):',
            formatMarkedElementsTable(beforeStruct.markedElements, 70),
            '',
            'Pick ONE realistic user action to test an important interactive control or layout behavior that has NOT been tested yet (or return action.kind="done" if key interactions are covered).',
            'IMPORTANT: Explicitly commit to `expectedOutcome` BEFORE acting — describe both what SHOULD happen and what unrelated UI elements SHOULD remain stable.',
            '',
            'Respond with STRICT JSON:',
            '{ "goal": "short user goal", "expectedOutcome": "precise pre-action expectation", "action": { "kind": "click" | "fill" | "press" | "hover" | "resize" | "done", "markId": "M1", "text": "optional for fill", "key": "optional for press", "viewport": { "width": 375, "height": 812 } } }',
          ].join('\n'),
        },
        buildPngImagePart(beforeSomBase64),
      ];

      const planMessages: LlmMessage[] = [
        {
          role: 'system',
          content:
            'You are an exploratory UX tester operating a real browser via Set-of-Mark IDs. Always commit to a crisp pre-action expectation before acting. Return only valid JSON.',
        },
        { role: 'user', content: planParts },
      ];

      let planData: RawPlanResponse;
      try {
        const planResult =
          await options.llmClient.completeJson<RawPlanResponse>({
            messages: planMessages,
            temperature: 0.1,
            validate: validatePlanPayload,
          });
        planData = planResult.data;
        usages.push(planResult.response.usage);
      } catch {
        break;
      }

      const action = normalizeAction(planData.action);
      if (action.kind === 'done') {
        break;
      }

      const goal =
        readString(planData as unknown as Record<string, unknown>, 'goal') ??
        `Test ${action.kind} on ${action.markId ?? 'page'}`;
      const expectedOutcome =
        readString(
          planData as unknown as Record<string, unknown>,
          'expectedOutcome'
        ) ??
        `Expected ${action.kind} to update the targeted widget cleanly without breaking surrounding layout.`;

      // Phase 2 & 3 — ACT & OBSERVE physical reality in Playwright.
      const beforeUrl = page.url();
      const beforeState = await readPageStateSnapshot(page);
      const beforeErrorCount = capturedConsoleErrors.length;
      await startMutationCounter(page);

      const execResult = await executeBrowserAction(page, action);
      await page.waitForTimeout(160);

      const afterUrl = page.url();
      const urlChanged = afterUrl !== beforeUrl;
      const navigatedToNewDoc =
        afterUrl.split('#')[0] !== beforeUrl.split('#')[0];

      const mutationCount = navigatedToNewDoc
        ? 0
        : await stopMutationCounter(page).catch(() => 0);
      const afterState = await readPageStateSnapshot(page).catch(() => ({
        activeKey: beforeState.activeKey,
        domSignature: beforeState.domSignature,
      }));
      const afterStruct = await extractPageStructure(page);
      const afterSomBase64 = await captureSomPngBase64(
        page,
        afterStruct.markedElements
      );

      const domChanged =
        mutationCount > 0 ||
        afterState.domSignature !== beforeState.domSignature;
      const focusChanged = afterState.activeKey !== beforeState.activeKey;
      const consoleErrorsAdded = capturedConsoleErrors.slice(beforeErrorCount);
      const allDiffs = computeSpatialDiff(
        beforeStruct.markedElements,
        afterStruct.markedElements
      );
      const significantShifts = filterSignificantShifts(allDiffs);

      // Phase 4 — JUDGE physical observations strictly against pre-action expectation.
      let verdict: AgenticStepVerdict;
      let violationKind: AgenticViolationKind | undefined;
      let severity: EvalSeverity | undefined;
      let explanation: string;

      if (!execResult.executed) {
        const blocked = buildFallbackVerdict({
          action,
          executed: false,
          ...(execResult.executionError
            ? { executionError: execResult.executionError }
            : {}),
          domChanged,
          urlChanged,
          focusChanged,
          consoleErrorsAdded,
          significantShifts,
        });
        verdict = blocked.verdict;
        violationKind = blocked.violationKind;
        severity = blocked.severity;
        explanation = blocked.explanation;
      } else {
        const judgeParts: LlmContentPart[] = [
          {
            type: 'text',
            text: [
              `Step ${step} Goal: ${goal}`,
              `Committed Pre-Action Expectation: ${expectedOutcome}`,
              `Action Executed: ${JSON.stringify(action)}`,
              '',
              'Measured Physical Observations (Playwright ground truth):',
              `- executed: ${execResult.executed}`,
              `- domChanged: ${domChanged} (mutations: ${mutationCount})`,
              `- urlChanged: ${urlChanged} (${beforeUrl} -> ${afterUrl})`,
              `- focusChanged: ${focusChanged} (${beforeState.activeKey} -> ${afterState.activeKey})`,
              `- consoleErrorsAdded: ${consoleErrorsAdded.length > 0 ? consoleErrorsAdded.join(' | ') : 'none'}`,
              `- auxiliary physical caliper telemetry — significantShifts (${significantShifts.length}; helper measurements to detect subtle jitter or element teleportation, NOT automatic failure rules — normal reflows like opening an accordion, dropdown, or drawer are expected):`,
              significantShifts.length > 0
                ? formatSpatialDiffsTable(significantShifts, 30)
                : '  (none)',
              '',
              'Compare the attached BEFORE (image 1) and AFTER (image 2) Set-of-Mark screenshots plus the auxiliary physical caliper telemetry strictly against the Committed Pre-Action Expectation.',
              'Flag a "violation" if the control did nothing (dead-control), teleported/displaced unrelated elements (unexpected-element-jump), hid/changed the wrong UI (control-mismatch), broke focus (focus-lost), or threw runtime errors/corrupted state (state-broken).',
              '',
              'Respond with STRICT JSON:',
              '{ "verdict": "matched" | "violation" | "blocked", "violationKind": "dead-control" | "unexpected-element-jump" | "control-mismatch" | "focus-lost" | "state-broken" | "other", "severity": "critical" | "serious" | "moderate" | "minor", "explanation": "concise grounded explanation" }',
            ].join('\n'),
          },
          buildPngImagePart(beforeSomBase64),
          buildPngImagePart(afterSomBase64),
        ];

        const judgeMessages: LlmMessage[] = [
          {
            role: 'system',
            content:
              'You are an impartial UX judge comparing pre-action expectations against real Playwright browser telemetry and before/after screenshots. Never rationalize away broken controls or unexpected element jumps. Return only valid JSON.',
          },
          { role: 'user', content: judgeParts },
        ];

        try {
          const judgeResult =
            await options.llmClient.completeJson<RawJudgeResponse>({
              messages: judgeMessages,
              temperature: 0.1,
              validate: validateJudgePayload,
            });
          usages.push(judgeResult.response.usage);

          const data = judgeResult.data;
          verdict = isVerdict(data.verdict) ? data.verdict : 'matched';
          if (verdict !== 'matched') {
            violationKind = isViolationKind(data.violationKind)
              ? data.violationKind
              : 'other';
            severity = normalizeSeverity(data.severity, 'moderate');
          }
          explanation =
            readString(
              data as unknown as Record<string, unknown>,
              'explanation'
            ) ??
            (verdict === 'matched'
              ? 'Observed UI transition matched pre-action expectation.'
              : 'Observed UI behavior violated pre-action expectation.');
        } catch {
          const fallback = buildFallbackVerdict({
            action,
            executed: execResult.executed,
            domChanged,
            urlChanged,
            focusChanged,
            consoleErrorsAdded,
            significantShifts,
          });
          verdict = fallback.verdict;
          violationKind = fallback.violationKind;
          severity = fallback.severity;
          explanation = fallback.explanation;
        }
      }

      steps.push({
        step,
        goal,
        expectedOutcome,
        action,
        executed: execResult.executed,
        ...(execResult.executionError
          ? { executionError: execResult.executionError }
          : {}),
        domChanged,
        urlChanged,
        focusChanged,
        consoleErrorsAdded,
        significantShifts,
        verdict,
        ...(violationKind ? { violationKind } : {}),
        ...(severity ? { severity } : {}),
        explanation,
        ...(captureStepScreenshots
          ? {
              beforeScreenshotBase64: beforeSomBase64,
              afterScreenshotBase64: afterSomBase64,
            }
          : {}),
      });

      // Keep subsequent walkthrough steps on the evaluated site if a click navigated off-origin.
      if (navigatedToNewDoc && options.baseUrl) {
        const currentOrigin = (() => {
          try {
            return new URL(afterUrl).origin;
          } catch {
            return '';
          }
        })();
        if (initialOrigin && currentOrigin !== initialOrigin) {
          await page
            .goto(options.baseUrl, { waitUntil: 'load', timeout: 15_000 })
            .catch(() => undefined);
        }
      }
    }
  } finally {
    page.off('console', onConsole);
    page.off('pageerror', onPageError);
    page.off('dialog', onDialog);
  }

  const violations = steps.filter(
    (s) => s.verdict === 'violation' || s.verdict === 'blocked'
  );
  const report: AgenticUxReport = {
    stepsExecuted: steps.length,
    score: scoreAgenticSteps(steps),
    steps,
    violations,
  };
  const usage = mergeLlmUsage(usages);

  return {
    report,
    ...(usage ? { usage } : {}),
  };
}
