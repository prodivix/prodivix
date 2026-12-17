import type { PirCodeIslandKind, PirSemanticRole } from './types.js';

export interface RoleInferenceInput {
  kind: 'element' | 'component' | 'code-island';
  tag?: string;
  componentName?: string;
  islandKind?: PirCodeIslandKind;
  className?: string;
  props?: Record<string, string | number | boolean>;
  text?: string;
  isRoot?: boolean;
  hasInteractiveHandler?: boolean;
}

const HEADING_TAGS = new Set(['h1', 'h2', 'h3', 'h4', 'h5', 'h6']);

const TEXT_TAGS = new Set([
  'p',
  'blockquote',
  'figcaption',
  'label',
  'small',
  'strong',
  'em',
  'code',
  'pre',
  'time',
  'cite',
  'mark',
  'abbr',
  'sub',
  'sup',
]);

const MEDIA_TAGS = new Set([
  'img',
  'svg',
  'video',
  'audio',
  'picture',
  'canvas',
  'iframe',
  'figure',
]);

const LIST_TAGS = new Set(['ul', 'ol', 'dl', 'menu']);

const INPUT_TAGS = new Set(['input', 'textarea', 'select']);

const CTA_TEXT_PATTERN =
  /\b(get started|start|sign up|signup|try|buy|subscribe|book|join|launch|create|download|request|upgrade|order|continue|submit|free trial|schedule)\b/i;

const CTA_PRIMARY_BG_PATTERN =
  /(?:^|\s)(?:bg-(?:indigo|blue|violet|purple|emerald|teal|sky|cyan|rose|pink|orange|amber|red|green|black|primary|accent|brand|gradient-|linear-|slate-900|zinc-900|neutral-900|gray-900|stone-900)|btn-primary|cta)\b/i;

const BUTTON_LIKE_LINK_PATTERN =
  /(?:^|\s)(?:px-[3-9]|px-1[0-2]|py-[2-4]|rounded-(?:md|lg|xl|full)|btn\b)/i;

const CARD_STYLE_ROUNDED = /(?:^|\s)rounded-(?:lg|xl|2xl|3xl)\b/;
const CARD_STYLE_SURFACE =
  /(?:^|\s)(?:border\b|shadow(?:-(?:sm|md|lg|xl|2xl))?\b|ring-1\b)/;
const CARD_STYLE_PADDING = /(?:^|\s)(?:p-[4-9]|p-1[0-2]|px-[4-9]|py-[4-9])\b/;

const BADGE_CLASS_HINT = /(?:^|\s)(?:badge|pill|chip|tag)\b/i;
const BADGE_PILL_STYLE = /(?:^|\s)rounded-full\b/;
const BADGE_SMALL_TEXT =
  /(?:^|\s)(?:text-xs|text-\[10px\]|text-\[11px\]|text-\[0\.7\d*rem\])\b/;
const BADGE_COMPACT_PADDING =
  /(?:^|\s)(?:px-(?:1\.5|2|2\.5|3)|py-(?:0\.5|1))\b/;

const PAGE_CLASS_HINT =
  /(?:^|\s)(?:min-h-screen|h-screen|min-h-dvh|min-h-\[100(?:vh|dvh)\]|page-root|app-shell)\b/i;

const DIALOG_CLASS_HINT = /(?:^|\s)(?:modal|dialog|drawer)\b/i;

const isLikelyCtaButton = (
  className: string,
  text: string,
  props?: Record<string, string | number | boolean>
): boolean => {
  if (props?.type === 'submit') {
    return true;
  }
  if (CTA_PRIMARY_BG_PATTERN.test(className)) {
    return true;
  }
  if (text.length > 0 && text.length <= 40 && CTA_TEXT_PATTERN.test(text)) {
    return true;
  }
  return false;
};

const isLikelyCtaLink = (className: string, text: string): boolean => {
  if (
    CTA_PRIMARY_BG_PATTERN.test(className) &&
    BUTTON_LIKE_LINK_PATTERN.test(className)
  ) {
    return true;
  }
  if (
    /\bcta\b/i.test(className) ||
    (BUTTON_LIKE_LINK_PATTERN.test(className) &&
      CTA_PRIMARY_BG_PATTERN.test(className) &&
      CTA_TEXT_PATTERN.test(text))
  ) {
    return true;
  }
  return false;
};

