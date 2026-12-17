import fs from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
import type { Page } from 'playwright';
import { DIFF_OVERLAY_ID, SOM_OVERLAY_ID } from './somOverlay.js';
import type {
  AxeViolation,
  EvalSeverity,
  KeyboardAuditReport,
  MarkedElement,
  UndersizedTouchTarget,
  ViewportProbeSnapshot,
  WcagSemanticFinding,
} from './types.js';

const localRequire = createRequire(import.meta.url);
let cachedAxeSource: string | null = null;

async function loadAxeCoreSource(): Promise<string> {
  if (cachedAxeSource !== null) {
    return cachedAxeSource;
  }
  let resolvedPath: string;
  try {
    resolvedPath = localRequire.resolve('axe-core/axe.min.js');
  } catch {
    const mainPath = localRequire.resolve('axe-core');
    resolvedPath = path.join(path.dirname(mainPath), 'axe.min.js');
  }
  cachedAxeSource = await fs.readFile(resolvedPath, 'utf8');
  return cachedAxeSource;
}

function normalizeImpact(impact: string | null | undefined): EvalSeverity {
  switch (impact) {
    case 'critical':
    case 'serious':
    case 'moderate':
    case 'minor':
      return impact;
    default:
      return 'moderate';
  }
}

type RawAxeNode = {
  target: Array<string | string[]>;
  html: string;
};

type RawAxeViolation = {
  id: string;
  impact?: string | null;
  description: string;
  helpUrl: string;
  nodes: RawAxeNode[];
};

type AxeGlobalWindow = Window & {
  axe?: {
    run: (
      context: { exclude: string[][] },
      options: { runOnly: { type: 'tag'; values: string[] } }
    ) => Promise<{ violations: RawAxeViolation[] }>;
  };
};

/**
 * Injects local `axe-core` offline into the Playwright page and runs WCAG 2.0/2.1/2.2 A/AA checks.
 */
export async function runAxeProbe(page: Page): Promise<AxeViolation[]> {
  const axeSource = await loadAxeCoreSource();
  await page.addScriptTag({ content: axeSource });

  const rawViolations = await page.evaluate(
    async ({ somId, diffId }) => {
      const win = window as AxeGlobalWindow;
      if (!win.axe) {
        return [];
      }
      const results = await win.axe.run(
        { exclude: [[`#${somId}`], [`#${diffId}`]] },
        {
          runOnly: {
            type: 'tag',
            values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'],
          },
        }
      );

      return results.violations.map((violation) => ({
        id: violation.id,
        impact: violation.impact ?? 'moderate',
        description: violation.description,
        helpUrl: violation.helpUrl,
        nodes: violation.nodes.map((node) => {
          const flatTargets = node.target.flatMap((entry) =>
            Array.isArray(entry) ? entry : [entry]
          );
          let markId: string | undefined;
          let pirNodeId: string | undefined;
          const firstSelector = flatTargets[0];
          if (firstSelector) {
            try {
              const matched = document.querySelector(firstSelector);
              if (matched) {
                const directOrNearestMark =
                  matched.getAttribute('data-prodivix-mark-id') ??
                  matched
                    .closest('[data-prodivix-mark-id]')
                    ?.getAttribute('data-prodivix-mark-id') ??
                  undefined;
                const directOrNearestPir =
                  matched.getAttribute('data-pir-id') ??
                  matched
                    .closest('[data-pir-id]')
                    ?.getAttribute('data-pir-id') ??
                  undefined;
                markId = directOrNearestMark;
                pirNodeId = directOrNearestPir;
              }
            } catch {
              // Complex/shadow selector cannot be queried directly; omit mapping.
            }
          }
          return {
            target: flatTargets,
            html: node.html.slice(0, 260),
            ...(markId ? { markId } : {}),
            ...(pirNodeId ? { pirNodeId } : {}),
          };
        }),
      }));
    },
    { somId: SOM_OVERLAY_ID, diffId: DIFF_OVERLAY_ID }
  );

  return rawViolations.map((violation) => ({
    id: violation.id,
    impact: normalizeImpact(violation.impact),
    description: violation.description,
    helpUrl: violation.helpUrl,
    nodes: violation.nodes,
  }));
}

type FocusBaseline = {
  outlineStyle: string;
  outlineWidth: string;
  boxShadow: string;
  borderColor: string;
  backgroundColor: string;
  textDecorationLine: string;
};

