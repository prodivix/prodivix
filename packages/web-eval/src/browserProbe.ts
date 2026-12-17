import type { LlmClient, LlmUsage } from '@prodivix/ai';
import type { PirDocument } from '@prodivix/code-pir';
import { chromium, type Browser, type Page } from 'playwright';
import { runAgenticUxProbe } from './agenticProbe.js';
import { runDeadUiProbe } from './deadUiProbe.js';
import {
  extractPageStructure,
  removeEditDiffOverlay,
  removeSomOverlay,
  renderEditDiffOverlay,
  renderSomOverlay,
} from './somOverlay.js';
import { computeSpatialDiff, detectOverlaps } from './spatialDiff.js';
import {
  buildDeterministicWcagSemanticFindings,
  runAxeProbe,
  runKeyboardAndStructureAudit,
} from './wcagProbe.js';
import type {
  AgenticUxReport,
  BrowserProbeResult,
  EvalScreenshots,
  EvalViewport,
  MarkedElement,
  RuntimeHealthReport,
  SpatialElementDiff,
  ViewportProbeSnapshot,
} from './types.js';

export async function launchChromiumBrowser(
  executablePath?: string
): Promise<Browser> {
  const trimmedPath = executablePath?.trim();
  if (trimmedPath) {
    return chromium.launch({ headless: true, executablePath: trimmedPath });
  }
  try {
    return await chromium.launch({ headless: true });
  } catch (primaryErr) {
    const fallbackChannels: Array<'chrome' | 'msedge'> = ['chrome', 'msedge'];
    for (const channel of fallbackChannels) {
      try {
        return await chromium.launch({ headless: true, channel });
      } catch {
        // Try next available system browser channel.
      }
    }
    throw primaryErr;
  }
}

async function navigateResilient(page: Page, url: string): Promise<void> {
  try {
    await page.goto(url, { waitUntil: 'networkidle', timeout: 15_000 });
  } catch {
    await page.goto(url, { waitUntil: 'load', timeout: 15_000 });
  }
  await page.waitForTimeout(120);
}

async function capturePngBase64(page: Page): Promise<string> {
  const buffer = await page.screenshot({
    type: 'png',
    fullPage: false,
  });
  return buffer.toString('base64');
}

function scoreRuntimeHealth(input: {
  consoleErrors: readonly string[];
  pageErrors: readonly string[];
  failedRequests: readonly string[];
  brokenImages: number;
  visibleTextLength: number;
  renderedElementCount: number;
  blankRender: boolean;
}): RuntimeHealthReport {
  const penalty =
    input.pageErrors.length * 25 +
    input.consoleErrors.length * 10 +
    input.failedRequests.length * 8 +
    input.brokenImages * 12;

  const rawScore = Math.max(0, Math.min(100, Math.round(100 - penalty)));
  const score = input.blankRender ? Math.min(20, rawScore) : rawScore;

  return {
    score,
    consoleErrors: [...input.consoleErrors],
    pageErrors: [...input.pageErrors],
    failedRequests: [...input.failedRequests],
    brokenImages: input.brokenImages,
    visibleTextLength: input.visibleTextLength,
    renderedElementCount: input.renderedElementCount,
    blankRender: input.blankRender,
  };
}

export type RunBrowserProbesOptions = {
  targetUrl: string;
  beforeUrl?: string;
  pir?: PirDocument;
  viewports: readonly EvalViewport[];
  runDeadUiProbe: boolean;
  runKeyboardProbe: boolean;
  includeScreenshots: boolean;
  maxInteractiveProbes: number;
  prompt?: string;
  llmClient?: LlmClient;
  runAgenticProbe?: boolean;
  maxAgentSteps?: number;
  captureAgenticStepScreenshots?: boolean;
  chromiumExecutablePath?: string;
};

/**
 * Executes the full Playwright multi-viewport browser probe pipeline:
 * runtime health, clean + SoM screenshots, WCAG axe-core + keyboard audit,
 * dead/fake UI click probing, overlap detection, and optional before/after spatial diff.
 */
