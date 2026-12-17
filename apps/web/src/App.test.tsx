import type { PirDocument, PirSourcePatch } from '@prodivix/code-pir';
import type { WebEvalReport } from '@prodivix/web-eval';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SHOWCASE_PRESETS } from '@/presets/sampleSites';
import App from './App';

const createMockPir = (
  source: string,
  sourcePath = 'index.html'
): PirDocument => {
  if (/\.tsx$/i.test(sourcePath)) {
    return {
      version: 1,
      sourcePath,
      framework: 'react-tsx',
      componentName: 'Dashboard',
      rootIds: ['pir-tsx-main'],
      nodes: {
        'pir-tsx-main': {
          id: 'pir-tsx-main',
          kind: 'element',
          parentId: null,
          children: ['pir-tsx-h1'],
          span: {
            start: 0,
            end: 80,
            startLine: 4,
            startColumn: 5,
            endLine: 8,
            endColumn: 12,
          },
          role: 'main',
          tag: 'main',
          className: 'p-8',
          props: {},
          dynamicProps: [],
          events: [],
        },
        'pir-tsx-h1': {
          id: 'pir-tsx-h1',
          kind: 'element',
          parentId: 'pir-tsx-main',
          children: [],
          span: {
            start: 20,
            end: 60,
            startLine: 5,
            startColumn: 7,
            endLine: 5,
            endColumn: 47,
          },
          role: 'heading',
          tag: 'h1',
          text: 'Imported TSX Dashboard',
          textSpan: {
            start: 25,
            end: 47,
            startLine: 5,
            startColumn: 12,
            endLine: 5,
            endColumn: 34,
          },
          className: 'text-3xl font-bold',
          props: {},
          dynamicProps: [],
          events: [],
        },
      },
      stats: {
        totalNodes: 2,
        elementCount: 2,
        componentCount: 0,
        codeIslandCount: 0,
        liftCoverageRatio: 1,
        interactiveCount: 0,
        suspectedNoopHandlerCount: 0,
      },
      warnings: [],
    };
  }

  const isPricing = source.includes('Kestrel Cloud');
  const headingText = isPricing
    ? 'Simple, transparent pricing'
    : source.includes('Patched Headline')
      ? 'Patched Headline'
      : 'RelayOps Developer Changelog';

  return {
    version: 1,
    sourcePath: 'index.html',
    framework: 'html',
    rootIds: ['pir-header', 'pir-main'],
    nodes: {
      'pir-header': {
        id: 'pir-header',
        kind: 'element',
        parentId: null,
        children: isPricing ? [] : ['pir-dead-link'],
        span: {
          start: 0,
          end: 40,
          startLine: 10,
          startColumn: 1,
          endLine: 14,
          endColumn: 10,
        },
        role: 'header',
        tag: 'header',
        className: 'border-b bg-white',
        props: { id: 'site-header' },
        dynamicProps: [],
        events: [],
      },
      ...(!isPricing
        ? {
            'pir-dead-link': {
              id: 'pir-dead-link',
              kind: 'element' as const,
              parentId: 'pir-header',
              children: [],
              span: {
                start: 41,
                end: 80,
                startLine: 12,
                startColumn: 5,
                endLine: 12,
                endColumn: 44,
              },
              role: 'link' as const,
              tag: 'a',
              text: 'Features',
              textSpan: {
                start: 60,
                end: 68,
                startLine: 12,
                startColumn: 24,
                endLine: 12,
                endColumn: 32,
              },
              className: 'text-sm text-neutral-600',
              props: { href: '#' },
              dynamicProps: [],
              events: [],
            },
          }
        : {}),
      'pir-main': {
        id: 'pir-main',
        kind: 'element',
        parentId: null,
        children: [
          ...(!isPricing ? ['pir-eyebrow'] : []),
          'pir-h1',
          ...(isPricing ? [] : ['pir-testimonials']),
        ],
        span: {
          start: 81,
          end: 260,
          startLine: 16,
          startColumn: 1,
          endLine: 45,
          endColumn: 8,
        },
        role: 'main',
        tag: 'main',
        props: {},
        dynamicProps: [],
        events: [],
      },
      ...(!isPricing
        ? {
            'pir-eyebrow': {
              id: 'pir-eyebrow',
              kind: 'element' as const,
              parentId: 'pir-main',
              children: [],
              span: {
                start: 85,
                end: 99,
                startLine: 17,
                startColumn: 9,
                endLine: 17,
                endColumn: 80,
              },
              role: 'badge' as const,
              tag: 'span',
              text: 'LOCAL-FIRST · WCAG 2.2 AA · ZERO BACKEND · REACT 19 + TAILWIND',
              className: 'slop-badge text-neutral-300',
              props: {},
              dynamicProps: [],
              events: [],
            },
          }
        : {}),
      'pir-h1': {
        id: 'pir-h1',
        kind: 'element',
        parentId: 'pir-main',
        children: [],
        span: {
          start: 100,
          end: 160,
          startLine: 18,
          startColumn: 9,
          endLine: 18,
          endColumn: 69,
        },
        role: 'heading',
        tag: 'h1',
        text: headingText,
        textSpan: {
          start: 112,
          end: 140,
          startLine: 18,
          startColumn: 21,
          endLine: 18,
          endColumn: 49,
        },
        className: 'text-4xl font-bold tracking-tight text-neutral-900',
        props: {},
        dynamicProps: [],
        events: [],
      },
      ...(!isPricing
        ? {
            'pir-testimonials': {
              id: 'pir-testimonials',
              kind: 'element' as const,
              parentId: 'pir-main',
              children: [],
              span: {
                start: 180,
                end: 250,
                startLine: 34,
                startColumn: 7,
                endLine: 42,
                endColumn: 17,
              },
              role: 'section' as const,
              tag: 'section',
              text: 'Trusted by 10,000+ Teams',
              className: 'max-w-5xl mx-auto px-6 py-10',
              props: { id: 'fake-testimonials' },
              dynamicProps: [],
              events: [],
            },
          }
        : {}),
    },
    stats: {
      totalNodes: isPricing ? 3 : 6,
      elementCount: isPricing ? 3 : 6,
      componentCount: 0,
      codeIslandCount: 0,
      liftCoverageRatio: 1,
      interactiveCount: isPricing ? 2 : 3,
      suspectedNoopHandlerCount: isPricing ? 0 : 1,
    },
    warnings: [],
  };
};