/**
 * Runs a real Tab-key navigation loop checking focus visibility, focus traps,
 * skipped heading levels, and WCAG 2.2 minimum 24x24px target size.
 */
export async function runKeyboardAndStructureAudit(
  page: Page,
  options: { runKeyboardProbe: boolean }
): Promise<KeyboardAuditReport> {
  const staticChecks = await page.evaluate(
    ({ somId, diffId }) => {
      const isVisible = (el: Element): boolean => {
        if (
          el.closest(`#${somId}`) ||
          el.closest(`#${diffId}`) ||
          el.hasAttribute('hidden')
        ) {
          return false;
        }
        const style = window.getComputedStyle(el);
        if (
          style.display === 'none' ||
          style.visibility === 'hidden' ||
          Number.parseFloat(style.opacity || '1') <= 0.01
        ) {
          return false;
        }
        const rect = el.getBoundingClientRect();
        return rect.width >= 1 && rect.height >= 1;
      };

      const buildSimpleSelector = (el: Element): string => {
        const id = el.getAttribute('id');
        if (id && /^[A-Za-z_][A-Za-z0-9_-]*$/u.test(id)) return `#${id}`;
        const pirId = el.getAttribute('data-pir-id');
        if (pirId) return `[data-pir-id="${pirId.replaceAll('"', '\\"')}"]`;
        const markId = el.getAttribute('data-prodivix-mark-id');
        if (markId) return `[data-prodivix-mark-id="${markId}"]`;
        return el.tagName.toLowerCase();
      };

      // Heading level order audit (h1 -> h3 skips h2).
      const headings = Array.from(
        document.querySelectorAll('h1, h2, h3, h4, h5, h6')
      ).filter(isVisible);
      const skippedHeadingLevels: string[] = [];
      let prevLevel = 0;
      for (const heading of headings) {
        const level = Number.parseInt(heading.tagName.slice(1), 10);
        if (prevLevel > 0 && level > prevLevel + 1) {
          skippedHeadingLevels.push(
            `h${prevLevel} -> h${level} (skipped h${prevLevel + 1})`
          );
        }
        prevLevel = level;
      }

      // WCAG 2.2 SC 2.5.8 Target Size (Minimum): 24x24 CSS px for standalone controls.
      const touchSelectors = [
        'button',
        'input:not([type="hidden"])',
        'select',
        'a[href]',
        '[role="button"]',
        '[role="link"]',
        '[role="tab"]',
      ].join(',');

      const undersizedTouchTargets: UndersizedTouchTarget[] = [];
      document.querySelectorAll(touchSelectors).forEach((el) => {
        if (!isVisible(el)) return;
        const tag = el.tagName.toLowerCase();
        // Honor WCAG 2.2 inline text-link exception inside prose blocks.
        if (tag === 'a') {
          const style = window.getComputedStyle(el);
          const inProse = el.closest('p, dd, blockquote') !== null;
          if (inProse && style.display === 'inline') {
            return;
          }
        }
        const rect = el.getBoundingClientRect();
        const width = Math.round(rect.width);
        const height = Math.round(rect.height);
        if (width < 24 || height < 24) {
          const markId = el.getAttribute('data-prodivix-mark-id') ?? undefined;
          undersizedTouchTargets.push({
            ...(markId ? { markId } : {}),
            selector: buildSimpleSelector(el),
            width,
            height,
          });
        }
      });

      // Prepare focusable elements and snapshot their unfocused visual styles.
      const focusableSelector = [
        'a[href]',
        'button:not([disabled])',
        'input:not([disabled]):not([type="hidden"])',
        'select:not([disabled])',
        'textarea:not([disabled])',
        'summary',
        '[tabindex]:not([tabindex="-1"])',
      ].join(',');

      const focusables = Array.from(
        document.querySelectorAll(focusableSelector)
      ).filter(isVisible);

      const baselines: Record<string, FocusBaseline> = {};
      focusables.forEach((el, idx) => {
        const kbId = `kb_${idx + 1}`;
        el.setAttribute('data-prodivix-kb-id', kbId);
        const style = window.getComputedStyle(el);
        baselines[kbId] = {
          outlineStyle: style.outlineStyle,
          outlineWidth: style.outlineWidth,
          boxShadow: style.boxShadow,
          borderColor: style.borderColor,
          backgroundColor: style.backgroundColor,
          textDecorationLine: style.textDecorationLine,
        };
      });

      return {
        skippedHeadingLevels,
        undersizedTouchTargets: undersizedTouchTargets.slice(0, 30),
        focusableCount: focusables.length,
        baselines,
      };
    },
    { somId: SOM_OVERLAY_ID, diffId: DIFF_OVERLAY_ID }
  );

  if (!options.runKeyboardProbe || staticChecks.focusableCount === 0) {
    await page.evaluate(() => {
      document.querySelectorAll('[data-prodivix-kb-id]').forEach((el) => {
        el.removeAttribute('data-prodivix-kb-id');
      });
    });
    return {
      tabStepsTested: 0,
      focusVisibleRatio: staticChecks.focusableCount === 0 ? 1 : 0,
      trapped: false,
      skippedHeadingLevels: staticChecks.skippedHeadingLevels,
      undersizedTouchTargets: staticChecks.undersizedTouchTargets,
    };
  }

  // Reset focus to top of document before starting Tab sequence.
  await page.evaluate(() => {
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    const prevTabIndex = document.body.getAttribute('tabindex');
    document.body.setAttribute('tabindex', '-1');
    document.body.focus();
    if (prevTabIndex === null) {
      document.body.removeAttribute('tabindex');
    } else {
      document.body.setAttribute('tabindex', prevTabIndex);
    }
  });

  const maxSteps = Math.min(24, Math.max(6, staticChecks.focusableCount + 3));
  let tabStepsTested = 0;
  let visibleFocusCount = 0;
  let trapped = false;
  let lastKbId = '';
  let repeatStreak = 0;
  const visitedKbIds = new Set<string>();

  for (let step = 0; step < maxSteps; step += 1) {
    await page.keyboard.press('Tab');
    const stepInfo = await page.evaluate((baselines) => {
      const active = document.activeElement;
      if (
        !active ||
        active === document.body ||
        active === document.documentElement
      ) {
        return { isBody: true, kbId: '', hasVisibleIndicator: false };
      }
      const kbId =
        active.getAttribute('data-prodivix-kb-id') ??
        active.getAttribute('data-prodivix-mark-id') ??
        active.tagName.toLowerCase();
      const style = window.getComputedStyle(active);
      const base = baselines[kbId];

      const outlineVisible =
        style.outlineStyle !== 'none' &&
        Number.parseFloat(style.outlineWidth || '0') >= 1;
      const boxShadowVisible =
        style.boxShadow !== 'none' && style.boxShadow.trim() !== '';
      const shadowChanged =
        base !== undefined &&
        style.boxShadow !== base.boxShadow &&
        boxShadowVisible;
      const borderChanged =
        base !== undefined && style.borderColor !== base.borderColor;
      const bgChanged =
        base !== undefined && style.backgroundColor !== base.backgroundColor;
      const underlineChanged =
        base !== undefined &&
        style.textDecorationLine !== base.textDecorationLine;

      const hasVisibleIndicator =
        outlineVisible ||
        shadowChanged ||
        borderChanged ||
        bgChanged ||
        underlineChanged;

      return { isBody: false, kbId, hasVisibleIndicator };
    }, staticChecks.baselines);

    if (stepInfo.isBody) {
      if (visitedKbIds.size > 0) {
        // Focus cleanly wrapped back around the document.
        break;
      }
      continue;
    }

    tabStepsTested += 1;
    if (stepInfo.hasVisibleIndicator) {
      visibleFocusCount += 1;
    }

    if (stepInfo.kbId === lastKbId) {
      repeatStreak += 1;
      if (repeatStreak >= 2 && staticChecks.focusableCount > 1) {
        trapped = true;
        break;
      }
    } else {
      repeatStreak = 0;
      lastKbId = stepInfo.kbId;
    }

    if (
      visitedKbIds.has(stepInfo.kbId) &&
      visitedKbIds.size >= staticChecks.focusableCount
    ) {
      break;
    }
    visitedKbIds.add(stepInfo.kbId);
  }

  // Clean up temporary focus tracking attributes & restore blur.
  await page.evaluate(() => {
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    document.querySelectorAll('[data-prodivix-kb-id]').forEach((el) => {
      el.removeAttribute('data-prodivix-kb-id');
    });
  });

  const focusVisibleRatio =
    tabStepsTested > 0
      ? Number((visibleFocusCount / tabStepsTested).toFixed(3))
      : 1;

  return {
    tabStepsTested,
    focusVisibleRatio,
    trapped,
    skippedHeadingLevels: staticChecks.skippedHeadingLevels,
    undersizedTouchTargets: staticChecks.undersizedTouchTargets,
  };
}

