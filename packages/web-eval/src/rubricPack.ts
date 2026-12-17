import fs from 'node:fs/promises';
import path from 'node:path';
import { compareUnicodeCodePoints } from '@prodivix/shared/canonical';
import type { EvalRubricEntry, EvalRubricPack } from './types.js';

const MAX_BULLETS_PER_ENTRY = 6;
const MAX_BULLET_CHARS = 180;
const MAX_SUMMARY_CHARS = 280;
const MAX_ENTRIES_PER_GROUP = 40;

function stripMarkdownFormatting(text: string): string {
  return text
    .replace(/`([^`]+)`/gu, '$1')
    .replace(/\*\*([^*]+)\*\*/gu, '$1')
    .replace(/__([^_]+)__/gu, '$1')
    .replace(/\*([^*]+)\*/gu, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/gu, '$1')
    .replace(/\s+/gu, ' ')
    .trim();
}

function truncate(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  return `${text.slice(0, Math.max(1, maxChars - 3)).trimEnd()}...`;
}

function fallbackTitleFromId(id: string): string {
  return id
    .replace(/\.md$/iu, '')
    .replace(/[-_]+/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim();
}

function parseRubricMarkdown(
  content: string,
  meta: { id: string; kind: 'point' | 'example'; sourcePath: string }
): EvalRubricEntry {
  const lines = content.replace(/\r\n/gu, '\n').split('\n');
  let title = '';
  const bullets: string[] = [];
  const proseLines: string[] = [];
  let inFrontmatter = false;
  let inCodeFence = false;

  for (let i = 0; i < lines.length; i += 1) {
    const rawLine = lines[i] ?? '';
    const trimmed = rawLine.trim();

    if (i === 0 && trimmed === '---') {
      inFrontmatter = true;
      continue;
    }
    if (inFrontmatter) {
      if (trimmed === '---') {
        inFrontmatter = false;
      }
      continue;
    }

    if (trimmed.startsWith('```')) {
      inCodeFence = !inCodeFence;
      continue;
    }
    if (inCodeFence || trimmed.length === 0) continue;

    const headingMatch = /^#{1,3}\s+(.+)$/u.exec(trimmed);
    if (headingMatch?.[1]) {
      if (!title) {
        title = truncate(stripMarkdownFormatting(headingMatch[1]), 120);
      }
      continue;
    }

    const bulletMatch = /^(?:[-*+]|\d+[.)])\s+(.+)$/u.exec(trimmed);
    if (bulletMatch?.[1]) {
      if (bullets.length < MAX_BULLETS_PER_ENTRY) {
        const cleaned = stripMarkdownFormatting(bulletMatch[1]);
        if (cleaned) {
          bullets.push(truncate(cleaned, MAX_BULLET_CHARS));
        }
      }
      continue;
    }

    if (proseLines.length < 3 && !trimmed.startsWith('|')) {
      const cleaned = stripMarkdownFormatting(trimmed);
      if (cleaned) {
        proseLines.push(cleaned);
      }
    }
  }

  const finalTitle = title || fallbackTitleFromId(meta.id);
  const summarySource =
    proseLines.length > 0
      ? proseLines.join(' ')
      : bullets.slice(0, 2).join(' ');
  const summary = truncate(summarySource || finalTitle, MAX_SUMMARY_CHARS);

  return {
    id: meta.id,
    title: finalTitle,
    kind: meta.kind,
    sourcePath: meta.sourcePath,
    summary,
    bullets,
  };
}

async function listMarkdownFiles(dirPath: string): Promise<string[]> {
  try {
    const entries = await fs.readdir(dirPath, { withFileTypes: true });
    return entries
      .filter((entry) => entry.isFile() && /\.md$/iu.test(entry.name))
      .map((entry) => entry.name)
      .sort(compareUnicodeCodePoints);
  } catch {
    return [];
  }
}

async function readRubricGroup(
  dirPath: string,
  files: readonly string[],
  kind: 'point' | 'example',
  prefix: string
): Promise<EvalRubricEntry[]> {
  const results: EvalRubricEntry[] = [];
  for (const fileName of files.slice(0, MAX_ENTRIES_PER_GROUP)) {
    const fullPath = path.join(dirPath, fileName);
    const content = await fs.readFile(fullPath, 'utf8');
    const stem = fileName.replace(/\.md$/iu, '');
    const id = prefix ? `${prefix}/${stem}` : stem;
    results.push(
      parseRubricMarkdown(content, {
        id,
        kind,
        sourcePath: fullPath,
      })
    );
  }
  return results;
}

/**
 * Loads an optional external UX rubric pack from a directory containing
 * `points/*.md`, `examples/*.md`, and/or top-level `*.md` reference notes.
 * Output entries are deterministically sorted and bounded so prompts stay compact.
 */
export async function loadRubricPack(dirPath: string): Promise<EvalRubricPack> {
  const resolvedDir = path.resolve(dirPath);
  const stat = await fs.stat(resolvedDir);
  if (!stat.isDirectory()) {
    throw new Error(`Rubric pack path is not a directory: ${resolvedDir}`);
  }

  const pointsDir = path.join(resolvedDir, 'points');
  const examplesDir = path.join(resolvedDir, 'examples');

  const [pointFiles, exampleFiles, topLevelFiles] = await Promise.all([
    listMarkdownFiles(pointsDir),
    listMarkdownFiles(examplesDir),
    listMarkdownFiles(resolvedDir),
  ]);

  const hasSubdirs = pointFiles.length > 0 || exampleFiles.length > 0;
  const filteredTopLevel = hasSubdirs
    ? topLevelFiles.filter((name) => !/^readme\.md$/iu.test(name))
    : topLevelFiles;

  const [pointRules, topRules, examples] = await Promise.all([
    readRubricGroup(pointsDir, pointFiles, 'point', 'points'),
    readRubricGroup(resolvedDir, filteredTopLevel, 'point', ''),
    readRubricGroup(examplesDir, exampleFiles, 'example', 'examples'),
  ]);

  const rules = [...pointRules, ...topRules].slice(0, MAX_ENTRIES_PER_GROUP);

  return {
    name: path.basename(resolvedDir) || 'rubric-pack',
    dirPath: resolvedDir,
    rules,
    examples,
  };
}

/**
 * Formats an `EvalRubricPack` into a concise, character-bounded few-shot
 * reference block for VLM judges without overflowing prompt budgets.
 */
export function formatRubricPackForPrompt(
  pack: EvalRubricPack,
  maxChars = 2400
): string {
  const lines: string[] = [
    `External UX Rubric Reference ("${pack.name}") — optional few-shot guidance; cite ruleRef (e.g. "${pack.rules[0]?.id ?? 'points/rule'}") when applicable:`,
  ];

  const appendEntries = (
    heading: string,
    entries: readonly EvalRubricEntry[]
  ): void => {
    if (entries.length === 0) return;
    let headingAdded = false;
    for (const entry of entries) {
      const bulletPreview =
        entry.bullets.length > 0
          ? ` | ${entry.bullets.slice(0, 2).join('; ')}`
          : '';
      const line = `- [${entry.id}] ${entry.title}: ${entry.summary}${bulletPreview}`;
      const addition = headingAdded ? `\n${line}` : `\n${heading}\n${line}`;
      const candidate = `${lines.join('\n')}${addition}`;
      if (candidate.length > maxChars) {
        return;
      }
      if (!headingAdded) {
        lines.push(heading);
        headingAdded = true;
      }
      lines.push(line);
    }
  };

  appendEntries('Rubric Points:', pack.rules);
  appendEntries('Anti-Pattern Examples:', pack.examples);

  return lines.join('\n');
}