const createMockEvalReport = (): WebEvalReport => ({
  version: 1,
  evaluatedAt: '2026-12-17T12:00:00.000Z',
  prompt: 'Build a minimal developer changelog page for RelayOps.',
  editPrompt:
    "Change the primary release notes button label to 'Read v2.4 Changelog'.",
  overallScore: 54,
  grade: 'F',
  wcag: {
    score: 68,
    level: 'fail',
    axeViolations: [
      {
        id: 'color-contrast',
        impact: 'serious',
        description:
          'Elements must meet minimum color contrast ratio thresholds',
        helpUrl: 'https://dequeuniversity.com/rules/axe/4.10/color-contrast',
        nodes: [{ target: ['.slop-badge'], html: '<span class="slop-badge">' }],
      },
    ],
    keyboardAudit: {
      tabStepsTested: 8,
      focusVisibleRatio: 0.75,
      trapped: false,
      skippedHeadingLevels: [],
      undersizedTouchTargets: [
        { selector: '.tiny-btn', width: 18, height: 18 },
      ],
    },
    semanticFindings: [],
  },
  bloat: {
    score: 42,
    bloatElementRatio: 0.45,
    bloatAreaRatio: 0.38,
    deadControlRatio: 0.5,
    metaCopyCount: 2,
    metaCopyAreaRatio: 0.08,
    judgedBy: 'heuristic',
    items: [
      {
        markId: 'M3',
        selector: '.slop-badge',
        pirNodeId: 'pir-eyebrow',
        label: 'LOCAL-FIRST · WCAG 2.2 AA · ZERO BACKEND · REACT 19 + TAILWIND',
        bbox: { x: 80, y: 120, width: 420, height: 24 },
        areaRatio: 0.04,
        classification: 'meta-copy',
        metaCopyKind: 'prompt-leakage',
        reason:
          'Surfaces internal prompt constraints and tech stack to end users.',
        suggestedAction: 'remove',
      },
      {
        markId: 'M7',
        selector: '#fake-testimonials',
        pirNodeId: 'pir-testimonials',
        label: 'Trusted by 10,000+ Teams',
        bbox: { x: 80, y: 520, width: 960, height: 210 },
        areaRatio: 0.24,
        classification: 'unrequested-bloat',
        reason:
          'Fake social proof testimonials were not requested in the prompt.',
        suggestedAction: 'remove',
      },
    ],
  },
  layout: {
    score: 52,
    judgedBy: 'heuristic',
    overflowCheck: [
      { viewport: 'desktop', hasHorizontalOverflow: false, overflowPx: 0 },
      { viewport: 'mobile', hasHorizontalOverflow: false, overflowPx: 0 },
    ],
    overlapCount: 0,
    interactionJumps: [],
    editLocality: {
      editPrompt:
        "Change the primary release notes button label to 'Read v2.4 Changelog'.",
      editLocalityScore: 48,
      diffs: [],
      violations: [
        {
          markId: 'M1',
          pirNodeId: 'pir-header',
          label: 'Site Header',
          expectedByEdit: false,
          severity: 'serious',
          reason:
            'Header shifted downward by 56px outside the requested button label edit.',
          dx: 0,
          dy: 56,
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
    desktopCleanBase64:
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
    desktopSomBase64:
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
    editDiffBase64:
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  },
  repairIssues: [
    {
      category: 'bloat',
      severity: 'serious',
      summary: 'Remove unrequested fake testimonials section.',
      pirNodeId: 'pir-testimonials',
    },
  ],
});

interface RecordedCall {
  url: string;
  body?: Record<string, unknown>;
}

describe('Prodivix Studio v2 App', () => {
  let calls: RecordedCall[] = [];

  beforeEach(() => {
    calls = [];
    localStorage.clear();

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === 'string' ? input : input.toString();
        const body =
          typeof init?.body === 'string'
            ? (JSON.parse(init.body) as Record<string, unknown>)
            : undefined;
        calls.push({ url, body });

        if (url === '/api/status') {
          return new Response(
            JSON.stringify({
              serverConfigured: false,
              provider: null,
              model: null,
              demoFallbackAvailable: true,
            }),
            { status: 200 }
          );
        }

        if (url === '/api/lift') {
          const src = typeof body?.source === 'string' ? body.source : '';
          const path =
            typeof body?.sourcePath === 'string'
              ? body.sourcePath
              : 'index.html';
          const pir = createMockPir(src, path);
          const isTsx = pir.framework === 'react-tsx';
          return new Response(
            JSON.stringify({
              pir,
              instrumentedSource: src,
              llmOutline: isTsx ? '[pir-tsx-h1] <h1>' : '[pir-h1] <h1>',
              ...(isTsx
                ? {
                    previewHtml:
                      '<!doctype html><html><body><div id="root"><main data-pir-id="pir-tsx-main"><h1 data-pir-id="pir-tsx-h1">Imported TSX Dashboard</h1></main></div></body></html>',
                  }
                : {}),
            }),
            { status: 200 }
          );
        }

        if (url === '/api/patch') {
          const src = typeof body?.source === 'string' ? body.source : '';
          const patch = body?.patch as PirSourcePatch | undefined;
          let nextSource = src;
          if (patch?.kind === 'update-text') {
            nextSource = src.replace(
              'RelayOps Developer Changelog',
              patch.text
            );
          } else if (patch?.kind === 'delete-node') {
            nextSource = src.replace('Trusted by 10,000+ Teams', '');
          }
          const pir = createMockPir(nextSource);
          return new Response(
            JSON.stringify({
              source: nextSource,
              pir,
              instrumentedSource: nextSource,
              llmOutline: '[pir-h1] <h1>',
            }),
            { status: 200 }
          );
        }

        if (url === '/api/import-project') {
          if (body?.kind === 'directory') {
            const dirPath = String(body.dirPath ?? '');
            const isAstro = /DrifterPoetry/i.test(dirPath);
            if (isAstro) {
              return new Response(
                JSON.stringify({
                  sessionId: 'proj-astro',
                  name: 'DrifterPoetry',
                  kind: 'directory',
                  dirPath,
                  projectType: 'astro',
                  files: [
                    'src/pages/index.astro',
                    'src/components/SiteHeader.astro',
                  ],
                  activeFile: 'src/pages/index.astro',
                  source:
                    '---\nconst title = "Poems";\n---\n<main><h1>Poems</h1></main>',
                  framework: 'astro',
                  pir: createMockPir('<h1>Poems</h1>', 'src/pages/index.astro'),
                  pirOutline: '[pir-h1] <h1>',
                  previewUrl: null,
                  previewNotice:
                    'No built dist/ folder found. Inspect source files in PIR or Code, or connect a running dev server URL.',
                  evalTarget: null,
                }),
                { status: 200 }
              );
            }
            return new Response(
              JSON.stringify({
                sessionId: 'proj-namekura',
                name: 'NameKura',
                kind: 'directory',
                dirPath,
                projectType: 'react-vite',
                files: ['src/App.tsx', 'src/components/TopIslands.tsx'],
                activeFile: 'src/App.tsx',
                source:
                  'export default function App() { return <main><h1>NameKura</h1></main>; }',
                framework: 'react-tsx',
                pir: createMockPir('<h1>NameKura</h1>', 'src/App.tsx'),
                pirOutline: '[pir-tsx-h1] <h1>',
                previewUrl: 'http://127.0.0.1:41234/NameKura/',
                previewNotice: null,
                evalTarget: { kind: 'directory', dirPath: `${dirPath}\\dist` },
              }),
              { status: 200 }
            );
          }
        }

        if (url === '/api/project-file') {
          const filePath = String(
            body?.filePath ?? 'src/components/TopIslands.tsx'
          );
          return new Response(
            JSON.stringify({
              filePath,
              source:
                'export function TopIslands() { return <header><h1>Top Islands Header</h1></header>; }',
              framework: 'react-tsx',
              pir: {
                ...createMockPir('', filePath),
                nodes: {
                  'pir-ti-header': {
                    id: 'pir-ti-header',
                    kind: 'element',
                    parentId: null,
                    children: [],
                    span: {
                      start: 0,
                      end: 40,
                      startLine: 1,
                      startColumn: 1,
                      endLine: 1,
                      endColumn: 41,
                    },
                    role: 'header',
                    tag: 'header',
                    text: 'Top Islands Header',
                    props: {},
                    dynamicProps: [],
                    events: [],
                  },
                },
                rootIds: ['pir-ti-header'],
              },
              pirOutline: '[pir-ti-header] <header>',
            }),
            { status: 200 }
          );
        }

        if (url === '/api/eval') {
          return new Response(
            JSON.stringify({
              report: createMockEvalReport(),
              usedLlmJudges: false,
            }),
            { status: 200 }
          );
        }

        return new Response(JSON.stringify({ error: 'Not found' }), {
          status: 404,
        });
      })
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('renders clean accessible Studio shell without implementation meta-copy', async () => {
    const { container } = render(<App />);

    expect(
      screen.getByRole('heading', { level: 1, name: 'Prodivix Studio' })
    ).toBeTruthy();
    expect(screen.getByRole('main')).toBeTruthy();
    expect(screen.getByLabelText('Showcase preset')).toBeTruthy();
    expect(screen.getByText('Snapshots (2)')).toBeTruthy();

    await waitFor(() => {
      expect(screen.getByText('100% lifted')).toBeTruthy();
    });

    expect(screen.getByText('RelayOps Developer Changelog')).toBeTruthy();
    expect(screen.getByText('1 NOOP')).toBeTruthy();

    // Strict heading order (no skipped levels) and zero implementation buzzword leakage in Studio UI.
    const headings = Array.from(
      container.querySelectorAll('h1,h2,h3,h4,h5,h6')
    );
    let prevLevel = 0;
    for (const h of headings) {
      const level = Number(h.tagName.slice(1));
      if (prevLevel > 0) {
        expect(level).toBeLessThanOrEqual(prevLevel + 1);
      }
      prevLevel = level;
    }

    const visibleText = container.textContent ?? '';
    expect(visibleText).not.toMatch(
      /Code-First AI|Lossless Code → PIR|Playwright Chromium Captures|Local Vite Middleware|@prodivix\/web-eval/i
    );

    // Agentic UX Walkthrough toggle is present and disabled until an API key is configured.
    const agenticToggle = screen.getByRole('switch', {
      name: 'Agentic UX Walkthrough',
    }) as HTMLButtonElement;
    expect(agenticToggle.disabled).toBe(true);
  });

  it('switches presets and updates intent prompt and PIR tree', async () => {
    render(<App />);

    const presetSelect = screen.getByLabelText(
      'Showcase preset'
    ) as HTMLSelectElement;
    fireEvent.change(presetSelect, { target: { value: 'clean-pricing' } });

    await waitFor(() => {
      expect(screen.getByText('Simple, transparent pricing')).toBeTruthy();
    });

    const intentBox = screen.getByLabelText(
      'Target Intent'
    ) as HTMLTextAreaElement;
    expect(intentBox.value).toContain('Kestrel Cloud');
    expect(screen.getByText('Snapshots (1)')).toBeTruthy();
  });

  it('selects a PIR node, patches its text via /api/patch, and supports snapshot rollback', async () => {
    render(<App />);

    await waitFor(() => {
      expect(screen.getByText('RelayOps Developer Changelog')).toBeTruthy();
    });

    fireEvent.click(screen.getByText('RelayOps Developer Changelog'));

    const textInput = screen.getByLabelText('Text Content') as HTMLInputElement;
    expect(textInput.value).toBe('RelayOps Developer Changelog');

    fireEvent.change(textInput, { target: { value: 'Patched Headline' } });
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));

    await waitFor(() => {
      expect(screen.getByText('Snapshots (3)')).toBeTruthy();
    });

    const patchCall = calls.find((c) => c.url === '/api/patch');
    expect(patchCall?.body?.patch).toEqual({
      kind: 'update-text',
      nodeId: 'pir-h1',
      text: 'Patched Headline',
    });

    fireEvent.click(screen.getByRole('button', { name: 'Code' }));
    const codeEditor = screen.getByLabelText(
      'Website source code'
    ) as HTMLTextAreaElement;
    expect(codeEditor.value).toContain('Patched Headline');

    const rollbackButtons = screen.getAllByRole('button', { name: 'Rollback' });
    fireEvent.click(rollbackButtons[rollbackButtons.length - 1]!);

    await waitFor(() => {
      expect(
        (screen.getByLabelText('Website source code') as HTMLTextAreaElement)
          .value
      ).toContain('View Release Notes');
    });
  });

  it('surfaces meta-copy leakage and bloat in evaluation, prunes nodes, and opens diff screenshot', async () => {
    render(<App />);

    await waitFor(() => {
      expect(screen.getByText('100% lifted')).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Run Evaluation' }));

    await waitFor(() => {
      expect(screen.getByText('54 / 100')).toBeTruthy();
    });

    const evalCall = calls.find((c) => c.url === '/api/eval');
    expect(evalCall?.body?.beforeSource).toBeTruthy();
    expect(evalCall?.body?.editPrompt).toContain('Read v2.4 Changelog');

    expect(screen.getByText(/2 meta-copy \(8%\)/)).toBeTruthy();
    expect(screen.getByText('Prompt Leak')).toBeTruthy();
    expect(screen.getByText('Trusted by 10,000+ Teams')).toBeTruthy();
    expect(screen.getByText('Shift Regression')).toBeTruthy();

    // 1-click Prune on Meta-Copy finding calls /api/patch delete-node
    fireEvent.click(screen.getByRole('button', { name: 'Prune' }));
    await waitFor(() => {
      const metaPruneCall = calls.find(
        (c) =>
          c.url === '/api/patch' &&
          (c.body?.patch as PirSourcePatch | undefined)?.kind ===
            'delete-node' &&
          (c.body?.patch as { nodeId?: string } | undefined)?.nodeId ===
            'pir-eyebrow'
      );
      expect(metaPruneCall).toBeTruthy();
    });

    // 1-click Prune Element on unrequested bloat item
    fireEvent.click(screen.getByRole('button', { name: 'Prune Element' }));
    await waitFor(() => {
      const bloatPruneCall = calls.find(
        (c) =>
          c.url === '/api/patch' &&
          (c.body?.patch as PirSourcePatch | undefined)?.kind ===
            'delete-node' &&
          (c.body?.patch as { nodeId?: string } | undefined)?.nodeId ===
            'pir-testimonials'
      );
      expect(bloatPruneCall).toBeTruthy();
    });

    fireEvent.click(
      screen.getByRole('button', { name: 'View Spatial Edit Diff' })
    );
    expect(
      screen.getByAltText('Spatial Edit Diff evaluation capture')
    ).toBeTruthy();
  });

  it('contrasts meta-copy slop in bloated preset against clean pricing preset', () => {
    const bloated = SHOWCASE_PRESETS[0]!;
    const clean = SHOWCASE_PRESETS[1]!;

    expect(bloated.source).toContain('LOCAL-FIRST');
    expect(bloated.source).toContain('REACT 19 + TAILWIND');
    expect(bloated.source).toContain(
      'Explore, view, and manage the features listed below in this responsive layout.'
    );
    expect(clean.source).not.toMatch(
      /LOCAL-FIRST|ZERO BACKEND|REACT 19|LocalStorage|responsive layout/i
    );
  });

  it('imports a React TSX file via the Import modal, lifts PIR, and renders live previewHtml in iframe', async () => {
    render(<App />);

    await waitFor(() => {
      expect(screen.getByText('100% lifted')).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Import' }));

    const fileNameInput = screen.getByLabelText(
      'File Name'
    ) as HTMLInputElement;
    const promptInput = screen.getByLabelText(
      'Original Prompt (Optional)'
    ) as HTMLInputElement;
    const codeInput = screen.getByLabelText(
      'Source Code'
    ) as HTMLTextAreaElement;

    fireEvent.change(fileNameInput, { target: { value: 'Dashboard.tsx' } });
    fireEvent.change(promptInput, {
      target: { value: 'Build a minimal metrics dashboard' },
    });
    fireEvent.change(codeInput, {
      target: {
        value:
          'export default function Dashboard() { return <main className="p-8"><h1 className="text-3xl font-bold">Imported TSX Dashboard</h1></main>; }',
      },
    });

    const importButtons = screen.getAllByRole('button', { name: 'Import' });
    fireEvent.click(importButtons[importButtons.length - 1]!);

    await waitFor(() => {
      expect(screen.getByText('Imported TSX Dashboard')).toBeTruthy();
    });

    const presetSelect = screen.getByLabelText(
      'Showcase preset'
    ) as HTMLSelectElement;
    expect(presetSelect.value).toBe('__imported__');
    expect(
      screen.getByRole('option', { name: 'Imported: Dashboard.tsx' })
    ).toBeTruthy();

    const iframe = screen.getByTitle(
      'Prodivix live website preview'
    ) as HTMLIFrameElement;
    expect(iframe.getAttribute('srcdoc')).toContain('Imported TSX Dashboard');
    expect(iframe.getAttribute('srcdoc')).toContain('prodivix:pir-select');
  });

  it('imports a local project folder via Project/URL tab, switches project files, and evaluates its dist target', async () => {
    render(<App />);

    await waitFor(() => {
      expect(screen.getByText('100% lifted')).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Import' }));
    fireEvent.click(screen.getByRole('tab', { name: 'Project / URL' }));

    const targetInput = screen.getByLabelText(
      'Folder Path or Live URL'
    ) as HTMLInputElement;
    fireEvent.change(targetInput, {
      target: { value: 'D:\\Projects\\NameKura' },
    });

    const importButtons = screen.getAllByRole('button', { name: 'Import' });
    fireEvent.click(importButtons[importButtons.length - 1]!);

    await waitFor(() => {
      expect(
        screen.getByRole('option', { name: 'Imported: NameKura' })
      ).toBeTruthy();
    });

    const iframe = screen.getByTitle(
      'Prodivix live website preview'
    ) as HTMLIFrameElement;
    expect(iframe.getAttribute('src')).toBe('http://127.0.0.1:41234/NameKura/');

    const fileSelect = screen.getByLabelText(
      'Project file'
    ) as HTMLSelectElement;
    expect(fileSelect.value).toBe('src/App.tsx');
    fireEvent.change(fileSelect, {
      target: { value: 'src/components/TopIslands.tsx' },
    });

    await waitFor(() => {
      expect(screen.getByText('Top Islands Header')).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Run Evaluation' }));
    await waitFor(() => {
      const evalCall = calls.find((c) => c.url === '/api/eval');
      expect(evalCall?.body?.evalTarget).toEqual({
        kind: 'directory',
        dirPath: 'D:\\Projects\\NameKura\\dist',
      });
    });
  });

  it('imports an unbuilt Astro project and allows connecting a running dev server URL', async () => {
    render(<App />);

    await waitFor(() => {
      expect(screen.getByText('100% lifted')).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Import' }));
    fireEvent.click(screen.getByRole('tab', { name: 'Project / URL' }));

    fireEvent.change(screen.getByLabelText('Folder Path or Live URL'), {
      target: { value: 'D:\\Projects\\DrifterPoetry' },
    });

    const importButtons = screen.getAllByRole('button', { name: 'Import' });
    fireEvent.click(importButtons[importButtons.length - 1]!);

    await waitFor(() => {
      expect(screen.getByText(/No built dist\/ folder found/)).toBeTruthy();
    });

    fireEvent.change(screen.getByLabelText('Dev Server URL'), {
      target: { value: 'http://localhost:4321' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Connect' }));

    await waitFor(() => {
      const iframe = screen.getByTitle(
        'Prodivix live website preview'
      ) as HTMLIFrameElement;
      expect(iframe.getAttribute('src')).toBe('http://localhost:4321/');
    });
  });
});
