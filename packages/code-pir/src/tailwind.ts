import type { PirTailwindTokens } from './types.js';

type TokenCategory = keyof PirTailwindTokens;

const LAYOUT_EXACT = new Set([
  'block',
  'inline-block',
  'inline',
  'flex',
  'inline-flex',
  'grid',
  'inline-grid',
  'table',
  'inline-table',
  'table-caption',
  'table-cell',
  'table-column',
  'table-column-group',
  'table-footer-group',
  'table-header-group',
  'table-row-group',
  'table-row',
  'flow-root',
  'contents',
  'list-item',
  'hidden',
  'static',
  'fixed',
  'absolute',
  'relative',
  'sticky',
  'container',
  'isolate',
  'isolation-auto',
  'visible',
  'invisible',
  'collapse',
  'grow',
  'shrink',
  'sr-only',
  'not-sr-only',
]);

const LAYOUT_PREFIXES = [
  'flex-',
  'grid-',
  'col-',
  'row-',
  'auto-cols-',
  'auto-rows-',
  'items-',
  'justify-',
  'content-',
  'self-',
  'place-',
  'order-',
  'grow-',
  'shrink-',
  'basis-',
  'inset-',
  'top-',
  'right-',
  'bottom-',
  'left-',
  'start-',
  'end-',
  'z-',
  'overflow-',
  'overscroll-',
  'float-',
  'clear-',
  'object-',
  'columns-',
  'break-after-',
  'break-before-',
  'break-inside-',
  'box-',
  'aspect-',
];

const SPACING_PREFIXES = [
  'p-',
  'px-',
  'py-',
  'pt-',
  'pr-',
  'pb-',
  'pl-',
  'ps-',
  'pe-',
  'm-',
  'mx-',
  'my-',
  'mt-',
  'mr-',
  'mb-',
  'ml-',
  'ms-',
  'me-',
  'gap-',
  'space-x-',
  'space-y-',
];

const SIZING_PREFIXES = [
  'w-',
  'min-w-',
  'max-w-',
  'h-',
  'min-h-',
  'max-h-',
  'size-',
];

const TYPOGRAPHY_EXACT = new Set([
  'italic',
  'not-italic',
  'antialiased',
  'subpixel-antialiased',
  'truncate',
  'uppercase',
  'lowercase',
  'capitalize',
  'normal-case',
  'underline',
  'overline',
  'line-through',
  'no-underline',
  'prose',
  'tabular-nums',
  'lining-nums',
  'oldstyle-nums',
  'proportional-nums',
  'normal-nums',
  'ordinal',
  'slashed-zero',
  'diagonal-fractions',
  'stacked-fractions',
  'break-normal',
  'break-words',
  'break-all',
  'break-keep',
  'list-none',
  'list-disc',
  'list-decimal',
  'list-inside',
  'list-outside',
]);

const TYPOGRAPHY_PREFIXES = [
  'font-',
  'leading-',
  'tracking-',
  'line-clamp-',
  'underline-offset-',
  'whitespace-',
  'hyphens-',
  'align-',
  'indent-',
  'prose-',
];

const TEXT_TYPOGRAPHY_SUFFIXES = new Set([
  'xs',
  'sm',
  'base',
  'lg',
  'xl',
  '2xl',
  '3xl',
  '4xl',
  '5xl',
  '6xl',
  '7xl',
  '8xl',
  '9xl',
  'left',
  'center',
  'right',
  'justify',
  'start',
  'end',
  'wrap',
  'nowrap',
  'balance',
  'pretty',
  'ellipsis',
  'clip',
]);

const BG_NON_COLOR_SUFFIXES = new Set([
  'auto',
  'cover',
  'contain',
  'bottom',
  'center',
  'left',
  'left-bottom',
  'left-top',
  'right',
  'right-bottom',
  'right-top',
  'top',
  'repeat',
  'no-repeat',
  'repeat-x',
  'repeat-y',
  'repeat-round',
  'repeat-space',
  'fixed',
  'local',
  'scroll',
  'origin-border',
  'origin-padding',
  'origin-content',
  'clip-border',
  'clip-padding',
  'clip-content',
  'clip-text',
  'none',
]);

