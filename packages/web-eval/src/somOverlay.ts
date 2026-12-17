import type { DomElementSnapshot } from '@prodivix/code-pir';
import type { Page } from 'playwright';
import type {
  MarkedElement,
  MarkedElementAriaState,
  MarkedElementCopyRole,
  SpatialElementDiff,
} from './types.js';

export const SOM_OVERLAY_ID = '__prodivix_som_overlay__';
export const DIFF_OVERLAY_ID = '__prodivix_diff_overlay__';

export type ExtractedPageStructure = {
  markedElements: MarkedElement[];
  domSnapshots: DomElementSnapshot[];
  overflowPx: number;
  scrollHeight: number;
  visibleTextLength: number;
  renderedElementCount: number;
  hasMainLandmark: boolean;
  headingCount: number;
  h1Count: number;
  positiveTabindexCount: number;
  brokenImages: number;
  altAuditItems: Array<{
    markId?: string;
    pirNodeId?: string;
    selector: string;
    alt: string | null;
    ariaHidden: boolean;
    role: string;
  }>;
};

/**
 * Extracts Set-of-Mark (SoM) semantic sections, interactive controls, and media
 * elements from a rendered Playwright page and tags them with `data-prodivix-mark-id`.
 */
export async function extractPageStructure(
  page: Page
): Promise<ExtractedPageStructure> {
  return page.evaluate(
    ({ somId, diffId }) => {
      const vw = Math.max(1, window.innerWidth);
      const vh = Math.max(1, window.innerHeight);
      const viewportArea = vw * vh;

      const normalizeText = (value: string | null | undefined): string =>
        (value ?? '').replace(/\s+/gu, ' ').trim();

      const buildSelector = (el: Element): string => {
        const id = el.getAttribute('id');
        if (id && /^[A-Za-z_][A-Za-z0-9_-]*$/u.test(id)) {
          return `#${id}`;
        }
        const pirId = el.getAttribute('data-pir-id');
        if (pirId) {
          return `[data-pir-id="${pirId.replaceAll('"', '\\"')}"]`;
        }
        const segments: string[] = [];
        let current: Element | null = el;
        while (
          current &&
          current !== document.body &&
          current !== document.documentElement &&
          segments.length < 5
        ) {
          const tag = current.tagName.toLowerCase();
          const parent: Element | null = current.parentElement;
          if (!parent) {
            segments.unshift(tag);
            break;
          }
          let index = 1;
          let sibling = current.previousElementSibling;
          while (sibling) {
            if (sibling.tagName === current.tagName) {
              index += 1;
            }
            sibling = sibling.previousElementSibling;
          }
          segments.unshift(`${tag}:nth-of-type(${index})`);
          current = parent;
        }
        return segments.join(' > ') || el.tagName.toLowerCase();
      };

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
        return rect.width >= 2 && rect.height >= 2;
      };

      const getAccessibleName = (el: Element): string => {
        const ariaLabel = normalizeText(el.getAttribute('aria-label'));
        if (ariaLabel) return ariaLabel;

        const labelledBy = el.getAttribute('aria-labelledby');
        if (labelledBy) {
          const parts = labelledBy
            .split(/\s+/u)
            .map((id) =>
              normalizeText(document.getElementById(id)?.textContent)
            )
            .filter(Boolean);
          if (parts.length > 0) return parts.join(' ');
        }

        const tag = el.tagName.toLowerCase();
        if (tag === 'input' || tag === 'select' || tag === 'textarea') {
          const id = el.getAttribute('id');
          if (id) {
            const label = document.querySelector(
              `label[for="${CSS.escape(id)}"]`
            );
            const labelText = normalizeText(label?.textContent);
            if (labelText) return labelText;
          }
          const parentLabel = el.closest('label');
          const parentText = normalizeText(parentLabel?.textContent);
          if (parentText) return parentText;
          const placeholder = normalizeText(el.getAttribute('placeholder'));
          if (placeholder) return placeholder;
        }

        if (tag === 'img') {
          const alt = normalizeText(el.getAttribute('alt'));
          if (alt) return alt;
        }

        const title = normalizeText(el.getAttribute('title'));
        if (title) return title;

        const text = normalizeText(
          el instanceof HTMLElement ? el.innerText : el.textContent
        );
        return text.slice(0, 160);
      };

      const inferRole = (el: Element): string => {
        const explicit = el.getAttribute('role');
        if (explicit) return explicit.trim().toLowerCase();
        const tag = el.tagName.toLowerCase();
        switch (tag) {
          case 'header':
            return 'banner';
          case 'nav':
            return 'navigation';
          case 'main':
            return 'main';
          case 'footer':
            return 'contentinfo';
          case 'aside':
            return 'complementary';
          case 'section':
          case 'article':
            return 'region';
          case 'a':
            return 'link';
          case 'button':
          case 'summary':
            return 'button';
          case 'input': {
            const type = (el.getAttribute('type') ?? 'text').toLowerCase();
            if (type === 'submit' || type === 'button' || type === 'reset') {
              return 'button';
            }
            if (type === 'checkbox') return 'checkbox';
            if (type === 'radio') return 'radio';
            if (type === 'search') return 'searchbox';
            return 'textbox';
          }
          case 'textarea':
            return 'textbox';
          case 'select':
            return 'combobox';
          case 'img':
          case 'svg':
          case 'figure':
            return 'img';
          case 'form':
            return 'form';
          case 'h1':
          case 'h2':
          case 'h3':
          case 'h4':
          case 'h5':
          case 'h6':
            return 'heading';
          default:
            return tag;
        }
      };

      // Clear any previous mark IDs before re-indexing.
      document.querySelectorAll('[data-prodivix-mark-id]').forEach((node) => {
        node.removeAttribute('data-prodivix-mark-id');
      });

      const sectionSelectors = [
        'header',
        'nav',
        'main',
        'footer',
        'section',
        'article',
        'aside',
        'form',
        'h1',
        'h2',
        'h3',
        '[role="banner"]',
        '[role="navigation"]',
        '[role="main"]',
        '[role="contentinfo"]',
        '[role="region"]',
        '[role="dialog"]',
        '[role="complementary"]',
      ].join(',');

      const interactiveSelectors = [
        'a',
        'button',
        'input:not([type="hidden"])',
        'select',
        'textarea',
        'summary',
        '[role="button"]',
        '[role="link"]',
        '[role="tab"]',
        '[role="menuitem"]',
        '[role="switch"]',
        '[role="checkbox"]',
        '[role="radio"]',
        '[role="textbox"]',
        '[role="combobox"]',
        '[tabindex]:not([tabindex="-1"])',
        '[onclick]',
      ].join(',');

      const mediaSelectors = [
        'img',
        'video',
        'canvas',
        'figure',
        'svg[role="img"]',
        'svg[aria-label]',
      ].join(',');

      const kindMap = new Map<
        Element,
        {
          kind: 'section' | 'interactive' | 'media' | 'copy';
          copyRole?: MarkedElementCopyRole;
          associatedHeading?: string;
        }
      >();

      document.querySelectorAll(sectionSelectors).forEach((el) => {
        if (!kindMap.has(el)) kindMap.set(el, { kind: 'section' });
      });
      document.querySelectorAll(mediaSelectors).forEach((el) => {
        kindMap.set(el, { kind: 'media' });
      });
      document.querySelectorAll(interactiveSelectors).forEach((el) => {
        kindMap.set(el, { kind: 'interactive' });
      });

      const isHeadingTag = (el: Element | null): boolean =>
        el !== null && /^h[1-4]$/iu.test(el.tagName);

      const hasNestedInteractiveOrBlock = (el: Element): boolean =>
        el.querySelector(
          'button, a, input, select, textarea, section, article, nav, form, table, ul, ol'
        ) !== null;

      let copyAdded = 0;
      const MAX_COPY_MARKS = 32;
      const registerCopy = (
        el: Element,
        copyRole: MarkedElementCopyRole,
        associatedHeading?: string
      ): void => {
        if (copyAdded >= MAX_COPY_MARKS || kindMap.has(el) || !isVisible(el)) {
          return;
        }
        const text = normalizeText(
          el instanceof HTMLElement ? el.innerText : el.textContent
        );
        if (text.length < 3 || text.length > 260) return;
        kindMap.set(el, {
          kind: 'copy',
          copyRole,
          ...(associatedHeading ? { associatedHeading } : {}),
        });
        copyAdded += 1;
      };

      // Extract eyebrows immediately before and subtitles immediately after h1–h4.
      document.querySelectorAll('h1, h2, h3, h4').forEach((heading) => {
        if (!isVisible(heading)) return;
        const headingText = normalizeText(
          heading instanceof HTMLElement
            ? heading.innerText
            : heading.textContent
        ).slice(0, 120);
        if (!headingText) return;

        const prev = heading.previousElementSibling;
        if (
          prev &&
          !isHeadingTag(prev) &&
          !hasNestedInteractiveOrBlock(prev) &&
          /^(p|span|div)$/iu.test(prev.tagName)
        ) {
          const prevText = normalizeText(
            prev instanceof HTMLElement ? prev.innerText : prev.textContent
          );
          if (prevText.length >= 3 && prevText.length <= 120) {
            registerCopy(prev, 'eyebrow', headingText);
          }
        }

        const next = heading.nextElementSibling;
        if (
          next &&
          !isHeadingTag(next) &&
          !hasNestedInteractiveOrBlock(next) &&
          /^(p|span|div)$/iu.test(next.tagName)
        ) {
          const nextText = normalizeText(
            next instanceof HTMLElement ? next.innerText : next.textContent
          );
          if (nextText.length >= 6 && nextText.length <= 240) {
            registerCopy(next, 'subtitle', headingText);
          }
        }
      });

      // Extract concise footer meta copy lines inside <footer>.
      document
        .querySelectorAll('footer p, footer span, footer div')
        .forEach((el) => {
          if (hasNestedInteractiveOrBlock(el)) return;
          if (el.querySelector('p, div, section, article')) return;
          const text = normalizeText(
            el instanceof HTMLElement ? el.innerText : el.textContent
          );
          if (text.length >= 6 && text.length <= 180) {
            registerCopy(el, 'footer-meta');
          }
        });

      // Also catch prominent standalone badges / cards / testimonial / stat blocks
      // built from <div> or <span> with telling class names.
      const badgeCopyPattern =
        /\b(badge|pill|tag|chip|eyebrow|kicker|tagline|subtitle)\b/iu;
      const bloatHintPattern =
        /\b(badge|pill|tag|chip|stat|metric|testimonial|review|banner|promo|cta|card|callout|newsletter)\b/iu;
      document.querySelectorAll('div, span').forEach((el) => {
        if (kindMap.has(el) || !isVisible(el)) return;
        const className = typeof el.className === 'string' ? el.className : '';
        if (!bloatHintPattern.test(className)) return;
        if (
          badgeCopyPattern.test(className) &&
          !hasNestedInteractiveOrBlock(el)
        ) {
          registerCopy(el, 'badge-copy');
          return;
        }
        kindMap.set(el, { kind: 'section' });
      });

      const extractAriaState = (
        el: Element
      ): MarkedElementAriaState | undefined => {
        const expanded = el.getAttribute('aria-expanded') ?? undefined;
        const selected = el.getAttribute('aria-selected') ?? undefined;
        const checkedAttr = el.getAttribute('aria-checked') ?? undefined;
        const pressed = el.getAttribute('aria-pressed') ?? undefined;
        const disabledAttr =
          el.hasAttribute('disabled') ||
          el.getAttribute('aria-disabled') === 'true';

        let checked = checkedAttr;
        let valuePreview: string | undefined;

        if (el instanceof HTMLInputElement) {
          const inputType = (el.type || 'text').toLowerCase();
          if (inputType === 'checkbox' || inputType === 'radio') {
            checked = checked ?? String(el.checked);
          } else if (inputType !== 'password' && el.value.length > 0) {
            valuePreview = el.value.slice(0, 40);
          }
        } else if (
          el instanceof HTMLTextAreaElement ||
          el instanceof HTMLSelectElement
        ) {
          if (el.value.length > 0) {
            valuePreview = el.value.slice(0, 40);
          }
        }

        const state: MarkedElementAriaState = {
          ...(expanded ? { expanded } : {}),
          ...(selected ? { selected } : {}),
          ...(checked ? { checked } : {}),
          ...(pressed ? { pressed } : {}),
          ...(disabledAttr ? { disabled: true } : {}),
          ...(valuePreview !== undefined ? { valuePreview } : {}),
        };
        return Object.keys(state).length > 0 ? state : undefined;
      };

      const candidates: Array<{
        el: Element;
        kind: 'section' | 'interactive' | 'media' | 'copy';
        copyRole?: MarkedElementCopyRole;
        associatedHeading?: string;
        rect: DOMRect;
      }> = [];

      kindMap.forEach((meta, el) => {
        if (!isVisible(el)) return;
        const rect = el.getBoundingClientRect();
        candidates.push({
          el,
          kind: meta.kind,
          ...(meta.copyRole ? { copyRole: meta.copyRole } : {}),
          ...(meta.associatedHeading
            ? { associatedHeading: meta.associatedHeading }
            : {}),
          rect,
        });
      });

      // Sort in visual reading order (top-to-bottom bands, then left-to-right).
      candidates.sort((left, right) => {
        const leftRow = Math.round((left.rect.y + window.scrollY) / 12);
        const rightRow = Math.round((right.rect.y + window.scrollY) / 12);
        if (leftRow !== rightRow) return leftRow - rightRow;
        const dx = Math.round(left.rect.x - right.rect.x);
        if (dx !== 0) return dx;
        return (
          right.rect.width * right.rect.height -
          left.rect.width * left.rect.height
        );
      });

      const capped = candidates.slice(0, 120);
      const markedElements: MarkedElement[] = [];

      capped.forEach((entry, index) => {
        const markId = `M${index + 1}`;
        entry.el.setAttribute('data-prodivix-mark-id', markId);
        const rawText = normalizeText(
          entry.el instanceof HTMLElement
            ? entry.el.innerText
            : entry.el.textContent
        );
        const absY = Math.round(entry.rect.y + window.scrollY);
        const absX = Math.round(entry.rect.x + window.scrollX);
        const width = Math.round(entry.rect.width);
        const height = Math.round(entry.rect.height);
        const areaRatio = Number(
          Math.min(1, Math.max(0, (width * height) / viewportArea)).toFixed(4)
        );
        const pirNodeId = entry.el.getAttribute('data-pir-id') ?? undefined;
        const href =
          entry.el.tagName.toLowerCase() === 'a'
            ? (entry.el.getAttribute('href') ?? undefined)
            : undefined;

        const ariaState = extractAriaState(entry.el);

        markedElements.push({
          markId,
          selector: buildSelector(entry.el),
          ...(pirNodeId ? { pirNodeId } : {}),
          tag: entry.el.tagName.toLowerCase(),
          role: inferRole(entry.el),
          text: rawText.slice(0, 200),
          accessibleName: getAccessibleName(entry.el),
          kind: entry.kind,
          ...(entry.copyRole ? { copyRole: entry.copyRole } : {}),
          ...(entry.associatedHeading
            ? { associatedHeading: entry.associatedHeading }
            : {}),
          ...(ariaState ? { ariaState } : {}),
          bbox: { x: absX, y: absY, width, height },
          areaRatio,
          visible: true,
          ...(href !== undefined ? { href } : {}),
        });
      });

      // Collect DOM snapshots for PIR hydration (all [data-pir-id] + marked nodes).
      const domSnapshotEls = new Set<Element>();
      document.querySelectorAll('[data-pir-id]').forEach((el) => {
        domSnapshotEls.add(el);
      });
      capped.forEach((entry) => domSnapshotEls.add(entry.el));

      const domSnapshots: DomElementSnapshot[] = [];
      domSnapshotEls.forEach((el) => {
        if (el.closest(`#${somId}`) || el.closest(`#${diffId}`)) return;
        const rect = el.getBoundingClientRect();
        const visible = isVisible(el);
        const text = normalizeText(
          el instanceof HTMLElement ? el.innerText : el.textContent
        ).slice(0, 160);
        const idAttr = el.getAttribute('id') ?? undefined;
        const className =
          typeof el.className === 'string' && el.className.trim().length > 0
            ? el.className.trim()
            : undefined;
        const pirId = el.getAttribute('data-pir-id') ?? undefined;
        const role = inferRole(el);
        const accessibleName = getAccessibleName(el);

        domSnapshots.push({
          tag: el.tagName.toLowerCase(),
          ...(text ? { text } : {}),
          ...(idAttr ? { idAttr } : {}),
          ...(className ? { className } : {}),
          ...(role ? { role } : {}),
          ...(accessibleName ? { accessibleName } : {}),
          ...(pirId ? { pirId } : {}),
          bbox: {
            x: Math.round(rect.x + window.scrollX),
            y: Math.round(rect.y + window.scrollY),
            width: Math.round(rect.width),
            height: Math.round(rect.height),
          },
          visible,
        });
      });

      // Collect alt text & broken image facts.
      let brokenImages = 0;
      const altAuditItems: ExtractedPageStructure['altAuditItems'] = [];
      document.querySelectorAll('img, svg[role="img"]').forEach((el) => {
        if (!isVisible(el)) return;
        if (el instanceof HTMLImageElement) {
          if (el.complete && el.naturalWidth === 0) {
            brokenImages += 1;
          }
        }
        const markId = el.getAttribute('data-prodivix-mark-id') ?? undefined;
        const pirNodeId = el.getAttribute('data-pir-id') ?? undefined;
        altAuditItems.push({
          ...(markId ? { markId } : {}),
          ...(pirNodeId ? { pirNodeId } : {}),
          selector: buildSelector(el),
          alt:
            el.tagName.toLowerCase() === 'img'
              ? el.getAttribute('alt')
              : el.getAttribute('aria-label'),
          ariaHidden: el.getAttribute('aria-hidden') === 'true',
          role: inferRole(el),
        });
      });

      const hasMainLandmark =
        document.querySelector('main, [role="main"]') !== null;
      const headings = Array.from(
        document.querySelectorAll('h1, h2, h3, h4, h5, h6')
      ).filter(isVisible);
      const h1Count = headings.filter(
        (h) => h.tagName.toLowerCase() === 'h1'
      ).length;
      const positiveTabindexCount = Array.from(
        document.querySelectorAll('[tabindex]')
      ).filter((el) => {
        if (!isVisible(el)) return false;
        const val = Number.parseInt(el.getAttribute('tabindex') ?? '0', 10);
        return Number.isFinite(val) && val > 0;
      }).length;

      const docEl = document.documentElement;
      const overflowPx = Math.max(0, Math.round(docEl.scrollWidth - vw));
      const scrollHeight = Math.max(vh, Math.round(docEl.scrollHeight));

      const ignoredRenderedTags = new Set([
        'script',
        'style',
        'noscript',
        'template',
        'link',
        'meta',
      ]);
      let renderedElementCount = 0;
      document.body.querySelectorAll('*').forEach((el) => {
        if (ignoredRenderedTags.has(el.tagName.toLowerCase())) return;
        if (isVisible(el)) {
          renderedElementCount += 1;
        }
      });
      const visibleTextLength = normalizeText(document.body.innerText).length;

      return {
        markedElements,
        domSnapshots,
        overflowPx,
        scrollHeight,
        visibleTextLength,
        renderedElementCount,
        hasMainLandmark,
        headingCount: headings.length,
        h1Count,
        positiveTabindexCount,
        brokenImages,
        altAuditItems,
      };
    },
    { somId: SOM_OVERLAY_ID, diffId: DIFF_OVERLAY_ID }
  );
}

