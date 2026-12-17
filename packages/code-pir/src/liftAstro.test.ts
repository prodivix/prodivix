import { describe, expect, it } from 'vitest';
import { instrumentSourceWithPirIds } from './instrument.js';
import { liftCodeToPir } from './lift.js';
import { maskAstroNonMarkup } from './liftAstro.js';
import { applyPirPatchesToSource, applyPirPatchToSource } from './patch.js';
import type {
  PirCodeIslandNode,
  PirComponentNode,
  PirElementNode,
} from './types.js';

const ASTRO_POETRY_PAGE = `---
import SiteHeader from "../components/SiteHeader.astro";
import Layout from "../layouts/Layout.astro";
import { getPoemDisplayTitle, getPoemHref, loadPoems } from "../lib/poems";

const poems = await loadPoems();
---

<!-- Poetry archive landing page -->
<Layout title="DrifterPoetry">
  <main class="max-w-4xl mx-auto px-6 py-12">
    <SiteHeader current="home" />

    <section class="intro" aria-labelledby="site-title">
      <h1 id="site-title" class="text-5xl font-serif">DrifterPoetry</h1>
      <p style="color: #6b7280; margin-top: 8px;">Quiet verse archive.</p>
    </section>

    <ol class="poem-list grid gap-0" aria-label="Poem index">
      {
        poems.map((poem) => (
          <li>
            <a href={getPoemHref(poem.uuid)}>
              <span class="number">{String(poem.number).padStart(2, "0")}</span>
              <span class="title">{getPoemDisplayTitle(poem)}</span>
            </a>
          </li>
        ))
      }
    </ol>
  </main>
</Layout>

<script>
  const links = document.querySelectorAll(".poem-list a");
  links.forEach((el) => {
    if (el.getAttribute("href")) {
      el.dataset.ready = "true";
    }
  });
</script>

<style>
  .intro {
    --site-header-padding: 42px;
    padding: 72px 0 52px;
  }

  .poem-list {
    display: grid;
    border-top: 1px solid var(--line);
  }

  @media (max-width: 620px) {
    .intro {
      padding: 48px 0 32px;
    }

    .poem-list a {
      grid-template-columns: 42px 1fr;
    }
  }
</style>
`;

const ASTRO_MULTI_ROOT_COMPONENT = `---
import { BookOpen, Info, X } from "@lucide/astro";

interface Props {
  current?: "home" | "write";
}

const { current } = Astro.props;
const showWritingNav = true;
---

<header class="site-header flex items-center justify-between">
  <a class="brand" href="/">DrifterPoetry</a>
  <nav class="site-nav" aria-label="Primary">
    <a
      class:list={[
        "segment",
        { active: current === "home" },
      ]}
      href="/"
      aria-label="Read"
    >
      <BookOpen aria-hidden="true" size={15} stroke-width={1.8} />
    </a>
    {
      showWritingNav && (
        <a class="segment" href="/write/" aria-label="Write">
          Write
        </a>
      )
    }
  </nav>
  <button type="button" data-info-open onclick="event.preventDefault()">
    <Info aria-hidden="true" size={16} />
  </button>
</header>

<dialog class="info-dialog" data-info-dialog aria-labelledby="info-title">
  <div class="info-panel">
    <h2 id="info-title">飘零集</h2>
    <button class="info-close" type="button" aria-label="Close">
      <X aria-hidden="true" size={16} />
    </button>
  </div>
</dialog>

<script is:inline>
  const dialog = document.querySelector("[data-info-dialog]");
  if (dialog) {
    dialog.addEventListener("click", () => {
      dialog.close();
    });
  }
</script>

<style is:global>
  .site-header {
    display: grid;
    gap: 20px;
  }
</style>
`;

describe('maskAstroNonMarkup', () => {
  it('preserves exact UTF-16 length and line breaks across CRLF, CJK, and emoji', () => {
    const crlfSource =
      '---\r\nconst note = "飘零集 🚀";\r\n---\r\n<div>Hello</div>\r\n<style>\r\n  .a { color: red; }\r\n</style>\r\n';
    const masked = maskAstroNonMarkup(crlfSource);

    expect(masked.length).toBe(crlfSource.length);
    expect(masked.split('\r\n').length).toBe(crlfSource.split('\r\n').length);
    expect(masked).toContain('<div>Hello</div>');
    expect(masked).not.toContain('const note');
    expect(masked).not.toContain('color: red');
  });
});