const BORDER_EFFECT_SUFFIXES = new Set([
  '0',
  '2',
  '4',
  '8',
  'x',
  'y',
  't',
  'r',
  'b',
  'l',
  's',
  'e',
  'x-0',
  'x-2',
  'x-4',
  'x-8',
  'y-0',
  'y-2',
  'y-4',
  'y-8',
  't-0',
  't-2',
  't-4',
  't-8',
  'r-0',
  'r-2',
  'r-4',
  'r-8',
  'b-0',
  'b-2',
  'b-4',
  'b-8',
  'l-0',
  'l-2',
  'l-4',
  'l-8',
  's-0',
  's-2',
  's-4',
  's-8',
  'e-0',
  'e-2',
  'e-4',
  'e-8',
  'solid',
  'dashed',
  'dotted',
  'double',
  'hidden',
  'none',
  'collapse',
  'separate',
]);

const SHADOW_EFFECT_SUFFIXES = new Set([
  '2xs',
  'xs',
  'sm',
  'md',
  'lg',
  'xl',
  '2xl',
  'inner',
  'none',
]);

const RING_EFFECT_SUFFIXES = new Set([
  '0',
  '1',
  '2',
  '4',
  '8',
  'inset',
  'offset-0',
  'offset-1',
  'offset-2',
  'offset-4',
  'offset-8',
]);

const OUTLINE_EFFECT_SUFFIXES = new Set([
  '0',
  '1',
  '2',
  '4',
  '8',
  'none',
  'dashed',
  'dotted',
  'double',
  'hidden',
  'offset-0',
  'offset-1',
  'offset-2',
  'offset-4',
  'offset-8',
]);

const EFFECTS_EXACT = new Set([
  'rounded',
  'shadow',
  'border',
  'ring',
  'outline',
  'blur',
  'drop-shadow',
  'grayscale',
  'invert',
  'sepia',
  'transition',
  'transform',
  'transform-gpu',
  'transform-cpu',
  'transform-none',
]);

const EFFECTS_PREFIXES = [
  'rounded-',
  'opacity-',
  'mix-blend-',
  'bg-blend-',
  'blur-',
  'brightness-',
  'contrast-',
  'drop-shadow-',
  'grayscale-',
  'hue-rotate-',
  'invert-',
  'saturate-',
  'sepia-',
  'backdrop-',
  'transition-',
  'duration-',
  'ease-',
  'delay-',
  'animate-',
  'scale-',
  'rotate-',
  'translate-',
  'skew-',
  'origin-',
];

const COLOR_PREFIXES = [
  'from-',
  'via-',
  'to-',
  'fill-',
  'stroke-',
  'accent-',
  'caret-',
  'placeholder-',
];

const DECORATION_TYPOGRAPHY_SUFFIXES = new Set([
  'solid',
  'double',
  'dotted',
  'dashed',
  'wavy',
  'auto',
  'from-font',
  '0',
  '1',
  '2',
  '4',
  '8',
  'clone',
  'slice',
]);

/**
 * Strips variant prefixes (e.g. `md:hover:`, `dark:`, `[&>svg]:`), important
 * markers (`!`), and negative signs (`-`) while respecting bracketed arbitrary
 * expressions.
 */
const extractBaseUtility = (token: string): string => {
  let bracketDepth = 0;
  let parenDepth = 0;
  let lastColon = -1;

  for (let i = 0; i < token.length; i += 1) {
    const ch = token[i];
    if (ch === '[') bracketDepth += 1;
    else if (ch === ']' && bracketDepth > 0) bracketDepth -= 1;
    else if (ch === '(') parenDepth += 1;
    else if (ch === ')' && parenDepth > 0) parenDepth -= 1;
    else if (ch === ':' && bracketDepth === 0 && parenDepth === 0) {
      lastColon = i;
    }
  }

  let base = lastColon >= 0 ? token.slice(lastColon + 1) : token;
  if (base.startsWith('!')) base = base.slice(1);
  if (base.endsWith('!')) base = base.slice(0, -1);
  if (base.startsWith('-')) base = base.slice(1);
  return base;
};

const hasAnyPrefix = (value: string, prefixes: readonly string[]): boolean => {
  for (const prefix of prefixes) {
    if (value.startsWith(prefix)) {
      return true;
    }
  }
  return false;
};