const isLikelyBadge = (className: string, text: string): boolean => {
  if (BADGE_CLASS_HINT.test(className)) {
    return true;
  }
  const hasCompactText = text.length > 0 && text.length <= 40;
  if (
    hasCompactText &&
    BADGE_PILL_STYLE.test(className) &&
    (BADGE_SMALL_TEXT.test(className) || BADGE_COMPACT_PADDING.test(className))
  ) {
    return true;
  }
  return false;
};

const isLikelyCard = (className: string): boolean => {
  if (/(?:^|\s)card\b/i.test(className)) {
    return true;
  }
  return (
    CARD_STYLE_ROUNDED.test(className) &&
    CARD_STYLE_SURFACE.test(className) &&
    CARD_STYLE_PADDING.test(className)
  );
};

const inferFromAriaRole = (
  ariaRole: string,
  className: string,
  text: string,
  props?: Record<string, string | number | boolean>
): PirSemanticRole | null => {
  switch (ariaRole.trim().toLowerCase()) {
    case 'banner':
      return 'header';
    case 'navigation':
      return 'nav';
    case 'main':
      return 'main';
    case 'contentinfo':
      return 'footer';
    case 'complementary':
      return 'aside';
    case 'dialog':
    case 'alertdialog':
      return 'dialog';
    case 'button':
      return isLikelyCtaButton(className, text, props) ? 'cta' : 'button';
    case 'link':
      return isLikelyCtaLink(className, text) ? 'cta' : 'link';
    case 'form':
    case 'search':
      return 'form';
    case 'textbox':
    case 'searchbox':
    case 'combobox':
    case 'listbox':
    case 'checkbox':
    case 'radio':
    case 'switch':
    case 'slider':
    case 'spinbutton':
      return 'input';
    case 'heading':
      return 'heading';
    case 'list':
    case 'menu':
    case 'menubar':
    case 'tablist':
      return 'list';
    case 'img':
    case 'figure':
      return 'media';
    case 'region':
    case 'article':
      return 'section';
    case 'status':
      return isLikelyBadge(className, text) ? 'badge' : 'generic';
    default:
      return null;
  }
};

const inferComponentRole = (
  componentName: string,
  className: string,
  props: Record<string, string | number | boolean> | undefined,
  isRoot: boolean
): PirSemanticRole => {
  const leafName = componentName.includes('.')
    ? (componentName.split('.').pop() ?? componentName)
    : componentName;
  const lower = leafName.toLowerCase();

  if (
    lower.includes('dialog') ||
    lower.includes('modal') ||
    lower.includes('drawer') ||
    lower.includes('sheet')
  ) {
    return 'dialog';
  }
  if (
    lower.includes('header') ||
    lower.includes('navbar') ||
    lower.includes('topbar') ||
    lower.includes('appbar')
  ) {
    return 'header';
  }
  if (lower.includes('nav')) {
    return 'nav';
  }
  if (lower.includes('footer')) {
    return 'footer';
  }
  if (lower.includes('sidebar') || lower.includes('aside')) {
    return 'aside';
  }
  if (lower === 'main' || lower.endsWith('main')) {
    return 'main';
  }
  if (lower.includes('cta') || lower.includes('calltoaction')) {
    return 'cta';
  }
  if (lower.includes('button') || lower.endsWith('btn')) {
    const variant =
      typeof props?.variant === 'string' ? props.variant.toLowerCase() : '';
    if (variant === 'primary' || CTA_PRIMARY_BG_PATTERN.test(className)) {
      return 'cta';
    }
    return 'button';
  }
  if (lower.includes('link')) {
    return 'link';
  }
  if (lower.includes('form')) {
    return 'form';
  }
  if (
    lower.includes('input') ||
    lower.includes('textfield') ||
    lower.includes('select') ||
    lower.includes('textarea') ||
    lower.includes('checkbox') ||
    lower.includes('switch') ||
    lower.includes('searchbar')
  ) {
    return 'input';
  }
  if (
    lower.includes('badge') ||
    lower.includes('pill') ||
    lower.includes('chip') ||
    lower.includes('tag')
  ) {
    return 'badge';
  }
  if (lower.includes('card')) {
    return 'card';
  }
  if (
    lower.includes('section') ||
    lower.includes('hero') ||
    lower.includes('pricing') ||
    lower.includes('testimonial') ||
    lower.includes('features') ||
    lower.includes('faq') ||
    lower.includes('banner')
  ) {
    return 'section';
  }
  if (lower.includes('heading') || lower === 'title') {
    return 'heading';
  }
  if (
    lower.includes('text') ||
    lower.includes('paragraph') ||
    lower.includes('typography')
  ) {
    return 'text';
  }
  if (
    lower.includes('icon') ||
    lower.includes('image') ||
    lower.includes('img') ||
    lower.includes('avatar') ||
    lower.includes('logo') ||
    lower.includes('video') ||
    lower.includes('illustration') ||
    (props !== undefined &&
      (typeof props.strokeWidth === 'number' ||
        (typeof props.size === 'number' && props.size <= 48)))
  ) {
    return 'media';
  }
  if (lower.includes('list') || lower.includes('grid')) {
    return 'list';
  }
  if (
    isRoot &&
    (lower.includes('page') || lower.includes('layout') || lower === 'app')
  ) {
    return 'page';
  }

  return 'generic';
};