describe('liftCodeToPir (Astro)', () => {
  it('auto-detects .astro files, excludes style/script braces, and lifts components, HTML tags, and real template islands with exact spans', () => {
    const doc = liftCodeToPir(ASTRO_POETRY_PAGE, {
      sourcePath: 'src/pages/index.astro',
    });

    expect(doc.framework).toBe('astro');
    expect(doc.sourcePath).toBe('src/pages/index.astro');
    expect(doc.warnings).toEqual([]);
    expect(doc.rootIds).toHaveLength(1);

    const allNodes = Object.values(doc.nodes);
    const elements = allNodes.filter(
      (n): n is PirElementNode => n.kind === 'element'
    );
    const components = allNodes.filter(
      (n): n is PirComponentNode => n.kind === 'component'
    );
    const islands = allNodes.filter(
      (n): n is PirCodeIslandNode => n.kind === 'code-island'
    );

    // Only the 3 genuine template islands exist: poems.map + 2 inline expressions.
    // Trailing <style> and <script> braces produce ZERO fake code-islands!
    expect(islands).toHaveLength(3);
    expect(islands.filter((i) => i.islandKind === 'list')).toHaveLength(1);
    expect(doc.stats.liftCoverageRatio).toBeGreaterThanOrEqual(0.75);

    const layout = components.find((c) => c.componentName === 'Layout');
    expect(layout).toBeDefined();
    expect(layout?.props.title).toBe('DrifterPoetry');

    const header = components.find((c) => c.componentName === 'SiteHeader');
    expect(header).toBeDefined();
    expect(header?.role).toBe('header');
    expect(header?.props.current).toBe('home');

    const h1 = elements.find((el) => el.tag === 'h1')!;
    expect(h1.role).toBe('heading');
    expect(h1.text).toBe('DrifterPoetry');
    expect(h1.className).toBe('text-5xl font-serif');
    expect(h1.tailwind?.typography).toEqual(['text-5xl', 'font-serif']);
    expect(h1.props.id).toBe('site-title');
    expect(h1.span.startLine).toBe(15);
    expect(ASTRO_POETRY_PAGE.slice(h1.span.start, h1.span.end)).toBe(
      '<h1 id="site-title" class="text-5xl font-serif">DrifterPoetry</h1>'
    );
    expect(ASTRO_POETRY_PAGE.slice(h1.textSpan!.start, h1.textSpan!.end)).toBe(
      'DrifterPoetry'
    );
    expect(
      ASTRO_POETRY_PAGE.slice(h1.classNameSpan!.start, h1.classNameSpan!.end)
    ).toBe('"text-5xl font-serif"');

    const paragraph = elements.find((el) => el.tag === 'p')!;
    expect(paragraph.style).toEqual({
      color: '#6b7280',
      'margin-top': '8px',
    });

    // Nested list template lifted inside the .map() island.
    const listIsland = islands.find((i) => i.islandKind === 'list')!;
    expect(listIsland.children).toHaveLength(1);
    const listItem = doc.nodes[listIsland.children[0]!] as PirElementNode;
    expect(listItem.tag).toBe('li');
  });

  it('auto-detects Astro from leading frontmatter without sourcePath and lifts multi-root components cleanly', () => {
    const doc = liftCodeToPir(ASTRO_MULTI_ROOT_COMPONENT);

    expect(doc.framework).toBe('astro');
    expect(doc.sourcePath).toBe('index.astro');
    expect(doc.warnings).toEqual([]);
    expect(doc.rootIds).toHaveLength(2);

    const roots = doc.rootIds.map((id) => doc.nodes[id] as PirElementNode);
    expect(roots.map((r) => r.tag)).toEqual(['header', 'dialog']);
    expect(roots[1]!.role).toBe('dialog');

    const allNodes = Object.values(doc.nodes);
    const islands = allNodes.filter(
      (n): n is PirCodeIslandNode => n.kind === 'code-island'
    );
    // Only the single conditional `{showWritingNav && (...)}` island; zero script/style brace islands.
    expect(islands).toHaveLength(1);
    expect(islands[0]!.islandKind).toBe('conditional');
    expect(islands[0]!.children).toHaveLength(1);

    const elements = allNodes.filter(
      (n): n is PirElementNode => n.kind === 'element'
    );
    const readLink = elements.find((el) => el.accessibleName === 'Read')!;
    expect(readLink.className).toBe('segment');
    expect(readLink.dynamicProps).toContain('class:list');

    const noopBtn = elements.find(
      (el) => el.tag === 'button' && el.props['data-info-open'] === true
    )!;
    expect(noopBtn.events[0]?.name).toBe('onclick');
    expect(noopBtn.events[0]?.isSuspectedNoop).toBe(true);

    const h2 = elements.find((el) => el.tag === 'h2')!;
    expect(h2.text).toBe('飘零集');
    expect(
      ASTRO_MULTI_ROOT_COMPONENT.slice(h2.textSpan!.start, h2.textSpan!.end)
    ).toBe('飘零集');
  });

  it('applies surgical text, class, prop, and delete patches to Astro files while preserving frontmatter, style, and script', () => {
    const doc = liftCodeToPir(ASTRO_POETRY_PAGE, {
      sourcePath: 'src/pages/index.astro',
    });
    const elements = Object.values(doc.nodes).filter(
      (n): n is PirElementNode => n.kind === 'element'
    );
    const h1 = elements.find((el) => el.tag === 'h1')!;
    const p = elements.find((el) => el.tag === 'p')!;
    const listItem = elements.find((el) => el.tag === 'li')!;

    const patched = applyPirPatchesToSource(ASTRO_POETRY_PAGE, doc, [
      { kind: 'update-text', nodeId: h1.id, text: 'Drifter Poetry Archive' },
      {
        kind: 'update-className',
        nodeId: h1.id,
        className: 'text-6xl font-serif tracking-tight',
      },
      // className prop patch normalizes to Astro `class` attribute when absent.
      {
        kind: 'update-prop',
        nodeId: listItem.id,
        name: 'className',
        value: 'poem-row',
      },
      {
        kind: 'update-prop',
        nodeId: p.id,
        name: 'data-tone',
        value: 'muted',
      },
    ]);

    expect(patched).toContain('const poems = await loadPoems();');
    expect(patched).toContain('@media (max-width: 620px)');
    expect(patched).toContain('el.dataset.ready = "true";');
    expect(patched).toContain(
      '<h1 id="site-title" class="text-6xl font-serif tracking-tight">Drifter Poetry Archive</h1>'
    );
    expect(patched).toContain('<li class="poem-row">');
    expect(patched).not.toContain('className=');
    expect(patched).toContain('data-tone="muted"');

    // Re-lifting patched Astro source produces zero warnings and updated metadata.
    const relifted = liftCodeToPir(patched, {
      sourcePath: 'src/pages/index.astro',
    });
    expect(relifted.warnings).toEqual([]);
    const reliftedH1 = Object.values(relifted.nodes).find(
      (n): n is PirElementNode => n.kind === 'element' && n.tag === 'h1'
    )!;
    expect(reliftedH1.text).toBe('Drifter Poetry Archive');
    expect(reliftedH1.className).toBe('text-6xl font-serif tracking-tight');
  });

  it('safely deletes elements and conditional branches in Astro and instruments HTML tags without touching components or styles', () => {
    const doc = liftCodeToPir(ASTRO_MULTI_ROOT_COMPONENT, {
      sourcePath: 'src/components/SiteHeader.astro',
    });
    const elements = Object.values(doc.nodes).filter(
      (n): n is PirElementNode => n.kind === 'element'
    );
    const writeLink = elements.find((el) => el.accessibleName === 'Write')!;
    const dialog = elements.find((el) => el.tag === 'dialog')!;

    const afterConditionalDelete = applyPirPatchToSource(
      ASTRO_MULTI_ROOT_COMPONENT,
      doc,
      { kind: 'delete-node', nodeId: writeLink.id }
    );
    expect(afterConditionalDelete).toContain('showWritingNav && (');
    expect(afterConditionalDelete).toContain('null');

    const afterDialogDelete = applyPirPatchToSource(
      ASTRO_MULTI_ROOT_COMPONENT,
      doc,
      { kind: 'delete-node', nodeId: dialog.id }
    );
    expect(afterDialogDelete).not.toContain('<dialog');
    expect(afterDialogDelete).toContain('<style is:global>');

    const instrumented = instrumentSourceWithPirIds(
      ASTRO_MULTI_ROOT_COMPONENT,
      doc
    );
    expect(instrumented).toMatch(/<header data-pir-id="pir_\d+"/);
    expect(instrumented).toMatch(/<dialog data-pir-id="pir_\d+"/);
    expect(instrumented).not.toMatch(/<BookOpen\s+data-pir-id=/);
    expect(instrumented).toContain('<style is:global>');
  });
});