const isArbitraryLengthText = (suffix: string): boolean => {
  if (!suffix.startsWith('[') || !suffix.endsWith(']')) {
    return false;
  }
  const inner = suffix.slice(1, -1);
  return (
    inner.startsWith('length:') ||
    /^-?\d+(?:\.\d+)?(?:px|rem|em|vw|vh|ch|ex|pt|pc|%)$/.test(inner) ||
    /^clamp\(/.test(inner)
  );
};

const classifyUtility = (rawToken: string): TokenCategory => {
  const base = extractBaseUtility(rawToken);
  if (!base) return 'other';

  if (LAYOUT_EXACT.has(base) || hasAnyPrefix(base, LAYOUT_PREFIXES)) {
    return 'layout';
  }
  if (hasAnyPrefix(base, SPACING_PREFIXES)) {
    return 'spacing';
  }
  if (hasAnyPrefix(base, SIZING_PREFIXES)) {
    return 'sizing';
  }
  if (TYPOGRAPHY_EXACT.has(base) || hasAnyPrefix(base, TYPOGRAPHY_PREFIXES)) {
    return 'typography';
  }

  if (base.startsWith('text-')) {
    const suffix = base.slice('text-'.length);
    const sizePart = suffix.split('/')[0] ?? suffix;
    if (
      TEXT_TYPOGRAPHY_SUFFIXES.has(sizePart) ||
      isArbitraryLengthText(sizePart)
    ) {
      return 'typography';
    }
    return 'colors';
  }

  if (base.startsWith('decoration-')) {
    const suffix = base.slice('decoration-'.length);
    return DECORATION_TYPOGRAPHY_SUFFIXES.has(suffix) ? 'typography' : 'colors';
  }

  if (base.startsWith('bg-')) {
    const suffix = base.slice('bg-'.length);
    if (BG_NON_COLOR_SUFFIXES.has(suffix)) {
      return 'effects';
    }
    return 'colors';
  }

  if (base.startsWith('border-')) {
    const suffix = base.slice('border-'.length);
    if (
      BORDER_EFFECT_SUFFIXES.has(suffix) ||
      suffix.startsWith('spacing-') ||
      /^\[(?:\d+(?:\.\d+)?(?:px|rem|em)|length:)/.test(suffix)
    ) {
      return 'effects';
    }
    return 'colors';
  }

  if (base.startsWith('divide-')) {
    const suffix = base.slice('divide-'.length);
    if (
      suffix === 'x' ||
      suffix === 'y' ||
      suffix.startsWith('x-') ||
      suffix.startsWith('y-') ||
      suffix === 'solid' ||
      suffix === 'dashed' ||
      suffix === 'dotted' ||
      suffix === 'double' ||
      suffix === 'none'
    ) {
      return 'effects';
    }
    return 'colors';
  }

  if (base.startsWith('shadow-')) {
    const suffix = base.slice('shadow-'.length);
    if (
      SHADOW_EFFECT_SUFFIXES.has(suffix) ||
      (suffix.startsWith('[') && !suffix.startsWith('[#'))
    ) {
      return 'effects';
    }
    return 'colors';
  }

  if (base.startsWith('ring-')) {
    const suffix = base.slice('ring-'.length);
    if (RING_EFFECT_SUFFIXES.has(suffix)) {
      return 'effects';
    }
    return 'colors';
  }

  if (base.startsWith('outline-')) {
    const suffix = base.slice('outline-'.length);
    if (OUTLINE_EFFECT_SUFFIXES.has(suffix)) {
      return 'effects';
    }
    return 'colors';
  }

  if (hasAnyPrefix(base, COLOR_PREFIXES)) {
    return 'colors';
  }

  if (EFFECTS_EXACT.has(base) || hasAnyPrefix(base, EFFECTS_PREFIXES)) {
    return 'effects';
  }

  return 'other';
};

/**
 * Splits a Tailwind CSS class string into semantic token groups while
 * preserving original tokens (including responsive/state variants and
 * Tailwind 4 CSS variable syntax).
 */
export const parseTailwindClasses = (className: string): PirTailwindTokens => {
  const result: PirTailwindTokens = {
    layout: [],
    spacing: [],
    sizing: [],
    typography: [],
    colors: [],
    effects: [],
    other: [],
  };

  const trimmed = className.trim();
  if (!trimmed) {
    return result;
  }

  for (const token of trimmed.split(/\s+/)) {
    if (!token) continue;
    const category = classifyUtility(token);
    result[category].push(token);
  }

  return result;
};
