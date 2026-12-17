import { describe, expect, it } from 'vitest';
import { createMockLlmClient } from './client.js';
import { LlmClientError } from './types.js';
import type {
  EvalIssueForRepair,
  LlmCompleteRequest,
  WebsiteFile,
} from './types.js';
import {
  editWebsite,
  generateWebsite,
  refineWebsiteFromEval,
} from './websiteAgent.js';

describe('Code-first Website Agent', () => {
  it('generates a React TSX website with a lean, unconstrained prompt', async () => {
    let capturedRequest: LlmCompleteRequest | undefined;
    const client = createMockLlmClient((request) => {
      capturedRequest = request;
      return JSON.stringify({
        entryFile: './src/App.tsx',
        summary: 'Built a focused Pomodoro timer app with working controls.',
        files: [
          {
            path: './src/App.tsx',
            content:
              'export default function App() { return <main><h1>Pomodoro</h1></main>; }',
          },
        ],
      });
    });

    const result = await generateWebsite(client, {
      prompt: 'Build a minimal Pomodoro timer with start, pause, and reset.',
      format: 'react-tsx',
      stylePreference: 'Monochrome Swiss grid',
    });

    expect(result.entryFile).toBe('src/App.tsx');
    expect(result.summary).toBe(
      'Built a focused Pomodoro timer app with working controls.'
    );
    expect(result.files).toEqual([
      {
        path: 'src/App.tsx',
        content:
          'export default function App() { return <main><h1>Pomodoro</h1></main>; }',
      },
    ]);
    expect(result.usage.totalTokens).toBeGreaterThan(0);

    expect(capturedRequest?.jsonMode).toBe(true);
    const systemText = String(capturedRequest?.messages[0]?.content ?? '');
    const userText = String(capturedRequest?.messages[1]?.content ?? '');
    expect(systemText).toContain('RESPONSE SCHEMA');
    expect(systemText).toContain('React TSX + Tailwind');
    expect(systemText).not.toContain('Local-First');
    expect(systemText).not.toContain('Zero Backend');
    expect(systemText).not.toContain('Trusted by');
    expect(systemText).not.toContain('Lorem ipsum');
    expect(userText).toContain('Monochrome Swiss grid');
  });

  it('generates standalone HTML websites when format is html', async () => {
    const client = createMockLlmClient(() =>
      JSON.stringify({
        summary: 'Built standalone HTML pricing calculator.',
        files: [
          {
            path: 'index.html',
            content:
              '<!doctype html><html lang="en"><body><h1>Calc</h1></body></html>',
          },
        ],
      })
    );

    const result = await generateWebsite(client, {
      prompt: 'Build a single-page pricing calculator.',
      format: 'html',
    });

    expect(result.entryFile).toBe('index.html');
    expect(result.files).toHaveLength(1);
  });

  it('edits an existing website with lean Edit Locality guidance and optional PIR outline', async () => {
    let capturedRequest: LlmCompleteRequest | undefined;
    const initialFiles: WebsiteFile[] = [
      {
        path: 'src/App.tsx',
        content:
          'export default function App() { return <main><h1>Title</h1><button type="button">Start</button></main>; }',
      },
    ];

    const client = createMockLlmClient((request) => {
      capturedRequest = request;
      return JSON.stringify({
        entryFile: 'src/App.tsx',
        summary: 'Changed button label to Begin Session.',
        files: [
          {
            path: 'src/App.tsx',
            content:
              'export default function App() { return <main><h1>Title</h1><button type="button">Begin Session</button></main>; }',
          },
        ],
      });
    });

    const result = await editWebsite(client, {
      originalPrompt: 'Minimal timer page',
      editPrompt:
        'Rename the Start button to Begin Session without moving anything.',
      files: initialFiles,
      pirOutline:
        '[n1] <main> [L1-L1]\n  [n2] <h1> "Title"\n  [n3] <button> "Start"',
    });

    expect(result.files[0]?.content).toContain('Begin Session');
    const systemText = String(capturedRequest?.messages[0]?.content ?? '');
    const userText = String(capturedRequest?.messages[1]?.content ?? '');
    expect(systemText).toContain('EDIT LOCALITY');
    expect(systemText).not.toContain('Local-First');
    expect(systemText).not.toContain('Zero Backend');
    expect(systemText).not.toContain('testimonials');
    expect(userText).toContain('SEMANTIC PIR OUTLINE');
    expect(userText).toContain('[n3] <button> "Start"');
  });

  it('refines website from prioritized evaluation issues and short-circuits when issues are empty', async () => {
    const existingFiles: WebsiteFile[] = [
      {
        path: 'src/App.tsx',
        content:
          'export default function App() { return <main><a href="#">Fake</a></main>; }',
      },
    ];

    let called = false;
    const idleClient = createMockLlmClient(() => {
      called = true;
      return '{}';
    });

    const noopResult = await refineWebsiteFromEval(idleClient, {
      originalPrompt: 'Simple note pad',
      files: existingFiles,
      issues: [],
    });
    expect(called).toBe(false);
    expect(noopResult.usage.totalTokens).toBe(0);
    expect(noopResult.files).toEqual(existingFiles);
    expect(noopResult.files[0]).not.toBe(existingFiles[0]);

    let capturedUserPrompt = '';
    const repairClient = createMockLlmClient((request) => {
      capturedUserPrompt = String(request.messages[1]?.content ?? '');
      return JSON.stringify({
        entryFile: 'src/App.tsx',
        summary: 'Removed fake link and increased contrast.',
        files: [
          {
            path: 'src/App.tsx',
            content:
              'export default function App() { return <main className="text-neutral-900"><h1>Notes</h1></main>; }',
          },
        ],
      });
    });

    const issues: EvalIssueForRepair[] = [
      {
        category: 'wcag',
        severity: 'minor',
        summary: 'Low border contrast on secondary divider',
      },
      {
        category: 'bloat',
        severity: 'critical',
        summary: 'Unrequested fake testimonial strip with dead href="#" link',
        selector: 'main > a',
        pirNodeId: 'pir-node-7',
        sourceHint: 'src/App.tsx:1',
        suggestedAction: 'Remove the unrequested dead link.',
      },
    ];

    const repaired = await refineWebsiteFromEval(repairClient, {
      originalPrompt: 'Simple note pad',
      files: existingFiles,
      issues,
      pirOutline: '[pir-node-7] <a> href="#" [L1-L1]',
    });

    expect(repaired.files[0]?.content).not.toContain('href="#"');
    expect(repaired.summary).toBe('Removed fake link and increased contrast.');

    const criticalPos = capturedUserPrompt.indexOf('[CRITICAL][bloat]');
    const minorPos = capturedUserPrompt.indexOf('[MINOR][wcag]');
    expect(criticalPos).toBeGreaterThan(-1);
    expect(minorPos).toBeGreaterThan(criticalPos);
    expect(capturedUserPrompt).toContain('PIR Node: pir-node-7');
    expect(capturedUserPrompt).toContain('Selector: main > a');
  });

  it('repairs post-hoc meta-copy findings (prompt-leakage and tautological subtitles) surgically', async () => {
    const bloatedCopyFiles: WebsiteFile[] = [
      {
        path: 'src/App.tsx',
        content: [
          'export default function App() {',
          '  return (',
          '    <main>',
          '      <p className="eyebrow">LOCAL-FIRST · ZERO BACKEND · WCAG AA COMPLIANT</p>',
          '      <h1>Tasks</h1>',
          '      <p>View, filter, and organize your tasks below.</p>',
          '      <button type="button">Add Task</button>',
          '    </main>',
          '  );',
          '}',
        ].join('\n'),
      },
    ];

    let capturedSystemPrompt = '';
    let capturedUserPrompt = '';
    const client = createMockLlmClient((request) => {
      capturedSystemPrompt = String(request.messages[0]?.content ?? '');
      capturedUserPrompt = String(request.messages[1]?.content ?? '');
      return JSON.stringify({
        entryFile: 'src/App.tsx',
        summary:
          'Removed leaked architecture eyebrow and redundant subtitle under Tasks.',
        files: [
          {
            path: 'src/App.tsx',
            content:
              'export default function App() { return <main><h1>Tasks</h1><button type="button">Add Task</button></main>; }',
          },
        ],
      });
    });

    const issues: EvalIssueForRepair[] = [
      {
        category: 'bloat',
        severity: 'serious',
        summary:
          'meta-copy (prompt-leakage): Eyebrow pill leaks prompt constraints ("LOCAL-FIRST · ZERO BACKEND · WCAG AA COMPLIANT")',
        selector: 'main > p.eyebrow',
        pirNodeId: 'pir-eyebrow-1',
        sourceHint: 'src/App.tsx:4',
        suggestedAction:
          'Delete the leaked architecture eyebrow pill without shifting the heading.',
      },
      {
        category: 'bloat',
        severity: 'moderate',
        summary:
          'meta-copy (tautological-subtitle): Subtitle restates heading ("View, filter, and organize your tasks below.")',
        selector: 'main > p:nth-of-type(2)',
        pirNodeId: 'pir-subtitle-2',
        sourceHint: 'src/App.tsx:6',
        suggestedAction: 'Remove the redundant explanatory subtitle.',
      },
    ];

    const repaired = await refineWebsiteFromEval(client, {
      originalPrompt: 'Build a clean task list app.',
      files: bloatedCopyFiles,
      issues,
      pirOutline:
        '[pir-eyebrow-1] <p> "LOCAL-FIRST..." [L4-L4]\n[pir-subtitle-2] <p> "View, filter..." [L6-L6]',
    });

    expect(capturedSystemPrompt).toContain('meta-copy');
    expect(capturedSystemPrompt).toContain('prompt-leakage');
    expect(capturedSystemPrompt).toContain('tautological-subtitle');
    expect(capturedUserPrompt).toContain('PIR Node: pir-eyebrow-1');
    expect(capturedUserPrompt).toContain('PIR Node: pir-subtitle-2');
    expect(repaired.files[0]?.content).not.toContain('LOCAL-FIRST');
    expect(repaired.files[0]?.content).not.toContain(
      'organize your tasks below'
    );
  });

  it('rejects path traversal and malformed payloads from the model', async () => {
    const maliciousClient = createMockLlmClient(() =>
      JSON.stringify({
        entryFile: '../escape.tsx',
        summary: 'Bad path',
        files: [{ path: '../escape.tsx', content: 'bad' }],
      })
    );

    await expect(
      generateWebsite(maliciousClient, { prompt: 'Valid prompt' })
    ).rejects.toMatchObject({ code: 'JSON_VALIDATION_ERROR' });

    const okClient = createMockLlmClient(() => '{}');
    await expect(
      generateWebsite(okClient, { prompt: '   ' })
    ).rejects.toBeInstanceOf(LlmClientError);
  });
});