export async function runBrowserProbes(
  options: RunBrowserProbesOptions
): Promise<BrowserProbeResult> {
  const browser = await launchChromiumBrowser(options.chromiumExecutablePath);
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  const failedRequests: string[] = [];
  let maxBrokenImages = 0;

  const viewportSnapshots: ViewportProbeSnapshot[] = [];
  const screenshots: EvalScreenshots = {};
  let editDiffs: SpatialElementDiff[] | undefined;

  try {
    // Optional BEFORE snapshot on primary viewport for Edit Locality spatial diff.
    let beforePrimaryElements: MarkedElement[] | undefined;
    const primarySpec = options.viewports[0] ?? {
      name: 'desktop',
      width: 1440,
      height: 900,
    };

    if (options.beforeUrl) {
      const beforeContext = await browser.newContext({
        viewport: { width: primarySpec.width, height: primarySpec.height },
      });
      try {
        const beforePage = await beforeContext.newPage();
        await navigateResilient(beforePage, options.beforeUrl);
        const beforeExtracted = await extractPageStructure(beforePage);
        beforePrimaryElements = beforeExtracted.markedElements;
      } finally {
        await beforeContext.close();
      }
    }

    let wcagAxeViolations: BrowserProbeResult['wcagAxeViolations'] = [];
    let keyboardAudit: BrowserProbeResult['keyboardAudit'] = {
      tabStepsTested: 0,
      focusVisibleRatio: 1,
      trapped: false,
      skippedHeadingLevels: [],
      undersizedTouchTargets: [],
    };
    let deterministicSemanticFindings: BrowserProbeResult['deterministicSemanticFindings'] =
      [];
    let interactionJumps: BrowserProbeResult['interactionJumps'] = [];

    for (let index = 0; index < options.viewports.length; index += 1) {
      const vp = options.viewports[index]!;
      const isPrimary = index === 0;
      const context = await browser.newContext({
        viewport: { width: vp.width, height: vp.height },
      });

      try {
        const page = await context.newPage();

        if (isPrimary) {
          page.on('console', (msg) => {
            if (msg.type() === 'error') {
              consoleErrors.push(msg.text().slice(0, 300));
            }
          });
          page.on('pageerror', (err) => {
            pageErrors.push(err.message.slice(0, 300));
          });
          page.on('requestfailed', (req) => {
            const url = req.url();
            if (url.endsWith('/favicon.ico')) return;
            const reason = req.failure()?.errorText ?? 'request failed';
            failedRequests.push(
              `${req.method()} ${url} (${reason})`.slice(0, 300)
            );
          });
          page.on('response', (res) => {
            const url = res.url();
            if (url.endsWith('/favicon.ico')) return;
            if (res.status() >= 400) {
              failedRequests.push(`HTTP ${res.status()} ${url}`.slice(0, 300));
            }
          });
        }

        await navigateResilient(page, options.targetUrl);

        let cleanScreenshotBase64: string | undefined;
        if (options.includeScreenshots) {
          cleanScreenshotBase64 = await capturePngBase64(page);
          if (
            vp.name === 'desktop' ||
            (isPrimary && !screenshots.desktopCleanBase64)
          ) {
            screenshots.desktopCleanBase64 = cleanScreenshotBase64;
          } else if (vp.name === 'mobile') {
            screenshots.mobileCleanBase64 = cleanScreenshotBase64;
          }
        }

        const extracted = await extractPageStructure(page);
        if (extracted.brokenImages > maxBrokenImages) {
          maxBrokenImages = extracted.brokenImages;
        }

        let somScreenshotBase64: string | undefined;
        if (options.includeScreenshots) {
          await renderSomOverlay(page, extracted.markedElements);
          somScreenshotBase64 = await capturePngBase64(page);
          await removeSomOverlay(page);
          if (
            vp.name === 'desktop' ||
            (isPrimary && !screenshots.desktopSomBase64)
          ) {
            screenshots.desktopSomBase64 = somScreenshotBase64;
          } else if (vp.name === 'mobile') {
            screenshots.mobileSomBase64 = somScreenshotBase64;
          }
        }

        let markedElements = extracted.markedElements;

        if (isPrimary) {
          // Compute before/after spatial diff & capture visual diff overlay before clicking.
          if (beforePrimaryElements) {
            editDiffs = computeSpatialDiff(
              beforePrimaryElements,
              markedElements
            );
            if (options.includeScreenshots) {
              await renderEditDiffOverlay(page, editDiffs);
              screenshots.editDiffBase64 = await capturePngBase64(page);
              await removeEditDiffOverlay(page);
            }
          }

          // WCAG axe-core + keyboard + touch target audit.
          wcagAxeViolations = await runAxeProbe(page);
          keyboardAudit = await runKeyboardAndStructureAudit(page, {
            runKeyboardProbe: options.runKeyboardProbe,
          });

          // Dead / Fake UI probe & interaction jump measurement.
          if (options.runDeadUiProbe) {
            const deadResult = await runDeadUiProbe(page, markedElements, {
              baseUrl: options.targetUrl,
              maxInteractiveProbes: options.maxInteractiveProbes,
              ...(options.pir ? { pir: options.pir } : {}),
            });
            markedElements = deadResult.markedElements;
            interactionJumps = deadResult.interactionJumps;
          }
        }

        const overlaps = detectOverlaps(markedElements);
        const snapshot: ViewportProbeSnapshot = {
          viewport: vp,
          overflow: {
            viewport: vp.name,
            hasHorizontalOverflow: extracted.overflowPx > 2,
            overflowPx: extracted.overflowPx,
          },
          markedElements,
          domSnapshots: extracted.domSnapshots,
          overlaps,
          ...(cleanScreenshotBase64 ? { cleanScreenshotBase64 } : {}),
          ...(somScreenshotBase64 ? { somScreenshotBase64 } : {}),
          scrollHeight: extracted.scrollHeight,
          visibleTextLength: extracted.visibleTextLength,
          renderedElementCount: extracted.renderedElementCount,
          hasMainLandmark: extracted.hasMainLandmark,
          headingCount: extracted.headingCount,
          h1Count: extracted.h1Count,
          positiveTabindexCount: extracted.positiveTabindexCount,
          altAuditItems: extracted.altAuditItems,
        };

        if (isPrimary) {
          deterministicSemanticFindings =
            buildDeterministicWcagSemanticFindings(snapshot, markedElements);
        }

        viewportSnapshots.push(snapshot);
      } finally {
        await context.close();
      }
    }

    const primaryViewport = viewportSnapshots[0];
    if (!primaryViewport) {
      throw new Error(
        'At least one viewport is required to run browser probes.'
      );
    }

    const primaryVisibleTextLength = primaryViewport.visibleTextLength ?? 0;
    const primaryRenderedElementCount =
      primaryViewport.renderedElementCount ??
      primaryViewport.markedElements.length;
    const blankRender =
      primaryViewport.markedElements.length === 0 &&
      primaryVisibleTextLength < 5;

    const runtime = scoreRuntimeHealth({
      consoleErrors,
      pageErrors,
      failedRequests,
      brokenImages: maxBrokenImages,
      visibleTextLength: primaryVisibleTextLength,
      renderedElementCount: primaryRenderedElementCount,
      blankRender,
    });

    let agenticUx: AgenticUxReport | undefined;
    let agenticUsage: LlmUsage | undefined;
    if (options.runAgenticProbe && options.llmClient) {
      const agentContext = await browser.newContext({
        viewport: { width: primarySpec.width, height: primarySpec.height },
      });
      try {
        const agentPage = await agentContext.newPage();
        await navigateResilient(agentPage, options.targetUrl);
        const agentResult = await runAgenticUxProbe(agentPage, {
          prompt: options.prompt ?? '',
          llmClient: options.llmClient,
          ...(options.maxAgentSteps !== undefined
            ? { maxSteps: options.maxAgentSteps }
            : {}),
          ...(options.captureAgenticStepScreenshots !== undefined
            ? { captureStepScreenshots: options.captureAgenticStepScreenshots }
            : {}),
          baseUrl: options.targetUrl,
        });
        agenticUx = agentResult.report;
        agenticUsage = agentResult.usage;
      } finally {
        await agentContext.close();
      }
    }

    return {
      primaryViewport,
      viewportSnapshots,
      wcagAxeViolations,
      keyboardAudit,
      deterministicSemanticFindings,
      interactionJumps,
      runtime,
      screenshots,
      ...(editDiffs ? { editDiffs } : {}),
      ...(agenticUx ? { agenticUx } : {}),
      ...(agenticUsage ? { agenticUsage } : {}),
    };
  } finally {
    await browser.close();
  }
}
