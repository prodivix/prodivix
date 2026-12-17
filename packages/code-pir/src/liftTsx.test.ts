import { describe, expect, it } from 'vitest';
import { liftCodeToPir } from './lift.js';
import type {
  PirCodeIslandNode,
  PirComponentNode,
  PirElementNode,
} from './types.js';

const MESSY_AI_LANDING_TSX = `
import React, { useCallback, useState } from 'react';
import { ArrowRight, Sparkles } from 'lucide-react';

interface FeatureItem {
  id: string;
  title: string;
  description: string;
}

const FEATURES: FeatureItem[] = [
  { id: 'f1', title: 'Fast', description: 'Zero config builds' },
  { id: 'f2', title: 'Safe', description: 'Instant rollback snapshots' },
];

function HelperBadge({ label }: { label: string }) {
  return <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs">{label}</span>;
}

export default function LandingPage() {
  const [email, setEmail] = useState('');
  const [showPromo, setShowPromo] = useState(true);
  const [submitted, setSubmitted] = useState(false);

  const handleDeadSearch = () => {};
  const handleCallbackNoop = useCallback(() => {
    console.log('clicked');
  }, []);

  if (!FEATURES.length) {
    return <div>Empty</div>;
  }

  return (
    <div className="min-h-screen bg-white text-slate-900">
      {/* Sticky navigation header */}
      <header className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
        <a href="#" className="font-bold text-xl">
          Acme AI
        </a>
        <nav className="flex items-center gap-6">
          <a href="#features" className="text-sm text-slate-600">Features</a>
          <a href="" className="text-sm text-slate-600">Pricing</a>
          <button
            type="button"
            onClick={handleDeadSearch}
            className="text-sm text-slate-500"
          >
            Search
          </button>
        </nav>
      </header>

      {showPromo && (
        <div className="bg-indigo-600 text-white text-center py-2 text-xs">
          <span className="rounded-full px-2 py-0.5 text-xs bg-white/20">AI-Powered</span>
        </div>
      )}

      <main className="max-w-5xl mx-auto px-6 py-16">
        <section className="text-center space-y-6">
          <HelperBadge label="NEW" />
          <h1 className="text-5xl font-bold tracking-tight">
            Ship Websites Faster
          </h1>
          <p style={{ maxWidth: 640, marginTop: -4, color: '#475569' }}>
            Build &amp; verify modern web apps cleanly.
          </p>
          <div className="flex justify-center gap-4">
            <button
              type="button"
              onClick={() => setSubmitted(true)}
              className="bg-indigo-600 text-white px-6 py-3 rounded-lg font-medium"
            >
              Get Started
              <ArrowRight size={16} />
            </button>
            <button
              type="button"
              onClick={(e) => e.preventDefault()}
              className="border border-slate-300 px-6 py-3 rounded-lg"
            >
              Watch Demo
            </button>
            <button
              type="button"
              onClick={() => undefined}
              className="text-sm underline"
            >
              Fake Action
            </button>
          </div>
          <svg viewBox="0 0 24 24" className="w-6 h-6 mx-auto">
            <path d="M4 12h16" />
          </svg>
        </section>

        <section id="features" className="grid grid-cols-2 gap-6 mt-12">
          {FEATURES.map((item) => (
            <article key={item.id} className="rounded-xl border border-slate-200 p-6 shadow-sm">
              <Sparkles size={20} />
              <h2 className="text-xl font-semibold">{item.title}</h2>
              <p className="text-sm text-slate-600">{item.description}</p>
            </article>
          ))}
        </section>

        <section className="mt-16 rounded-2xl border p-8">
          <h2 className="text-2xl font-bold">Trusted by 10,000+ Teams</h2>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              console.log('newsletter');
            }}
          >
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              aria-label="Work email"
              required
            />
            <button type="submit" onClick={handleCallbackNoop} className="bg-black text-white px-4 py-2 rounded">
              Subscribe
            </button>
          </form>
          {submitted ? <p>Thanks!</p> : <span className="text-xs text-slate-400">No spam</span>}
        </section>
      </main>
    </div>
  );
}
`;