/**
 * Infers a deterministic semantic role for a lifted PIR node from its tag or
 * component name, ARIA attributes, Tailwind/CSS styling cues, and text.
 */
export const inferSemanticRole = (
  input: RoleInferenceInput
): PirSemanticRole => {
  if (input.kind === 'code-island') {
    return input.islandKind === 'list' ? 'list' : 'generic';
  }

  const className = input.className ?? '';
  const text = input.text ?? '';
  const ariaRole =
    typeof input.props?.role === 'string' ? input.props.role : undefined;

  if (ariaRole) {
    const mapped = inferFromAriaRole(ariaRole, className, text, input.props);
    if (mapped) {
      return mapped;
    }
  }

  if (input.kind === 'component') {
    return inferComponentRole(
      input.componentName ?? '',
      className,
      input.props,
      Boolean(input.isRoot)
    );
  }

  const tag = (input.tag ?? '').toLowerCase();

  if (tag === 'html' || tag === 'body') return 'page';
  if (tag === 'header') return 'header';
  if (tag === 'nav') return 'nav';
  if (tag === 'main') return 'main';
  if (tag === 'footer') return 'footer';
  if (tag === 'aside') return 'aside';
  if (tag === 'dialog') return 'dialog';
  if (tag === 'form') return 'form';
  if (HEADING_TAGS.has(tag)) return 'heading';
  if (MEDIA_TAGS.has(tag)) return 'media';
  if (LIST_TAGS.has(tag)) return 'list';

  if (tag === 'button') {
    return isLikelyCtaButton(className, text, input.props) ? 'cta' : 'button';
  }
  if (tag === 'a') {
    return isLikelyCtaLink(className, text) ? 'cta' : 'link';
  }
  if (INPUT_TAGS.has(tag)) {
    if (
      tag === 'input' &&
      (input.props?.type === 'submit' || input.props?.type === 'button')
    ) {
      return input.props.type === 'submit' ? 'cta' : 'button';
    }
    return 'input';
  }
  if (tag === 'summary') {
    return 'button';
  }
  if (tag === 'section') {
    return 'section';
  }
  if (tag === 'article') {
    return isLikelyCard(className) ? 'card' : 'section';
  }
  if (TEXT_TAGS.has(tag)) {
    return 'text';
  }
  if (tag === 'span') {
    if (isLikelyBadge(className, text)) {
      return 'badge';
    }
    if (text.length > 0) {
      return 'text';
    }
    return 'generic';
  }
  if (tag === 'div') {
    if (input.isRoot && PAGE_CLASS_HINT.test(className)) {
      return 'page';
    }
    if (DIALOG_CLASS_HINT.test(className)) {
      return 'dialog';
    }
    if (isLikelyCard(className)) {
      return 'card';
    }
    if (isLikelyBadge(className, text)) {
      return 'badge';
    }
    if (input.hasInteractiveHandler) {
      return 'button';
    }
    return 'generic';
  }
  if (tag === 'li') {
    return isLikelyCard(className) ? 'card' : 'generic';
  }

  return 'generic';
};
