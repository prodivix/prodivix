import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { hydratePirWithDom } from './hydrate.js';
import { instrumentSourceWithPirIds } from './instrument.js';
import { liftCodeToPir } from './lift.js';
import { applyPirPatchesToSource, applyPirPatchToSource } from './patch.js';
import { serializePirForLlm } from './serialize.js';
import type {
  DomElementSnapshot,
  PirCodeIslandNode,
  PirElementNode,
} from './types.js';

const assertValidTsxSyntax = (code: string): void => {
  const result = ts.transpileModule(code, {
    reportDiagnostics: true,
    compilerOptions: {
      jsx: ts.JsxEmit.Preserve,
      target: ts.ScriptTarget.ESNext,
      module: ts.ModuleKind.ESNext,
    },
  });
  const syntaxErrors = (result.diagnostics ?? []).filter(
    (diag) => diag.category === ts.DiagnosticCategory.Error
  );
  expect(syntaxErrors).toEqual([]);
};

const SAMPLE_TSX = `import React, { useState } from 'react';
import { Logo } from './Logo';

// Preserve this file header comment
export default function App() {
  const [count, setCount] = useState(0);
  const showBanner = true;

  return (
    <div className="min-h-screen bg-white">
      <header data-pir-id="existing_header" className="flex justify-between p-4">
        <Logo />
        <a href="#" className="text-sm text-slate-600">
          Docs
        </a>
      </header>
      <main className="max-w-4xl mx-auto p-8">
        <h1 className="text-4xl font-bold">
          Old Headline
        </h1>
        <button
          type="button"
          onClick={() => {
            if (count > 5) setCount(0);
            else setCount(count + 1);
          }}
          className="bg-blue-600 text-white px-4 py-2 rounded-lg"
        >
          Click Me
        </button>
        <button type="button" onClick={() => {}}>
          Dead Button
        </button>
        {showBanner && <aside className="p-3 bg-amber-100">Promo</aside>}
        <section className="mt-12 rounded-xl border p-6">
          <h2>Fake Testimonials</h2>
          <p>Trusted by 999,999 imaginary companies.</p>
        </section>
      </main>
    </div>
  );
}
`;

describe('instrumentSourceWithPirIds', () => {
  it('injects data-pir-id onto lifted HTML elements while skipping existing ids, components, and code-islands', () => {
    const doc = liftCodeToPir(SAMPLE_TSX, { sourcePath: 'App.tsx' });
    const instrumented = instrumentSourceWithPirIds(SAMPLE_TSX, doc);

    assertValidTsxSyntax(instrumented);

    // Existing data-pir-id is untouched (no duplicate attribute).
    expect(instrumented).toContain('<header data-pir-id="existing_header"');
    expect(instrumented.match(/data-pir-id="existing_header"/g)).toHaveLength(
      1
    );

    // React component <Logo /> is NOT instrumented.
    expect(instrumented).toContain('<Logo />');
    expect(instrumented).not.toMatch(/<Logo\s+data-pir-id=/);

    // Elements with `>` inside onClick arrow function are instrumented cleanly.
    const elements = Object.values(doc.nodes).filter(
      (n): n is PirElementNode => n.kind === 'element'
    );
    const h1 = elements.find((el) => el.tag === 'h1')!;
    const clickBtn = elements.find((el) => el.text === 'Click Me')!;
    expect(instrumented).toContain(`<h1 data-pir-id="${h1.id}"`);
    expect(instrumented).toContain(`<button data-pir-id="${clickBtn.id}"`);
  });

  it('instruments standalone HTML documents without breaking void tags or head', () => {
    const html = `<!doctype html><html><head><title>T</title></head><body><main><img src="/a.png"/><p>Hi</p></main></body></html>`;
    const doc = liftCodeToPir(html, { sourcePath: 'index.html' });
    const instrumented = instrumentSourceWithPirIds(html, doc);

    expect(instrumented).not.toContain('<head data-pir-id');
    expect(instrumented).toContain('<body data-pir-id="pir_1">');
    expect(instrumented).toMatch(
      /<img data-pir-id="pir_\d+" src="\/a\.png"\/>/
    );
    expect(instrumented).toMatch(/<p data-pir-id="pir_\d+">Hi<\/p>/);
  });
});