describe('liftCodeToPir (React/TSX)', () => {
  it('progressively lifts messy real-world AI-generated TSX without failing closed', () => {
    const doc = liftCodeToPir(MESSY_AI_LANDING_TSX, {
      sourcePath: 'src/LandingPage.tsx',
    });

    expect(doc.version).toBe(1);
    expect(doc.framework).toBe('react-tsx');
    expect(doc.sourcePath).toBe('src/LandingPage.tsx');
    expect(doc.componentName).toBe('LandingPage');
    expect(doc.rootIds).toHaveLength(1);
    expect(doc.warnings).toEqual([]);

    const root = doc.nodes[doc.rootIds[0]!] as PirElementNode;
    expect(root.kind).toBe('element');
    expect(root.tag).toBe('div');
    expect(root.role).toBe('page');
    expect(root.tailwind?.sizing).toContain('min-h-screen');
    expect(root.tailwind?.colors).toEqual(
      expect.arrayContaining(['bg-white', 'text-slate-900'])
    );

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

    // Lifted primary component return, NOT the early empty guard.
    const h1 = elements.find((el) => el.tag === 'h1');
    expect(h1).toBeDefined();
    expect(h1?.role).toBe('heading');
    expect(h1?.text).toBe('Ship Websites Faster');
    expect(h1?.textSpan).toBeDefined();
    expect(
      MESSY_AI_LANDING_TSX.slice(h1!.textSpan!.start, h1!.textSpan!.end)
    ).toBe('Ship Websites Faster');
    expect(h1!.span.startLine).toBeGreaterThan(1);

    // Inline literal style object & entity decoding.
    const heroParagraph = elements.find(
      (el) => el.tag === 'p' && el.style !== undefined
    );
    expect(heroParagraph?.style).toEqual({
      maxWidth: 640,
      marginTop: -4,
      color: '#475569',
    });
    expect(heroParagraph?.text).toBe('Build & verify modern web apps cleanly.');

    // Custom components lifted cleanly.
    const helperBadge = components.find(
      (c) => c.componentName === 'HelperBadge'
    );
    expect(helperBadge?.role).toBe('badge');
    expect(helperBadge?.props.label).toBe('NEW');

    const arrowIcon = components.find((c) => c.componentName === 'ArrowRight');
    expect(arrowIcon?.role).toBe('media');
    expect(arrowIcon?.props.size).toBe(16);

    // Dead href="#" and href="" lifted cleanly into props.
    const links = elements.filter((el) => el.tag === 'a');
    expect(links.map((l) => l.props.href)).toEqual(['#', '#features', '']);

    // Pill badge & inline SVG media roles.
    const badgeSpan = elements.find(
      (el) => el.tag === 'span' && el.text === 'AI-Powered'
    );
    expect(badgeSpan?.role).toBe('badge');
    const svgEl = elements.find((el) => el.tag === 'svg');
    expect(svgEl?.role).toBe('media');

    // Controlled input lifts static props, aria-label accessibleName, and dynamic value.
    const emailInput = elements.find((el) => el.tag === 'input');
    expect(emailInput?.role).toBe('input');
    expect(emailInput?.props.type).toBe('email');
    expect(emailInput?.props.required).toBe(true);
    expect(emailInput?.accessibleName).toBe('Work email');
    expect(emailInput?.dynamicProps).toContain('value');

    // Code islands: list (.map) and conditionals (&& and ?:) recursively lift inner JSX!
    const listIsland = islands.find((i) => i.islandKind === 'list');
    expect(listIsland).toBeDefined();
    expect(listIsland?.role).toBe('list');
    expect(listIsland?.children.length).toBe(1);
    const cardTemplate = doc.nodes[listIsland!.children[0]!] as PirElementNode;
    expect(cardTemplate.kind).toBe('element');
    expect(cardTemplate.tag).toBe('article');
    expect(cardTemplate.role).toBe('card');

    const conditionalIslands = islands.filter(
      (i) => i.islandKind === 'conditional'
    );
    expect(conditionalIslands.length).toBe(2);
    expect(conditionalIslands[0]!.children.length).toBe(1);
    expect(conditionalIslands[1]!.children.length).toBe(2);

    // Suspected no-op handler detection vs real stateful handler.
    const getStartedBtn = elements.find(
      (el) => el.tag === 'button' && el.text === 'Get Started'
    );
    expect(getStartedBtn?.role).toBe('cta');
    expect(getStartedBtn?.events[0]?.isSuspectedNoop).toBe(false);

    const searchBtn = elements.find(
      (el) => el.tag === 'button' && el.text === 'Search'
    );
    expect(searchBtn?.events[0]?.isSuspectedNoop).toBe(true);

    const demoBtn = elements.find(
      (el) => el.tag === 'button' && el.text === 'Watch Demo'
    );
    expect(demoBtn?.events[0]?.isSuspectedNoop).toBe(true);

    const fakeActionBtn = elements.find(
      (el) => el.tag === 'button' && el.text === 'Fake Action'
    );
    expect(fakeActionBtn?.events[0]?.isSuspectedNoop).toBe(true);

    const newsletterForm = elements.find((el) => el.tag === 'form');
    expect(newsletterForm?.events[0]?.name).toBe('onSubmit');
    expect(newsletterForm?.events[0]?.isSuspectedNoop).toBe(true);

    const subscribeBtn = elements.find(
      (el) => el.tag === 'button' && el.text === 'Subscribe'
    );
    expect(subscribeBtn?.events[0]?.isSuspectedNoop).toBe(true);

    // Stats accurately summarize lifted graph.
    expect(doc.stats.totalNodes).toBe(allNodes.length);
    expect(doc.stats.elementCount).toBe(elements.length);
    expect(doc.stats.componentCount).toBe(components.length);
    expect(doc.stats.codeIslandCount).toBe(islands.length);
    expect(doc.stats.liftCoverageRatio).toBeGreaterThan(0.5);
    expect(doc.stats.liftCoverageRatio).toBeLessThanOrEqual(1);
    expect(doc.stats.interactiveCount).toBeGreaterThanOrEqual(8);
    expect(doc.stats.suspectedNoopHandlerCount).toBe(5);
  });

  it('lifts member-expression components, fragments, null no-ops, and raw JSX snippets', () => {
    const snippet = `
      <>
        <Dialog.Root open>
          <motion.div className={\`px-4 \${active ? 'bg-blue-600' : 'bg-gray-100'}\`}>
            <button onClick={() => null}>Close</button>
          </motion.div>
        </Dialog.Root>
      </>
    `;

    const doc = liftCodeToPir(snippet);
    expect(doc.framework).toBe('react-tsx');
    expect(doc.componentName).toBeUndefined();
    expect(doc.rootIds).toHaveLength(1);

    const fragment = doc.nodes[doc.rootIds[0]!] as PirCodeIslandNode;
    expect(fragment.kind).toBe('code-island');
    expect(fragment.islandKind).toBe('fragment');

    const dialog = doc.nodes[fragment.children[0]!] as PirComponentNode;
    expect(dialog.kind).toBe('component');
    expect(dialog.componentName).toBe('Dialog.Root');
    expect(dialog.props.open).toBe(true);

    const motionDiv = doc.nodes[dialog.children[0]!] as PirComponentNode;
    expect(motionDiv.kind).toBe('component');
    expect(motionDiv.componentName).toBe('motion.div');
    expect(motionDiv.dynamicProps).toContain('className');
    expect(motionDiv.classNameSpan).toBeUndefined();

    const closeBtn = doc.nodes[motionDiv.children[0]!] as PirElementNode;
    expect(closeBtn.kind).toBe('element');
    expect(closeBtn.events[0]?.isSuspectedNoop).toBe(true);
  });
});
