import type {
  EditWebsiteOptions,
  EvalIssueForRepair,
  EvalIssueSeverity,
  GenerateWebsiteOptions,
  LlmMessage,
  RefineWebsiteFromEvalOptions,
  WebsiteFile,
  WebsiteFormat,
} from './types.js';

const SEVERITY_RANK: Readonly<Record<EvalIssueSeverity, number>> = {
  critical: 0,
  serious: 1,
  moderate: 2,
  minor: 3,
};

const formatFileListForPrompt = (files: readonly WebsiteFile[]): string =>
  files
    .map(
      (file) =>
        `=== FILE: ${file.path} ===\n${file.content}\n=== END FILE: ${file.path} ===`
    )
    .join('\n\n');

const formatEvalIssuesForPrompt = (
  issues: readonly EvalIssueForRepair[]
): string => {
  const ordered = [...issues].sort(
    (left, right) =>
      SEVERITY_RANK[left.severity] - SEVERITY_RANK[right.severity]
  );

  return ordered
    .map((issue, index) => {
      const lines: string[] = [
        `${index + 1}. [${issue.severity.toUpperCase()}][${issue.category}] ${issue.summary}`,
      ];
      if (issue.pirNodeId) {
        lines.push(`   - PIR Node: ${issue.pirNodeId}`);
      }
      if (issue.selector) {
        lines.push(`   - Selector: ${issue.selector}`);
      }
      if (issue.sourceHint) {
        lines.push(`   - Source Hint: ${issue.sourceHint}`);
      }
      if (issue.suggestedAction) {
        lines.push(`   - Suggested Action: ${issue.suggestedAction}`);
      }
      return lines.join('\n');
    })
    .join('\n');
};

const formatTargetGuidance = (format: WebsiteFormat): string => {
  if (format === 'html') {
    return [
      'OUTPUT FORMAT (Standalone HTML):',
      '- Produce runnable, self-contained HTML5 in `index.html` (with embedded `<style>` and `<script>` as needed).',
      '- Set `"entryFile": "index.html"`.',
    ].join('\n');
  }
  return [
    'OUTPUT FORMAT (React TSX + Tailwind):',
    '- Produce runnable React 19 + TypeScript TSX using Tailwind CSS utility classes.',
    '- Export the root page component as `export default function App()` in `src/App.tsx` (set `"entryFile": "src/App.tsx"`).',
    '- Use standard React APIs and inline SVG where needed so the file runs standalone without extra third-party packages.',
  ].join('\n');
};

const JSON_CONTRACT_INSTRUCTION = [
  'RESPONSE SCHEMA (STRICT JSON ONLY):',
  'Return a single valid JSON object with no surrounding prose or markdown fences:',
  '{',
  '  "entryFile": "src/App.tsx",',
  '  "summary": "Concise 1-2 sentence description of what was built or changed.",',
  '  "files": [',
  '    { "path": "src/App.tsx", "content": "..." }',
  '  ]',
  '}',
].join('\n');

/**
 * Builds lean, unconstrained system and user messages for code-first website generation.
 */
export const buildGenerateWebsiteMessages = (
  options: GenerateWebsiteOptions
): LlmMessage[] => {
  const format: WebsiteFormat = options.format ?? 'react-tsx';

  const systemPrompt = [
    'You are Prodivix Website Agent. Build runnable, well-crafted websites directly in code that fulfill the user request.',
    '',
    formatTargetGuidance(format),
    '',
    JSON_CONTRACT_INSTRUCTION,
  ].join('\n');

  const userLines: string[] = [
    `Build a website matching this user request:\n${options.prompt.trim()}`,
    `Target format: ${format}`,
  ];
  if (options.stylePreference && options.stylePreference.trim().length > 0) {
    userLines.push(`Style preference: ${options.stylePreference.trim()}`);
  }

  return [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: userLines.join('\n\n') },
  ];
};

