import type { DomRectBox, PirDocument } from '@prodivix/code-pir';
import type { Dialog, Page } from 'playwright';
import type { InteractionJump, MarkedElement } from './types.js';

export type DeadUiProbeOutput = {
  markedElements: MarkedElement[];
  interactionJumps: InteractionJump[];
};

const PLACEHOLDER_HREF_PATTERN = /^(\s*|\s*#\s*|\s*javascript\s*:.*)$/iu;
const SAFE_EXTERNAL_OR_PROTOCOL_HREF = /^(https?:|mailto:|tel:)/iu;

function hasSuspectedNoopHandlerInPir(
  pir: PirDocument | undefined,
  pirNodeId: string | undefined
): boolean {
  if (!pir || !pirNodeId) return false;
  const node = pir.nodes[pirNodeId];
  if (!node || node.kind === 'code-island') return false;
  return node.events.some((ev) => ev.isSuspectedNoop);
}

type ClickObservation = {
  mutationCount: number;
  ariaChanged: boolean;
  checkedChanged: boolean;
  hashChangedToNonEmpty: boolean;
  scrollDelta: number;
  beforeBoxes: Record<string, DomRectBox>;
  afterBoxes: Record<string, DomRectBox>;
};

/**
 * Probes interactive elements on the live page to detect fake/dead UI controls
 * (`href="#"`, no-op buttons, dead search/newsletter triggers) and measure
 * unexpected sibling layout shifts (`interactionJumps`) triggered by clicks.
 */
export async function runDeadUiProbe(
  page: Page,
  elements: readonly MarkedElement[],
  options: {
    baseUrl: string;
    maxInteractiveProbes: number;
    pir?: PirDocument;
  }
): Promise<DeadUiProbeOutput> {
  const updatedElements: MarkedElement[] = elements.map((el) => ({ ...el }));
  const interactionJumps: InteractionJump[] = [];

  const interactiveIndices: number[] = [];
  updatedElements.forEach((el, idx) => {
    if (el.kind === 'interactive' && el.visible) {
      interactiveIndices.push(idx);
    }
  });

  const probeIndices = interactiveIndices.slice(
    0,
    Math.max(0, options.maxInteractiveProbes)
  );
  if (probeIndices.length === 0) {
    return { markedElements: updatedElements, interactionJumps };
  }

  let dialogTriggered = false;
  const onDialog = (dialog: Dialog): void => {
    dialogTriggered = true;
    void dialog.dismiss().catch(() => undefined);
  };
  page.on('dialog', onDialog);

  const baseOrigin = new URL(options.baseUrl).origin;
  const markToRole = new Map<string, string>();
  const markToTag = new Map<string, string>();
  for (const el of updatedElements) {
    markToRole.set(el.markId, el.role);
    markToTag.set(el.markId, el.tag);
  }

  try {
    for (const idx of probeIndices) {
      const el = updatedElements[idx]!;
      const noopFromPir = hasSuspectedNoopHandlerInPir(
        options.pir,
        el.pirNodeId
      );

      // Handle navigable anchors without navigating away from the local page.
      if (el.tag === 'a') {
        const href = el.href ?? '';
        if (SAFE_EXTERNAL_OR_PROTOCOL_HREF.test(href)) {
          el.interactiveProbe = {
            tested: true,
            effectObserved: true,
            detail: `Navigable link (${href.slice(0, 60)})`,
            layoutShiftScore: 0,
          };
          continue;
        }

        if (href.startsWith('#') && href.length > 1) {
          const anchorId = href.slice(1);
          const targetExists = await page.evaluate((id) => {
            return (
              document.getElementById(id) !== null ||
              document.querySelector(`[name="${CSS.escape(id)}"]`) !== null
            );
          }, anchorId);
          if (targetExists) {
            el.interactiveProbe = {
              tested: true,
              effectObserved: true,
              detail: `In-page anchor target "${href}" exists`,
              layoutShiftScore: 0,
            };
            continue;
          }
        } else if (
          href.length > 0 &&
          !PLACEHOLDER_HREF_PATTERN.test(href) &&
          !href.startsWith('#')
        ) {
          el.interactiveProbe = {
            tested: true,
            effectObserved: true,
            detail: `Relative route link (${href.slice(0, 60)})`,
            layoutShiftScore: 0,
          };
          continue;
        }
      }

      // Text inputs / textareas / selects: verify focusability/editability without submitting.
      if (
        (el.tag === 'input' &&
          el.role !== 'button' &&
          el.role !== 'checkbox' &&
          el.role !== 'radio') ||
        el.tag === 'textarea' ||
        el.tag === 'select'
      ) {
        const inputStatus = await page.evaluate((markId) => {
          const target = document.querySelector(
            `[data-prodivix-mark-id="${markId}"]`
          );
          if (!target) return { found: false, disabled: true };
          const disabled =
            target.hasAttribute('disabled') ||
            target.getAttribute('aria-disabled') === 'true';
          if (!disabled && target instanceof HTMLElement) {
            target.focus();
          }
          const focused = document.activeElement === target;
          if (target instanceof HTMLElement) target.blur();
          return { found: true, disabled, focused };
        }, el.markId);

        el.interactiveProbe = {
          tested: inputStatus.found,
          effectObserved: Boolean(
            inputStatus.found && !inputStatus.disabled && inputStatus.focused
          ),
          detail: inputStatus.disabled
            ? 'Input is disabled'
            : 'Form input accepts keyboard focus',
          layoutShiftScore: 0,
        };
        continue;
      }

      // Live click probe for buttons, toggles, tabs, checkboxes, and placeholder links.
      dialogTriggered = false;
      const beforeUrl = page.url();

      const setupOk = await page.evaluate((markId) => {
        const target = document.querySelector(
          `[data-prodivix-mark-id="${markId}"]`
        );
        if (!target) return false;

        const beforeBoxes: Record<string, DomRectBox> = {};
        document.querySelectorAll('[data-prodivix-mark-id]').forEach((node) => {
          const id = node.getAttribute('data-prodivix-mark-id');
          if (!id) return;
          const r = node.getBoundingClientRect();
          beforeBoxes[id] = {
            x: Math.round(r.x + window.scrollX),
            y: Math.round(r.y + window.scrollY),
            width: Math.round(r.width),
            height: Math.round(r.height),
          };
        });

        const state = {
          mutationCount: 0,
          ariaChanged: false,
          beforeChecked:
            target instanceof HTMLInputElement ? target.checked : null,
          beforeScrollY: window.scrollY,
          beforeHash: window.location.hash,
          beforeBoxes,
        };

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
            if (
              rec.type === 'attributes' &&
              rec.attributeName &&
              (rec.attributeName.startsWith('aria-') ||
                rec.attributeName === 'open' ||
                rec.attributeName === 'hidden' ||
                rec.attributeName === 'class' ||
                rec.attributeName === 'style' ||
                rec.attributeName === 'data-state')
            ) {
              state.ariaChanged = true;
            }
          }
        });

        observer.observe(document.body, {
          childList: true,
          subtree: true,
          attributes: true,
          characterData: true,
        });

        const win = window as Window & {
          __prodivixClickProbe?: {
            observer: MutationObserver;
            state: typeof state;
          };
        };
        win.__prodivixClickProbe?.observer.disconnect();
        win.__prodivixClickProbe = { observer, state };
        return true;
      }, el.markId);

      if (!setupOk) {
        continue;
      }

      let clickError: string | null = null;
      try {
        const locator = page
          .locator(`[data-prodivix-mark-id="${el.markId}"]`)
          .first();
        await locator.click({ timeout: 900 });
        await page.waitForTimeout(120);
      } catch (err) {
        clickError = err instanceof Error ? err.message : 'Click failed';
      }

      const afterUrl = page.url();
      const navigatedAway = afterUrl.split('#')[0] !== beforeUrl.split('#')[0];

      let observation: ClickObservation | null = null;
      if (!navigatedAway) {
        observation = await page.evaluate((markId) => {
          const win = window as Window & {
            __prodivixClickProbe?: {
              observer: MutationObserver;
              state: {
                mutationCount: number;
                ariaChanged: boolean;
                beforeChecked: boolean | null;
                beforeScrollY: number;
                beforeHash: string;
                beforeBoxes: Record<string, DomRectBox>;
              };
            };
          };
          const probe = win.__prodivixClickProbe;
          if (!probe) return null;
          probe.observer.disconnect();
          delete win.__prodivixClickProbe;

          const target = document.querySelector(
            `[data-prodivix-mark-id="${markId}"]`
          );
          const checkedChanged =
            probe.state.beforeChecked !== null &&
            target instanceof HTMLInputElement &&
            target.checked !== probe.state.beforeChecked;

          const currentHash = window.location.hash;
          const hashChangedToNonEmpty =
            currentHash !== probe.state.beforeHash &&
            currentHash.length > 1 &&
            currentHash !== '#';

          const afterBoxes: Record<string, DomRectBox> = {};
          document
            .querySelectorAll('[data-prodivix-mark-id]')
            .forEach((node) => {
              const id = node.getAttribute('data-prodivix-mark-id');
              if (!id) return;
              const r = node.getBoundingClientRect();
              afterBoxes[id] = {
                x: Math.round(r.x + window.scrollX),
                y: Math.round(r.y + window.scrollY),
                width: Math.round(r.width),
                height: Math.round(r.height),
              };
            });

          return {
            mutationCount: probe.state.mutationCount,
            ariaChanged: probe.state.ariaChanged,
            checkedChanged,
            hashChangedToNonEmpty,
            scrollDelta: Math.abs(window.scrollY - probe.state.beforeScrollY),
            beforeBoxes: probe.state.beforeBoxes,
            afterBoxes,
          };
        }, el.markId);
      }

      // Compute unexpected layout jump on sibling / unrelated marked elements.
      let maxShiftPx = 0;
      let affectedCount = 0;
      if (observation && !navigatedAway) {
        const { beforeBoxes } = observation;
        for (const [otherMarkId, beforeBox] of Object.entries(beforeBoxes)) {
          if (otherMarkId === el.markId) continue;
          const afterBox = observation.afterBoxes[otherMarkId];
          if (!afterBox) continue;
          const dx = afterBox.x - beforeBox.x;
          const dy = afterBox.y - beforeBox.y;
          const shift = Math.hypot(dx, dy);
          if (shift <= 4) continue;

          const otherTag = markToTag.get(otherMarkId) ?? '';
          const otherRole = markToRole.get(otherMarkId) ?? '';
          const isHeaderOrNav =
            otherTag === 'header' ||
            otherTag === 'nav' ||
            otherRole === 'banner' ||
            otherRole === 'navigation';

          // Flag horizontal jumps, upward jumps, header/nav shifts, or major displacement.
          const isJarring =
            Math.abs(dx) >= 8 ||
            dy <= -12 ||
            (isHeaderOrNav && shift >= 8) ||
            shift >= 24;

          if (isJarring) {
            affectedCount += 1;
            if (shift > maxShiftPx) {
              maxShiftPx = Math.round(shift);
            }
          }
        }
      }

      const layoutShiftScore = Number(Math.min(1, maxShiftPx / 100).toFixed(3));

      if (maxShiftPx >= 12 && affectedCount > 0) {
        interactionJumps.push({
          triggerMarkId: el.markId,
          triggerLabel: el.accessibleName || el.text || `<${el.tag}>`,
          maxShiftPx,
          affectedCount,
        });
      }

      const effectObserved = Boolean(
        navigatedAway ||
        dialogTriggered ||
        (observation &&
          (observation.mutationCount > 0 ||
            observation.ariaChanged ||
            observation.checkedChanged ||
            observation.hashChangedToNonEmpty ||
            observation.scrollDelta >= 20))
      );

      let detail: string;
      if (clickError && !effectObserved) {
        detail = `Click failed or obstructed: ${clickError.slice(0, 100)}`;
      } else if (effectObserved) {
        const signals: string[] = [];
        if (navigatedAway) signals.push('navigation');
        if (dialogTriggered) signals.push('dialog');
        if (observation?.mutationCount) {
          signals.push(`${observation.mutationCount} DOM mutation(s)`);
        }
        if (observation?.checkedChanged) signals.push('toggle state changed');
        if (observation?.hashChangedToNonEmpty) signals.push('hash updated');
        if (observation && observation.scrollDelta >= 20) {
          signals.push(`scrolled ${Math.round(observation.scrollDelta)}px`);
        }
        detail = `Interactive effect observed (${signals.join(', ') || 'state update'})`;
      } else if (
        el.tag === 'a' &&
        PLACEHOLDER_HREF_PATTERN.test(el.href ?? '')
      ) {
        detail =
          'Dead placeholder anchor (href="#" / empty / javascript:) produced zero DOM or navigation effect on click';
      } else if (noopFromPir) {
        detail =
          'Suspected no-op handler in source and zero DOM/state effect observed on click';
      } else {
        detail =
          'No observable DOM, ARIA, dialog, scroll, or route effect on click';
      }

      el.interactiveProbe = {
        tested: true,
        effectObserved,
        detail,
        layoutShiftScore,
      };

      // Restore original page if a click navigated within origin so later probes work cleanly.
      if (navigatedAway) {
        const currentOrigin = (() => {
          try {
            return new URL(afterUrl).origin;
          } catch {
            return '';
          }
        })();
        if (currentOrigin === baseOrigin || currentOrigin !== '') {
          await page
            .goto(options.baseUrl, { waitUntil: 'load', timeout: 15_000 })
            .catch(() => undefined);
          // Re-apply mark IDs isn't needed if we stop or re-extract, so break cleanly if page navigated away.
          break;
        }
      }
    }
  } finally {
    page.off('dialog', onDialog);
  }

  return {
    markedElements: updatedElements,
    interactionJumps,
  };
}
