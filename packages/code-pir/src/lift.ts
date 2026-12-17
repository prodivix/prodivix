import { hasAstroFrontmatter, liftAstroToPir } from './liftAstro.js';
import { liftHtmlToPir } from './liftHtml.js';
import { liftTsxToPir } from './liftTsx.js';
import type {
  LiftCodeOptions,
  PirDocument,
  PirFramework,
  PirLiftStats,
  PirNode,
} from './types.js';

const INTERACTIVE_TAGS = new Set([
  'a',
  'button',
  'input',
  'select',
  'textarea',
  'summary',
]);

const INTERACTIVE_ROLES = new Set(['cta', 'button', 'link', 'input']);

const INTERACTIVE_ARIA_ROLES = new Set([
  'button',
  'link',
  'tab',
  'menuitem',
  'checkbox',
  'switch',
  'radio',
  'textbox',
  'searchbox',
  'combobox',
  'slider',
]);

const detectFramework = (
  source: string,
  options?: LiftCodeOptions
): PirFramework => {
  if (
    options?.framework === 'html' ||
    options?.framework === 'react-tsx' ||
    options?.framework === 'astro'
  ) {
    return options.framework;
  }

  const path = (options?.sourcePath ?? '').toLowerCase();
  if (path.endsWith('.astro')) {
    return 'astro';
  }
  if (path.endsWith('.html') || path.endsWith('.htm')) {
    return 'html';
  }
  if (
    path.endsWith('.tsx') ||
    path.endsWith('.jsx') ||
    path.endsWith('.ts') ||
    path.endsWith('.js') ||
    path.endsWith('.mts') ||
    path.endsWith('.mjs')
  ) {
    return 'react-tsx';
  }

  if (hasAstroFrontmatter(source)) {
    return 'astro';
  }

  const trimmed = source.trimStart();
  const hasTsxSignals =
    /\bexport\s+(?:default|function|const|class)\b/.test(source) ||
    /\bimport\s+[\s\S]+?\s+from\s+['"]/.test(source) ||
    /\bclassName\s*=/.test(source) ||
    /\bon[A-Z][A-Za-z]+\s*=\s*\{/.test(source) ||
    /\buse(?:State|Effect|Memo|Callback|Ref)\s*\(/.test(source);

  if (hasTsxSignals) {
    return 'react-tsx';
  }

  if (
    /^<!doctype\s+html\b/i.test(trimmed) ||
    /<html\b/i.test(source) ||
    /<head\b/i.test(source) ||
    /<body\b/i.test(source)
  ) {
    return 'html';
  }

  if (
    trimmed.startsWith('<') &&
    /\bclass\s*=/.test(source) &&
    !/\bclassName\s*=/.test(source)
  ) {
    return 'html';
  }

  return 'react-tsx';
};

const isInteractiveNode = (node: PirNode): boolean => {
  if (node.kind === 'code-island') {
    return false;
  }
  if (node.events.length > 0) {
    return true;
  }
  if (INTERACTIVE_ROLES.has(node.role)) {
    return true;
  }
  if (node.kind === 'element' && INTERACTIVE_TAGS.has(node.tag.toLowerCase())) {
    return true;
  }
  if (
    typeof node.props.role === 'string' &&
    INTERACTIVE_ARIA_ROLES.has(node.props.role.toLowerCase())
  ) {
    return true;
  }
  if (node.props.tabIndex !== undefined || node.props.tabindex !== undefined) {
    return true;
  }
  return false;
};

export const computePirLiftStats = (
  nodes: Record<string, PirNode>
): PirLiftStats => {
  const list = Object.values(nodes);
  let elementCount = 0;
  let componentCount = 0;
  let codeIslandCount = 0;
  let interactiveCount = 0;
  let suspectedNoopHandlerCount = 0;

  for (const node of list) {
    if (node.kind === 'element') {
      elementCount += 1;
    } else if (node.kind === 'component') {
      componentCount += 1;
    } else {
      codeIslandCount += 1;
    }

    if (isInteractiveNode(node)) {
      interactiveCount += 1;
    }

    if (node.kind !== 'code-island') {
      for (const evt of node.events) {
        if (evt.isSuspectedNoop) {
          suspectedNoopHandlerCount += 1;
        }
      }
    }
  }

  const totalNodes = list.length;
  const liftCoverageRatio =
    totalNodes === 0 ? 0 : (elementCount + componentCount) / totalNodes;

  return {
    totalNodes,
    elementCount,
    componentCount,
    codeIslandCount,
    liftCoverageRatio,
    interactiveCount,
    suspectedNoopHandlerCount,
  };
};

/**
 * Progressively lifts real-world React/TSX or standalone HTML source code into
 * a lossless PirDocument with exact UTF-16 SourceSpans, Tailwind tokens,
 * semantic roles, event no-op detection, and summary statistics.
 */
export const liftCodeToPir = (
  source: string,
  options?: LiftCodeOptions
): PirDocument => {
  const framework = detectFramework(source, options);
  const sourcePath =
    options?.sourcePath ??
    (framework === 'html'
      ? 'index.html'
      : framework === 'astro'
        ? 'index.astro'
        : 'App.tsx');

  if (framework === 'html') {
    const lifted = liftHtmlToPir(source);
    return {
      version: 1,
      sourcePath,
      framework,
      rootIds: lifted.rootIds,
      nodes: lifted.nodes,
      stats: computePirLiftStats(lifted.nodes),
      warnings: lifted.warnings,
    };
  }

  if (framework === 'astro') {
    const lifted = liftAstroToPir(source, sourcePath);
    return {
      version: 1,
      sourcePath,
      framework,
      rootIds: lifted.rootIds,
      nodes: lifted.nodes,
      stats: computePirLiftStats(lifted.nodes),
      warnings: lifted.warnings,
    };
  }

  const lifted = liftTsxToPir(source, sourcePath);
  const doc: PirDocument = {
    version: 1,
    sourcePath,
    framework,
    rootIds: lifted.rootIds,
    nodes: lifted.nodes,
    stats: computePirLiftStats(lifted.nodes),
    warnings: lifted.warnings,
  };
  if (lifted.componentName !== undefined) {
    doc.componentName = lifted.componentName;
  }
  return doc;
};