/**
 * Builds lean system and user messages for localized website edits that touch
 * only the areas requested by the user.
 */
export const buildEditWebsiteMessages = (
  options: EditWebsiteOptions
): LlmMessage[] => {
  const systemPrompt = [
    'You are Prodivix Website Agent applying a targeted edit to an existing website.',
    '',
    'EDIT LOCALITY:',
    '- Modify only the files, regions, styles, and logic needed to fulfill the edit instruction.',
    '- Preserve untouched sections, layout geometry, and unchanged files verbatim.',
    '- Return the complete updated `files` array in the required JSON schema.',
    '',
    JSON_CONTRACT_INSTRUCTION,
  ].join('\n');

  const userSections: string[] = [
    `ORIGINAL USER PROMPT:\n${options.originalPrompt.trim()}`,
    `EDIT INSTRUCTION:\n${options.editPrompt.trim()}`,
  ];

  if (options.pirOutline && options.pirOutline.trim().length > 0) {
    userSections.push(
      `SEMANTIC PIR OUTLINE (node IDs and source line hints):\n${options.pirOutline.trim()}`
    );
  }

  userSections.push(
    `CURRENT PROJECT FILES:\n${formatFileListForPrompt(options.files)}`
  );

  return [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: userSections.join('\n\n') },
  ];
};

/**
 * Builds system and user messages for post-hoc, evidence-driven repair from
 * concrete `@prodivix/web-eval` findings (`wcag`, `bloat`/`meta-copy`, `layout`, `runtime`).
 */
export const buildRefineWebsiteFromEvalMessages = (
  options: RefineWebsiteFromEvalOptions
): LlmMessage[] => {
  const systemPrompt = [
    'You are Prodivix Website Agent applying post-hoc surgical repairs from automated evaluation findings.',
    '',
    'REPAIR RULES BY CATEGORY:',
    '- `bloat` (including `meta-copy`): Remove flagged unrequested sections, fake/dead widgets, or meta-copy (`prompt-leakage`, `tech-stack-leakage`, `tautological-subtitle`, `self-narration`) — delete or tighten flagged eyebrow pills, footer meta lines, and redundant subtitles without breaking surrounding layout. For dead controls, remove if unrequested or wire working behavior if required by the user prompt.',
    '- `wcag`: Fix reported color contrast, missing labels/accessible names/alt text, heading hierarchy skips, keyboard focus traps/rings, and undersized touch targets.',
    '- `layout`: Resolve reported unintended positional shifts, overlaps, clipping, horizontal overflow, or hierarchy regressions.',
    '- `runtime`: Fix reported console/page exceptions, broken handlers, or invalid markup.',
    '',
    'SURGICAL DISCIPLINE:',
    '- Address every reported issue using the provided PIR node IDs, CSS selectors, and source hints.',
    '- Preserve all working requested features and untouched layout geometry.',
    '- Return the complete updated `files` array in the required JSON schema.',
    '',
    JSON_CONTRACT_INSTRUCTION,
  ].join('\n');

  const userSections: string[] = [
    `ORIGINAL USER PROMPT:\n${options.originalPrompt.trim()}`,
  ];

  if (options.editPrompt && options.editPrompt.trim().length > 0) {
    userSections.push(`RECENT EDIT INSTRUCTION:\n${options.editPrompt.trim()}`);
  }

  userSections.push(
    `EVALUATION ISSUES TO REPAIR (${options.issues.length}):\n${formatEvalIssuesForPrompt(options.issues)}`
  );

  if (options.pirOutline && options.pirOutline.trim().length > 0) {
    userSections.push(
      `SEMANTIC PIR OUTLINE (node IDs and source line hints):\n${options.pirOutline.trim()}`
    );
  }

  userSections.push(
    `CURRENT PROJECT FILES:\n${formatFileListForPrompt(options.files)}`
  );

  return [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: userSections.join('\n\n') },
  ];
};