/**
 * Renders a temporary high-contrast numbered Set-of-Mark SVG overlay onto the
 * page for multimodal screenshot capture.
 */
export async function renderSomOverlay(
  page: Page,
  elements: readonly MarkedElement[]
): Promise<void> {
  await page.evaluate(
    ({ overlayId, items }) => {
      document.getElementById(overlayId)?.remove();

      const svgNs = 'http://www.w3.org/2000/svg';
      const docWidth = Math.max(
        window.innerWidth,
        document.documentElement.scrollWidth
      );
      const docHeight = Math.max(
        window.innerHeight,
        document.documentElement.scrollHeight
      );

      const container = document.createElement('div');
      container.id = overlayId;
      container.setAttribute('aria-hidden', 'true');
      Object.assign(container.style, {
        position: 'absolute',
        top: '0px',
        left: '0px',
        width: `${docWidth}px`,
        height: `${docHeight}px`,
        pointerEvents: 'none',
        zIndex: '2147483647',
        overflow: 'visible',
      });

      const svg = document.createElementNS(svgNs, 'svg');
      svg.setAttribute('width', String(docWidth));
      svg.setAttribute('height', String(docHeight));
      svg.setAttribute('viewBox', `0 0 ${docWidth} ${docHeight}`);
      svg.style.display = 'block';

      const colorForKind = (kind: string): { stroke: string; fill: string } => {
        if (kind === 'interactive') {
          return { stroke: '#ea580c', fill: '#ea580c' };
        }
        if (kind === 'media') {
          return { stroke: '#0d9488', fill: '#0d9488' };
        }
        if (kind === 'copy') {
          return { stroke: '#7c3aed', fill: '#6d28d9' };
        }
        return { stroke: '#2563eb', fill: '#1d4ed8' };
      };

      for (const item of items) {
        if (!item.visible || item.bbox.width < 2 || item.bbox.height < 2) {
          continue;
        }
        const palette = colorForKind(item.kind);
        const rect = document.createElementNS(svgNs, 'rect');
        rect.setAttribute('x', String(item.bbox.x));
        rect.setAttribute('y', String(item.bbox.y));
        rect.setAttribute('width', String(item.bbox.width));
        rect.setAttribute('height', String(item.bbox.height));
        rect.setAttribute('fill', 'none');
        rect.setAttribute('stroke', palette.stroke);
        rect.setAttribute(
          'stroke-width',
          item.kind === 'section' || item.kind === 'copy' ? '1.5' : '2'
        );
        if (item.kind === 'section' || item.kind === 'copy') {
          rect.setAttribute('stroke-dasharray', '5 3');
        }
        svg.appendChild(rect);

        const label = item.markId;
        const pillWidth = Math.max(24, label.length * 7 + 10);
        const pillHeight = 17;
        const pillX = Math.max(0, Math.min(docWidth - pillWidth, item.bbox.x));
        const pillY = Math.max(0, item.bbox.y - pillHeight + 2);

        const badge = document.createElementNS(svgNs, 'rect');
        badge.setAttribute('x', String(pillX));
        badge.setAttribute('y', String(pillY));
        badge.setAttribute('width', String(pillWidth));
        badge.setAttribute('height', String(pillHeight));
        badge.setAttribute('rx', '3');
        badge.setAttribute('fill', palette.fill);
        svg.appendChild(badge);

        const text = document.createElementNS(svgNs, 'text');
        text.setAttribute('x', String(pillX + pillWidth / 2));
        text.setAttribute('y', String(pillY + 12));
        text.setAttribute('text-anchor', 'middle');
        text.setAttribute('fill', '#ffffff');
        text.setAttribute('font-size', '10');
        text.setAttribute('font-weight', '700');
        text.setAttribute(
          'font-family',
          'ui-monospace, SFMono-Regular, monospace'
        );
        text.textContent = label;
        svg.appendChild(text);
      }

      container.appendChild(svg);
      document.body.appendChild(container);
    },
    { overlayId: SOM_OVERLAY_ID, items: elements }
  );
}

