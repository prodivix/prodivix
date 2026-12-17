import { liftTsxToPir, type TsxLiftResult } from './liftTsx.js';

const FRONTMATTER_PATTERN =
  /^(?:\uFEFF)?(?:[ \t]*\r?\n)*[ \t]*---[ \t]*\r?\n(?:[\s\S]*?\r?\n)?[ \t]*---[ \t]*(?=\r?\n|$)/;

const STYLE_BLOCK_PATTERN = /<style\b[^>]*>[\s\S]*?<\/style\s*>/gi;
const SCRIPT_BLOCK_PATTERN = /<script\b[^>]*>[\s\S]*?<\/script\s*>/gi;
const DOCTYPE_PATTERN = /<!doctype\b[^>]*>/gi;
const HTML_COMMENT_PATTERN = /<!--[\s\S]*?-->/g;

const maskNonNewlinesWithSpaces = (segment: string): string =>
  segment.replace(/[^\r\n]/g, ' ');

/**
 * Checks whether `source` begins with a complete Astro `--- ... ---`
 * frontmatter fence.
 */
export const hasAstroFrontmatter = (source: string): boolean =>
  FRONTMATTER_PATTERN.test(source);

/**
 * Masks Astro frontmatter (`--- ... ---`), `<style>...</style>`,
 * `<script>...</script>`, `<!doctype ...>`, and HTML comments with spaces
 * while preserving every `\r` and `\n`.
 *
 * Output length and UTF-16 code-unit offsets are strictly identical to
 * `source`, so downstream AST `SourceSpan`s and surgical `applyPirPatchToSource`
 * edits index the original `.astro` file directly without drift.
 */
export const maskAstroNonMarkup = (source: string): string =>
  source
    .replace(FRONTMATTER_PATTERN, maskNonNewlinesWithSpaces)
    .replace(STYLE_BLOCK_PATTERN, maskNonNewlinesWithSpaces)
    .replace(SCRIPT_BLOCK_PATTERN, maskNonNewlinesWithSpaces)
    .replace(DOCTYPE_PATTERN, maskNonNewlinesWithSpaces)
    .replace(HTML_COMMENT_PATTERN, maskNonNewlinesWithSpaces);

/**
 * Progressively lifts `.astro` components and pages into PIR by masking
 * non-markup blocks (frontmatter, `<style>`, `<script>`, comments, doctype)
 * with offset-preserving spaces and lifting the remaining template markup
 * through the JSX/TSX AST lifter.
 */
export const liftAstroToPir = (
  source: string,
  sourcePath: string
): TsxLiftResult => {
  const masked = maskAstroNonMarkup(source);
  const wrapped = `<>${masked}</>`;
  return liftTsxToPir(wrapped, sourcePath, {
    originalSource: source,
    offsetDelta: 2,
    unwrapRootFragment: true,
    astroMode: true,
  });
};