describe('hydratePirWithDom', () => {
  it('hydrates primarily by pirId and falls back to heuristic tag/text/class matching without mutating input', () => {
    const doc = liftCodeToPir(SAMPLE_TSX, { sourcePath: 'App.tsx' });
    const elements = Object.values(doc.nodes).filter(
      (n): n is PirElementNode => n.kind === 'element'
    );
    const h1 = elements.find((el) => el.tag === 'h1')!;
    const clickBtn = elements.find((el) => el.text === 'Click Me')!;
    const deadBtn = elements.find((el) => el.text === 'Dead Button')!;

    const domSnapshots: DomElementSnapshot[] = [
      {
        tag: 'h1',
        pirId: h1.id,
        text: 'Old Headline',
        accessibleName: 'Old Headline',
        bbox: { x: 120, y: 96, width: 640, height: 48 },
        visible: true,
      },
      // Heuristic match (no pirId): should match Click Me, NOT Dead Button.
      {
        tag: 'button',
        text: 'Click Me',
        className: 'bg-blue-600 text-white px-4 py-2 rounded-lg',
        accessibleName: 'Click Me CTA',
        bbox: { x: 120, y: 180, width: 140, height: 42 },
        visible: true,
      },
      {
        tag: 'button',
        text: 'Dead Button',
        accessibleName: 'Dead Button',
        bbox: { x: 280, y: 180, width: 120, height: 42 },
        visible: false,
      },
    ];

    const hydrated = hydratePirWithDom(doc, domSnapshots);

    // Original doc remains unmutated.
    expect(doc.nodes[h1.id]!.bbox).toBeUndefined();

    expect(hydrated.nodes[h1.id]!.bbox).toEqual({
      x: 120,
      y: 96,
      width: 640,
      height: 48,
    });
    expect(hydrated.nodes[h1.id]!.visible).toBe(true);
    expect(hydrated.nodes[clickBtn.id]!.accessibleName).toBe('Click Me CTA');
    expect(hydrated.nodes[clickBtn.id]!.bbox).toEqual({
      x: 120,
      y: 180,
      width: 140,
      height: 42,
    });
    expect(hydrated.nodes[deadBtn.id]!.visible).toBe(false);
    expect(hydrated.nodes[deadBtn.id]!.bbox?.x).toBe(280);
  });
});

