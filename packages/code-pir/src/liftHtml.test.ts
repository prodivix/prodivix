import { describe, expect, it } from 'vitest';
import { liftCodeToPir } from './lift.js';
import type { PirElementNode } from './types.js';

const STANDALONE_HTML = `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <link rel="stylesheet" href="styles.css">
    <title>Acme Studio</title>
    <style>
      body { font-family: system-ui; }
    </style>
    <script>const x = 1 < 2;</script>
  </head>
  <body class="bg-white text-slate-900">
    <!-- Top banner -->
    <header class="flex items-center justify-between px-8 py-4">
      <a href="/" class="font-bold text-lg">Acme</a>
      <nav>
        <a href="#">Dead Link</a>
      </nav>
    </header>
    <main class="max-w-4xl mx-auto p-8">
      <h1 class="text-4xl font-bold">Welcome to Acme</h1>
      <img src="/hero.png" alt="Product dashboard preview" class="rounded-xl w-full">
      <hr>
      <p style="color: #334155; font-size: 16px;">Simple &amp; fast tooling.</p>
      <form>
        <input type="email" name="email" placeholder="Email" required>
        <br>
        <button type="submit" onclick="event.preventDefault(); console.log('noop');" class="bg-blue-600 text-white px-5 py-2 rounded-lg">
          Join Waitlist
        </button>
        <button type="button" onclick="openModal()" disabled>
          Info
        </button>
      </form>
    </main>
    <script>
      function openModal() { if (a < b) console.log('open'); }
    </script>
  </body>
</html>
`;

describe('liftCodeToPir (HTML)', () => {
  it('auto-detects HTML, skips head/scripts/comments, handles void tags, and lifts accurate SourceSpans', () => {
    const doc = liftCodeToPir(STANDALONE_HTML);

    expect(doc.framework).toBe('html');
    expect(doc.sourcePath).toBe('index.html');
    expect(doc.rootIds).toHaveLength(1);
    expect(doc.warnings).toEqual([]);

    const body = doc.nodes[doc.rootIds[0]!] as PirElementNode;
    expect(body.kind).toBe('element');
    expect(body.tag).toBe('body');
    expect(body.role).toBe('page');
    expect(body.className).toBe('bg-white text-slate-900');

    const elements = Object.values(doc.nodes) as PirElementNode[];
    const tags = elements.map((el) => el.tag);
    expect(tags).not.toContain('head');
    expect(tags).not.toContain('meta');
    expect(tags).not.toContain('link');
    expect(tags).not.toContain('style');
    expect(tags).not.toContain('script');
    expect(tags).toEqual(
      expect.arrayContaining([
        'body',
        'header',
        'nav',
        'main',
        'h1',
        'img',
        'hr',
        'p',
        'form',
        'input',
        'br',
        'button',
      ])
    );

    const h1 = elements.find((el) => el.tag === 'h1')!;
    expect(h1.role).toBe('heading');
    expect(h1.text).toBe('Welcome to Acme');
    expect(STANDALONE_HTML.slice(h1.textSpan!.start, h1.textSpan!.end)).toBe(
      'Welcome to Acme'
    );
    expect(STANDALONE_HTML.slice(h1.span.start, h1.span.end)).toBe(
      '<h1 class="text-4xl font-bold">Welcome to Acme</h1>'
    );

    const img = elements.find((el) => el.tag === 'img')!;
    expect(img.role).toBe('media');
    expect(img.accessibleName).toBe('Product dashboard preview');
    expect(img.children).toEqual([]);

    const paragraph = elements.find((el) => el.tag === 'p')!;
    expect(paragraph.text).toBe('Simple & fast tooling.');
    expect(paragraph.style).toEqual({
      color: '#334155',
      'font-size': '16px',
    });

    const input = elements.find((el) => el.tag === 'input')!;
    expect(input.role).toBe('input');
    expect(input.props.required).toBe(true);
    expect(input.props.type).toBe('email');

    const buttons = elements.filter((el) => el.tag === 'button');
    expect(buttons).toHaveLength(2);
    expect(buttons[0]!.role).toBe('cta');
    expect(buttons[0]!.events[0]?.name).toBe('onclick');
    expect(buttons[0]!.events[0]?.isSuspectedNoop).toBe(true);
    expect(buttons[1]!.props.disabled).toBe(true);
    expect(buttons[1]!.events[0]?.isSuspectedNoop).toBe(false);

    expect(doc.stats.suspectedNoopHandlerCount).toBe(1);
    expect(doc.stats.liftCoverageRatio).toBe(1);
  });

  it('tolerates malformed and unclosed HTML fragments without throwing', () => {
    const broken = `<div class="p-4"><h2>Hello</p><span>World</div>`;
    const doc = liftCodeToPir(broken, { framework: 'html' });

    expect(doc.rootIds).toHaveLength(1);
    expect(doc.warnings.length).toBeGreaterThan(0);
    const elements = Object.values(doc.nodes) as PirElementNode[];
    expect(elements.some((el) => el.tag === 'h2' && el.text === 'Hello')).toBe(
      true
    );
    expect(
      elements.some((el) => el.tag === 'span' && el.text === 'World')
    ).toBe(true);
  });
});