const GENERIC_ALT_PATTERN =
  /^(image|img|photo|picture|pic|graphic|icon|banner|hero|logo|placeholder|untitled|avatar|thumbnail|screenshot|[\w-]+\.(png|jpe?g|webp|gif|svg))$/iu;

const VAGUE_LINK_TEXT_PATTERN =
  /^(click here|here|read more|learn more|more|more info|details|link|go|view|see more|this link)$/iu;

/**
 * Deterministic WCAG semantic findings that run even without an LLM judge:
 * generic image alt text, vague link/button labels, missing main landmark,
 * multiple H1 headings, and positive tabindex anti-patterns.
 */
export function buildDeterministicWcagSemanticFindings(
  snapshot: ViewportProbeSnapshot,
  markedElements: readonly MarkedElement[]
): WcagSemanticFinding[] {
  const findings: WcagSemanticFinding[] = [];

  for (const img of snapshot.altAuditItems) {
    if (img.ariaHidden || img.role === 'presentation' || img.role === 'none') {
      continue;
    }
    if (img.alt === null) {
      findings.push({
        severity: 'serious',
        ...(img.markId ? { markId: img.markId } : {}),
        ...(img.pirNodeId ? { pirNodeId: img.pirNodeId } : {}),
        criterion: 'WCAG 1.1.1 Non-text Content',
        summary: `Image "${img.selector}" is missing an alt attribute.`,
        suggestion:
          'Add concise descriptive alt text, or alt="" if the image is purely decorative.',
      });
    } else if (
      img.alt.trim().length > 0 &&
      GENERIC_ALT_PATTERN.test(img.alt.trim())
    ) {
      findings.push({
        severity: 'moderate',
        ...(img.markId ? { markId: img.markId } : {}),
        ...(img.pirNodeId ? { pirNodeId: img.pirNodeId } : {}),
        criterion: 'WCAG 1.1.1 Non-text Content',
        summary: `Image "${img.selector}" uses generic/unhelpful alt text ("${img.alt.trim()}").`,
        suggestion:
          'Replace generic alt text with a concise description of what the image conveys in context.',
      });
    }
  }

  for (const el of markedElements) {
    if (el.kind !== 'interactive') continue;
    const name = el.accessibleName.trim();
    if (!name && (el.tag === 'a' || el.tag === 'button')) {
      findings.push({
        severity: 'serious',
        markId: el.markId,
        ...(el.pirNodeId ? { pirNodeId: el.pirNodeId } : {}),
        criterion: 'WCAG 4.1.2 Name, Role, Value',
        summary: `Interactive <${el.tag}> (${el.markId}) has an empty accessible name.`,
        suggestion:
          'Provide visible text or an explicit aria-label describing the control action.',
      });
      continue;
    }

    if (el.tag === 'a' && VAGUE_LINK_TEXT_PATTERN.test(name)) {
      findings.push({
        severity: 'moderate',
        markId: el.markId,
        ...(el.pirNodeId ? { pirNodeId: el.pirNodeId } : {}),
        criterion: 'WCAG 2.4.4 Link Purpose (In Context)',
        summary: `Link "${name}" (${el.markId}) uses vague link text that is unclear out of context.`,
        suggestion:
          'Rewrite link text or add a descriptive aria-label naming the specific destination.',
      });
    }
  }

  if (!snapshot.hasMainLandmark && markedElements.length > 0) {
    findings.push({
      severity: 'minor',
      criterion: 'WCAG 1.3.1 Info and Relationships',
      summary: 'Page is missing a primary <main> landmark.',
      suggestion: 'Wrap primary page content inside a single <main> element.',
    });
  }

  if (snapshot.h1Count > 1) {
    findings.push({
      severity: 'minor',
      criterion: 'WCAG 1.3.1 Info and Relationships',
      summary: `Page contains ${snapshot.h1Count} visible <h1> headings instead of a single primary heading.`,
      suggestion:
        'Keep one <h1> for the primary page title and use <h2>–<h6> for subsections.',
    });
  }

  if (snapshot.positiveTabindexCount > 0) {
    findings.push({
      severity: 'moderate',
      criterion: 'WCAG 2.4.3 Focus Order',
      summary: `Found ${snapshot.positiveTabindexCount} element(s) using positive tabindex (> 0), which disrupts natural keyboard order.`,
      suggestion:
        'Remove positive tabindex values and rely on natural DOM order with tabindex="0" or "-1".',
    });
  }

  return findings;
}