describe('applyPirPatchToSource & applyPirPatchesToSource', () => {
  it('surgically updates text, className, and props in TSX while preserving surrounding code and valid syntax', () => {
    const doc = liftCodeToPir(SAMPLE_TSX, { sourcePath: 'App.tsx' });
    const elements = Object.values(doc.nodes).filter(
      (n): n is PirElementNode => n.kind === 'element'
    );
    const h1 = elements.find((el) => el.tag === 'h1')!;
    const docsLink = elements.find((el) => el.tag === 'a')!;

    const patched = applyPirPatchesToSource(SAMPLE_TSX, doc, [
      { kind: 'update-text', nodeId: h1.id, text: 'Clean Verified Headline' },
      {
        kind: 'update-className',
        nodeId: h1.id,
        className: 'text-5xl font-semibold tracking-tight',
      },
      {
        kind: 'update-prop',
        nodeId: docsLink.id,
        name: 'href',
        value: '/docs',
      },
      {
        kind: 'update-prop',
        nodeId: docsLink.id,
        name: 'aria-label',
        value: 'Read documentation',
      },
    ]);

    assertValidTsxSyntax(patched);
    expect(patched).toContain('// Preserve this file header comment');
    expect(patched).toContain("import { Logo } from './Logo';");
    expect(patched).toContain('const [count, setCount] = useState(0);');
    expect(patched).toContain('Clean Verified Headline');
    expect(patched).toContain(
      'className="text-5xl font-semibold tracking-tight"'
    );
    expect(patched).toContain('href="/docs"');
    expect(patched).toContain('aria-label="Read documentation"');
  });

  it('prunes unrequested sections and safely replaces conditional JSX branches with null', () => {
    const doc = liftCodeToPir(SAMPLE_TSX, { sourcePath: 'App.tsx' });
    const elements = Object.values(doc.nodes).filter(
      (n): n is PirElementNode => n.kind === 'element'
    );
    const fakeSection = elements.find((el) => el.tag === 'section')!;
    const fakeHeading = elements.find(
      (el) => el.tag === 'h2' && el.text === 'Fake Testimonials'
    )!;
    const asideInsideConditional = elements.find((el) => el.tag === 'aside')!;

    // Batch includes a descendant patch inside the deleted section — should be skipped cleanly.
    const patched = applyPirPatchesToSource(SAMPLE_TSX, doc, [
      { kind: 'delete-node', nodeId: fakeSection.id },
      {
        kind: 'update-text',
        nodeId: fakeHeading.id,
        text: 'Should be skipped',
      },
      { kind: 'delete-node', nodeId: asideInsideConditional.id },
    ]);

    assertValidTsxSyntax(patched);
    expect(patched).not.toContain('Fake Testimonials');
    expect(patched).not.toContain('imaginary companies');
    expect(patched).toContain('{showBanner && null}');
  });

  it('can delete an entire code-island cleanly in TSX', () => {
    const doc = liftCodeToPir(SAMPLE_TSX, { sourcePath: 'App.tsx' });
    const conditionalIsland = Object.values(doc.nodes).find(
      (n): n is PirCodeIslandNode =>
        n.kind === 'code-island' && n.islandKind === 'conditional'
    )!;

    const patched = applyPirPatchToSource(SAMPLE_TSX, doc, {
      kind: 'delete-node',
      nodeId: conditionalIsland.id,
    });

    assertValidTsxSyntax(patched);
    expect(patched).not.toContain('showBanner &&');
    expect(patched).toContain('Fake Testimonials');
  });

  it('normalizes class/className per framework and edits HTML cleanly', () => {
    const html = `<!DOCTYPE html>
<html>
  <head><title>Demo</title></head>
  <body>
    <main>
      <a href="#" class="old-link">Click</a>
      <button disabled>Submit</button>
      <section class="bloat"><p>Unrequested</p></section>
    </main>
  </body>
</html>`;

    const doc = liftCodeToPir(html, { sourcePath: 'index.html' });
    const elements = Object.values(doc.nodes) as PirElementNode[];
    const link = elements.find((el) => el.tag === 'a')!;
    const button = elements.find((el) => el.tag === 'button')!;
    const bloatSection = elements.find((el) => el.tag === 'section')!;

    const patched = applyPirPatchesToSource(html, doc, [
      { kind: 'update-text', nodeId: link.id, text: 'Read Docs & Guides' },
      {
        kind: 'update-prop',
        nodeId: link.id,
        name: 'className',
        value: 'text-blue-600 underline',
      },
      { kind: 'update-prop', nodeId: link.id, name: 'href', value: '/guides' },
      { kind: 'update-prop', nodeId: button.id, name: 'disabled', value: null },
      { kind: 'delete-node', nodeId: bloatSection.id },
    ]);

    expect(patched).toContain(
      '<a href="/guides" class="text-blue-600 underline">Read Docs &amp; Guides</a>'
    );
    expect(patched).toContain('<button>Submit</button>');
    expect(patched).not.toContain('Unrequested');
  });

  it('rejects unsafe prototype-polluting prop names', () => {
    const doc = liftCodeToPir('<div className="a">Hi</div>');
    expect(() =>
      applyPirPatchToSource('<div className="a">Hi</div>', doc, {
        kind: 'update-prop',
        nodeId: doc.rootIds[0]!,
        name: '__proto__',
        value: 'bad',
      })
    ).toThrow(/Invalid attribute\/prop name/);
  });
});

describe('serializePirForLlm', () => {
  it('renders compact indented outline with node ids, roles, geometry, line spans, NOOP markers, and maxNodes truncation', () => {
    const doc = liftCodeToPir(SAMPLE_TSX, { sourcePath: 'App.tsx' });
    const elements = Object.values(doc.nodes).filter(
      (n): n is PirElementNode => n.kind === 'element'
    );
    const h1 = elements.find((el) => el.tag === 'h1')!;
    const deadBtn = elements.find((el) => el.text === 'Dead Button')!;

    const hydrated = hydratePirWithDom(doc, [
      {
        tag: 'h1',
        pirId: h1.id,
        bbox: { x: 100.4, y: 80.2, width: 500.6, height: 48.1 },
        visible: true,
      },
      {
        tag: 'button',
        pirId: deadBtn.id,
        bbox: { x: 220, y: 160, width: 110, height: 36 },
        visible: false,
      },
    ]);

    const fullOutline = serializePirForLlm(hydrated);
    expect(fullOutline).toContain('# PIR App.tsx (react-tsx, component=App');
    expect(fullOutline).toContain(`[${h1.id}] <h1 role=heading>`);
    expect(fullOutline).toContain('(100,80 501x48)');
    expect(fullOutline).toContain(`[L${h1.span.startLine}-${h1.span.endLine}]`);
    expect(fullOutline).toContain(
      `[${deadBtn.id}] <button> events=onClick [NOOP]`
    );
    expect(fullOutline).toContain('[hidden]');
    expect(fullOutline).toContain('href="#"');

    const capped = serializePirForLlm(hydrated, { maxNodes: 4 });
    expect(capped).toContain('... (truncated,');
  });
});
