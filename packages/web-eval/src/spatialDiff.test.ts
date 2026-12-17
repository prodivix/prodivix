import { describe, expect, it } from 'vitest';
import {
  computeSpatialDiff,
  detectOverlaps,
  evaluateEditLocalityHeuristic,
} from './spatialDiff.js';
import type { MarkedElement } from './types.js';

function makeElement(
  overrides: Partial<MarkedElement> & Pick<MarkedElement, 'markId' | 'bbox'>
): MarkedElement {
  return {
    selector: `[data-prodivix-mark-id="${overrides.markId}"]`,
    tag: 'div',
    role: 'region',
    text: overrides.markId,
    accessibleName: overrides.markId,
    kind: 'section',
    areaRatio: 0.05,
    visible: true,
    ...overrides,
  };
}

describe('computeSpatialDiff', () => {
  it('matches elements by pirNodeId, selector, and text and computes exact deltas', () => {
    const before: MarkedElement[] = [
      makeElement({
        markId: 'M1',
        pirNodeId: 'n_nav',
        selector: '#primary-nav',
        tag: 'nav',
        role: 'navigation',
        text: 'Docs Pricing',
        accessibleName: 'Primary Navigation',
        bbox: { x: 0, y: 0, width: 1440, height: 64 },
      }),
      makeElement({
        markId: 'M2',
        pirNodeId: 'n_cta',
        selector: '#hero-cta',
        tag: 'button',
        role: 'button',
        kind: 'interactive',
        text: 'Get Started',
        accessibleName: 'Get Started',
        bbox: { x: 100, y: 240, width: 140, height: 44 },
      }),
      makeElement({
        markId: 'M3',
        selector: '#old-banner',
        tag: 'aside',
        role: 'complementary',
        text: 'Old Promo',
        accessibleName: 'Old Promo',
        bbox: { x: 100, y: 500, width: 300, height: 60 },
      }),
    ];

    const after: MarkedElement[] = [
      makeElement({
        markId: 'M1',
        pirNodeId: 'n_nav',
        selector: '#primary-nav',
        tag: 'nav',
        role: 'navigation',
        text: 'Docs Pricing',
        accessibleName: 'Primary Navigation',
        bbox: { x: 64, y: 40, width: 1440, height: 64 },
      }),
      makeElement({
        markId: 'M2',
        pirNodeId: 'n_cta',
        selector: '#hero-cta',
        tag: 'button',
        role: 'button',
        kind: 'interactive',
        text: 'Start Free',
        accessibleName: 'Start Free',
        bbox: { x: 100, y: 240, width: 160, height: 44 },
      }),
      makeElement({
        markId: 'M4',
        selector: '#new-note',
        tag: 'section',
        role: 'region',
        text: 'New Section',
        accessibleName: 'New Section',
        bbox: { x: 100, y: 620, width: 400, height: 120 },
      }),
    ];

    const diffs = computeSpatialDiff(before, after);
    const navDiff = diffs.find((d) => d.pirNodeId === 'n_nav');
    const ctaDiff = diffs.find((d) => d.pirNodeId === 'n_cta');
    const removedDiff = diffs.find((d) => d.status === 'removed');
    const addedDiff = diffs.find((d) => d.status === 'added');

    expect(navDiff).toMatchObject({
      status: 'moved',
      dx: 64,
      dy: 40,
      dw: 0,
      dh: 0,
    });
    expect(navDiff?.shiftMagnitude).toBeCloseTo(75.5, 1);

    expect(ctaDiff).toMatchObject({
      status: 'resized',
      dx: 0,
      dy: 0,
      dw: 20,
      dh: 0,
      shiftMagnitude: 0,
    });

    expect(removedDiff?.label).toBe('Old Promo');
    expect(addedDiff?.label).toBe('New Section');
  });

  it('flags unintended landmark shift in edit-locality heuristic while permitting targeted CTA edits', () => {
    const before: MarkedElement[] = [
      makeElement({
        markId: 'M1',
        pirNodeId: 'n_nav',
        selector: '#primary-nav',
        tag: 'nav',
        role: 'navigation',
        text: 'Home Docs',
        accessibleName: 'Primary Nav',
        bbox: { x: 0, y: 0, width: 1440, height: 64 },
      }),
      makeElement({
        markId: 'M2',
        pirNodeId: 'n_cta',
        selector: '#hero-cta',
        tag: 'button',
        role: 'button',
        kind: 'interactive',
        text: 'Get Started',
        accessibleName: 'Get Started',
        bbox: { x: 120, y: 260, width: 140, height: 44 },
      }),
    ];

    const after: MarkedElement[] = [
      makeElement({
        markId: 'M1',
        pirNodeId: 'n_nav',
        selector: '#primary-nav',
        tag: 'nav',
        role: 'navigation',
        text: 'Home Docs',
        accessibleName: 'Primary Nav',
        bbox: { x: 72, y: 44, width: 1440, height: 64 },
      }),
      makeElement({
        markId: 'M2',
        pirNodeId: 'n_cta',
        selector: '#hero-cta',
        tag: 'button',
        role: 'button',
        kind: 'interactive',
        text: 'Start Free',
        accessibleName: 'Start Free',
        bbox: { x: 120, y: 260, width: 165, height: 44 },
      }),
    ];

    const diffs = computeSpatialDiff(before, after);
    const report = evaluateEditLocalityHeuristic(
      diffs,
      'Change the hero button text to Start Free',
      after
    );

    expect(report.editLocalityScore).toBeLessThan(85);
    expect(report.violations).toHaveLength(1);
    expect(report.violations[0]).toMatchObject({
      markId: 'M1',
      pirNodeId: 'n_nav',
      expectedByEdit: false,
      severity: 'critical',
      dx: 72,
      dy: 44,
    });
  });
});

describe('detectOverlaps', () => {
  it('flags colliding peer interactive controls and ignores container containment', () => {
    const elements: MarkedElement[] = [
      makeElement({
        markId: 'M1',
        tag: 'section',
        role: 'region',
        kind: 'section',
        bbox: { x: 0, y: 0, width: 800, height: 400 },
      }),
      makeElement({
        markId: 'M2',
        tag: 'button',
        role: 'button',
        kind: 'interactive',
        accessibleName: 'Primary CTA',
        bbox: { x: 100, y: 100, width: 140, height: 44 },
      }),
      makeElement({
        markId: 'M3',
        tag: 'button',
        role: 'button',
        kind: 'interactive',
        accessibleName: 'Overlapping Button',
        bbox: { x: 160, y: 110, width: 140, height: 44 },
      }),
      makeElement({
        markId: 'M4',
        tag: 'a',
        role: 'link',
        kind: 'interactive',
        accessibleName: 'Clean Separate Link',
        bbox: { x: 400, y: 100, width: 120, height: 40 },
      }),
    ];

    const overlaps = detectOverlaps(elements);
    expect(overlaps).toHaveLength(1);
    expect(overlaps[0]).toMatchObject({
      firstMarkId: 'M2',
      secondMarkId: 'M3',
    });
    expect(overlaps[0]!.overlapRatio).toBeGreaterThan(0.3);
  });
});
