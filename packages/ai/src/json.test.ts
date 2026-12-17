import { describe, expect, it } from 'vitest';
import { extractJsonFromText } from './json.js';

describe('extractJsonFromText', () => {
  it('parses raw JSON objects and arrays with whitespace and BOM', () => {
    expect(extractJsonFromText('\uFEFF  {"ok":true,"count":3}  ')).toEqual({
      ok: true,
      count: 3,
    });
    expect(extractJsonFromText('\n[1, "two", {"three": 3}]\n')).toEqual([
      1,
      'two',
      { three: 3 },
    ]);
  });

  it('extracts JSON from fenced json and unlabeled code blocks', () => {
    const fencedJson = [
      'Here is the structured response:',
      '```json',
      '{"entryFile":"src/App.tsx","files":[{"path":"src/App.tsx","content":"export default function App(){return <main />;}"}]}',
      '```',
    ].join('\n');

    expect(extractJsonFromText(fencedJson)).toEqual({
      entryFile: 'src/App.tsx',
      files: [
        {
          path: 'src/App.tsx',
          content: 'export default function App(){return <main />;}',
        },
      ],
    });

    const unlabeled = 'Result:\n```\n{"status":"pass","score":96}\n```';
    expect(extractJsonFromText(unlabeled)).toEqual({
      status: 'pass',
      score: 96,
    });
  });

  it('extracts balanced JSON when strings contain braces, brackets, and triple backticks', () => {
    const tsxSnippet =
      'export default function App() { const md = "```js\\nconst a = [1, 2];\\n```"; return <div>{md}</div>; }';
    const embedded = JSON.stringify({
      entryFile: 'src/App.tsx',
      summary: 'Built app',
      files: [{ path: 'src/App.tsx', content: tsxSnippet }],
    });
    const text = `Sure! Note {not-valid-json} first.\n\n\`\`\`json\n${embedded}\n\`\`\`\nDone.`;

    expect(extractJsonFromText(text)).toEqual({
      entryFile: 'src/App.tsx',
      summary: 'Built app',
      files: [{ path: 'src/App.tsx', content: tsxSnippet }],
    });
  });

  it('skips non-JSON curly braces in leading prose before a valid array or object', () => {
    const text =
      'Using template {hero} with layout [grid]: {"valid": true, "items": [1, 2]}';
    expect(extractJsonFromText(text)).toEqual({ valid: true, items: [1, 2] });
  });

  it('throws on empty or non-JSON text', () => {
    expect(() => extractJsonFromText('   ')).toThrow();
    expect(() => extractJsonFromText('No structured payload here.')).toThrow();
  });
});