/** Removes the temporary Set-of-Mark overlay cleanly from the page. */
export async function removeSomOverlay(page: Page): Promise<void> {
  await page.evaluate((overlayId) => {
    document.getElementById(overlayId)?.remove();
  }, SOM_OVERLAY_ID);
}

/**
 * Renders a temporary spatial diff overlay on the AFTER page displaying moved,
 * resized, added, and removed elements with before->after shift vectors.
 */
export async function renderEditDiffOverlay(
  page: Page,
  diffs: readonly SpatialElementDiff[]
): Promise<void> {
  await page.evaluate(
    ({ overlayId, items }) => {
      document.getElementById(overlayId)?.remove();

      const svgNs = 'http://www.w3.org/2000/svg';
      const docWidth = Math.max(
        window.innerWidth,
        document.documentElement.scrollWidth
      );
      const docHeight = Math.max(
        window.innerHeight,
        document.documentElement.scrollHeight
      );

      const container = document.createElement('div');
      container.id = overlayId;
      container.setAttribute('aria-hidden', 'true');
      Object.assign(container.style, {
        position: 'absolute',
        top: '0px',
        left: '0px',
        width: `${docWidth}px`,
        height: `${docHeight}px`,
        pointerEvents: 'none',
        zIndex: '2147483647',
      });

      const svg = document.createElementNS(svgNs, 'svg');
      svg.setAttribute('width', String(docWidth));
      svg.setAttribute('height', String(docHeight));
      svg.setAttribute('viewBox', `0 0 ${docWidth} ${docHeight}`);
      svg.style.display = 'block';

      const defs = document.createElementNS(svgNs, 'defs');
      const marker = document.createElementNS(svgNs, 'marker');
      marker.setAttribute('id', 'prodivix-diff-arrow');
      marker.setAttribute('markerWidth', '8');
      marker.setAttribute('markerHeight', '8');
      marker.setAttribute('refX', '6');
      marker.setAttribute('refY', '3');
      marker.setAttribute('orient', 'auto');
      const arrowPath = document.createElementNS(svgNs, 'path');
      arrowPath.setAttribute('d', 'M0,0 L0,6 L6,3 z');
      arrowPath.setAttribute('fill', '#dc2626');
      marker.appendChild(arrowPath);
      defs.appendChild(marker);
      svg.appendChild(defs);

      for (const diff of items) {
        if (diff.status === 'unchanged') continue;

        if (diff.status === 'removed' && diff.beforeBox) {
          const box = document.createElementNS(svgNs, 'rect');
          box.setAttribute('x', String(diff.beforeBox.x));
          box.setAttribute('y', String(diff.beforeBox.y));
          box.setAttribute('width', String(diff.beforeBox.width));
          box.setAttribute('height', String(diff.beforeBox.height));
          box.setAttribute('fill', 'rgba(220, 38, 38, 0.12)');
          box.setAttribute('stroke', '#dc2626');
          box.setAttribute('stroke-width', '2');
          box.setAttribute('stroke-dasharray', '6 3');
          svg.appendChild(box);
          continue;
        }

        if (diff.status === 'added' && diff.afterBox) {
          const box = document.createElementNS(svgNs, 'rect');
          box.setAttribute('x', String(diff.afterBox.x));
          box.setAttribute('y', String(diff.afterBox.y));
          box.setAttribute('width', String(diff.afterBox.width));
          box.setAttribute('height', String(diff.afterBox.height));
          box.setAttribute('fill', 'rgba(16, 185, 129, 0.12)');
          box.setAttribute('stroke', '#059669');
          box.setAttribute('stroke-width', '2');
          svg.appendChild(box);
          continue;
        }

        if (
          (diff.status === 'moved' || diff.status === 'resized') &&
          diff.beforeBox &&
          diff.afterBox
        ) {
          const beforeRect = document.createElementNS(svgNs, 'rect');
          beforeRect.setAttribute('x', String(diff.beforeBox.x));
          beforeRect.setAttribute('y', String(diff.beforeBox.y));
          beforeRect.setAttribute('width', String(diff.beforeBox.width));
          beforeRect.setAttribute('height', String(diff.beforeBox.height));
          beforeRect.setAttribute('fill', 'rgba(245, 158, 11, 0.08)');
          beforeRect.setAttribute('stroke', '#d97706');
          beforeRect.setAttribute('stroke-width', '1.5');
          beforeRect.setAttribute('stroke-dasharray', '4 3');
          svg.appendChild(beforeRect);

          const afterRect = document.createElementNS(svgNs, 'rect');
          afterRect.setAttribute('x', String(diff.afterBox.x));
          afterRect.setAttribute('y', String(diff.afterBox.y));
          afterRect.setAttribute('width', String(diff.afterBox.width));
          afterRect.setAttribute('height', String(diff.afterBox.height));
          afterRect.setAttribute('fill', 'rgba(220, 38, 38, 0.10)');
          afterRect.setAttribute('stroke', '#dc2626');
          afterRect.setAttribute('stroke-width', '2');
          svg.appendChild(afterRect);

          const x1 = diff.beforeBox.x + diff.beforeBox.width / 2;
          const y1 = diff.beforeBox.y + diff.beforeBox.height / 2;
          const x2 = diff.afterBox.x + diff.afterBox.width / 2;
          const y2 = diff.afterBox.y + diff.afterBox.height / 2;

          if (Math.hypot(x2 - x1, y2 - y1) >= 4) {
            const line = document.createElementNS(svgNs, 'line');
            line.setAttribute('x1', String(x1));
            line.setAttribute('y1', String(y1));
            line.setAttribute('x2', String(x2));
            line.setAttribute('y2', String(y2));
            line.setAttribute('stroke', '#dc2626');
            line.setAttribute('stroke-width', '2');
            line.setAttribute('marker-end', 'url(#prodivix-diff-arrow)');
            svg.appendChild(line);
          }

          const tagLabel =
            `${diff.afterMarkId ?? diff.beforeMarkId ?? ''} Δ(${diff.dx >= 0 ? '+' : ''}${diff.dx},${diff.dy >= 0 ? '+' : ''}${diff.dy})`.trim();
          const pillWidth = Math.max(54, tagLabel.length * 6.5 + 10);
          const pillX = Math.max(
            0,
            Math.min(docWidth - pillWidth, diff.afterBox.x)
          );
          const pillY = Math.max(0, diff.afterBox.y - 18);

          const pill = document.createElementNS(svgNs, 'rect');
          pill.setAttribute('x', String(pillX));
          pill.setAttribute('y', String(pillY));
          pill.setAttribute('width', String(pillWidth));
          pill.setAttribute('height', '17');
          pill.setAttribute('rx', '3');
          pill.setAttribute('fill', '#dc2626');
          svg.appendChild(pill);

          const txt = document.createElementNS(svgNs, 'text');
          txt.setAttribute('x', String(pillX + pillWidth / 2));
          txt.setAttribute('y', String(pillY + 12));
          txt.setAttribute('text-anchor', 'middle');
          txt.setAttribute('fill', '#ffffff');
          txt.setAttribute('font-size', '10');
          txt.setAttribute('font-weight', '700');
          txt.setAttribute(
            'font-family',
            'ui-monospace, SFMono-Regular, monospace'
          );
          txt.textContent = tagLabel;
          svg.appendChild(txt);
        }
      }

      container.appendChild(svg);
      document.body.appendChild(container);
    },
    { overlayId: DIFF_OVERLAY_ID, items: diffs }
  );
}

/** Removes the temporary edit-diff overlay cleanly from the page. */
export async function removeEditDiffOverlay(page: Page): Promise<void> {
  await page.evaluate((overlayId) => {
    document.getElementById(overlayId)?.remove();
  }, DIFF_OVERLAY_ID);
}
