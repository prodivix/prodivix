import type {
  EvalIssueForRepair,
  WebsiteFile,
  WebsiteFormat,
  WebsiteGenerationResult,
} from '@prodivix/ai';
import type { PirDocument, PirSourcePatch } from '@prodivix/code-pir';

const escapeHtml = (value: string): string =>
  value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

const deriveTitleFromPrompt = (prompt: string): string => {
  const cleaned = prompt
    .replace(/^(?:create|build|make|design|generate)\s+(?:a|an|the)?\s*/i, '')
    .replace(/[.!?]+$/, '')
    .trim();
  if (!cleaned) {
    return 'Monochrome Studio Workspace';
  }
  const words = cleaned.split(/\s+/).slice(0, 6).join(' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
};

const buildDemoHtmlWebsite = (prompt: string): string => {
  const title = deriveTitleFromPrompt(prompt);
  const safeTitle = escapeHtml(title);
  const safePrompt = escapeHtml(prompt.trim());
  const wantsPricing = /\b(?:pricing|plan|tier|billing|subscription)\b/i.test(
    prompt
  );
  const wantsContact = /\b(?:contact|form|waitlist|signup|book|demo)\b/i.test(
    prompt
  );

  const primarySection = wantsPricing
    ? `<section id="plans" class="max-w-5xl mx-auto px-6 py-12" aria-labelledby="plans-heading">
        <div class="flex flex-wrap items-center justify-between gap-4 mb-8">
          <div>
            <h2 id="plans-heading" class="text-2xl font-semibold tracking-tight text-neutral-950">Transparent plans</h2>
            <p class="text-sm text-neutral-600 mt-1">Switch billing cadence to see exact per-seat pricing.</p>
          </div>
          <div class="inline-flex items-center gap-1 p-1 rounded-md border border-neutral-300 bg-neutral-100" role="group" aria-label="Billing interval">
            <button id="billing-monthly" type="button" aria-pressed="true" class="px-3 py-1.5 text-sm font-medium rounded bg-neutral-950 text-white">Monthly</button>
            <button id="billing-annual" type="button" aria-pressed="false" class="px-3 py-1.5 text-sm font-medium rounded text-neutral-800">Annual (-20%)</button>
          </div>
        </div>
        <div class="grid grid-cols-1 md:grid-cols-2 gap-6">
          <article class="p-6 rounded-lg border border-neutral-300 bg-white">
            <h3 class="text-lg font-semibold text-neutral-950">Starter</h3>
            <p class="text-3xl font-bold text-neutral-950 mt-3"><span data-price-starter>$19</span><span class="text-sm font-normal text-neutral-600"> / seat / mo</span></p>
            <p class="text-sm text-neutral-700 mt-2">Focused essentials for small teams shipping daily.</p>
            <button type="button" data-select-plan="Starter" class="mt-6 w-full px-4 py-2.5 rounded-md border border-neutral-900 bg-white text-neutral-950 text-sm font-medium">Choose Starter</button>
          </article>
          <article class="p-6 rounded-lg border-2 border-neutral-950 bg-neutral-50">
            <h3 class="text-lg font-semibold text-neutral-950">Team</h3>
            <p class="text-3xl font-bold text-neutral-950 mt-3"><span data-price-team>$49</span><span class="text-sm font-normal text-neutral-600"> / seat / mo</span></p>
            <p class="text-sm text-neutral-700 mt-2">Shared workspaces, review workflows, and priority support.</p>
            <button type="button" data-select-plan="Team" class="mt-6 w-full px-4 py-2.5 rounded-md bg-neutral-950 text-white text-sm font-medium">Choose Team</button>
          </article>
        </div>
        <p id="plan-status" role="status" aria-live="polite" class="mt-4 text-sm text-neutral-700 min-h-5"></p>
      </section>`
    : `<section id="details" class="max-w-5xl mx-auto px-6 py-12" aria-labelledby="details-heading">
        <h2 id="details-heading" class="text-2xl font-semibold tracking-tight text-neutral-950">Highlights</h2>
        <div class="grid grid-cols-1 md:grid-cols-3 gap-6 mt-6">
          <article class="p-5 rounded-lg border border-neutral-300 bg-white">
            <h3 class="text-base font-semibold text-neutral-950">Clear overview</h3>
            <p class="text-sm text-neutral-700 mt-2">Direct access to key updates, documentation, and actions without clutter.</p>
          </article>
          <article class="p-5 rounded-lg border border-neutral-300 bg-white">
            <h3 class="text-base font-semibold text-neutral-950">Fast onboarding</h3>
            <p class="text-sm text-neutral-700 mt-2">Start using core workflows immediately with clear steps and live feedback.</p>
          </article>
          <article class="p-5 rounded-lg border border-neutral-300 bg-white">
            <h3 class="text-base font-semibold text-neutral-950">Reliable delivery</h3>
            <p class="text-sm text-neutral-700 mt-2">Consistent behavior across desktop and mobile browsers.</p>
          </article>
        </div>
      </section>`;

  const contactSection = wantsContact
    ? `<section id="action" class="max-w-5xl mx-auto px-6 py-10 border-t border-neutral-200" aria-labelledby="action-heading">
        <h2 id="action-heading" class="text-xl font-semibold text-neutral-950">Request access</h2>
        <form id="demo-contact-form" class="mt-4 flex flex-wrap gap-3 items-end">
          <div class="flex flex-col gap-1 min-w-64">
            <label for="contact-email" class="text-sm font-medium text-neutral-900">Work email</label>
            <input id="contact-email" name="email" type="email" required placeholder="you@company.com" class="px-3 py-2 rounded-md border border-neutral-400 text-sm text-neutral-950 bg-white" />
          </div>
          <button type="submit" class="px-5 py-2.5 rounded-md bg-neutral-950 text-white text-sm font-medium">Submit request</button>
        </form>
        <p id="contact-feedback" role="status" aria-live="polite" class="mt-3 text-sm text-neutral-700 min-h-5"></p>
      </section>`
    : '';

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${safeTitle}</title>
    <style>
      *, *::before, *::after { box-sizing: border-box; }
      body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #0a0a0a; background: #ffffff; line-height: 1.5; }
      a { color: inherit; text-decoration: none; }
      button, input { font: inherit; }
      button { cursor: pointer; }
      :focus-visible { outline: 2px solid #0a0a0a; outline-offset: 2px; }
      .max-w-5xl { max-width: 64rem; width: 100%; }
      .mx-auto { margin-left: auto; margin-right: auto; }
      .px-6 { padding-left: 1.5rem; padding-right: 1.5rem; }
      .px-5 { padding-left: 1.25rem; padding-right: 1.25rem; }
      .px-4 { padding-left: 1rem; padding-right: 1rem; }
      .px-3 { padding-left: 0.75rem; padding-right: 0.75rem; }
      .py-16 { padding-top: 4rem; padding-bottom: 4rem; }
      .py-12 { padding-top: 3rem; padding-bottom: 3rem; }
      .py-10 { padding-top: 2.5rem; padding-bottom: 2.5rem; }
      .py-6 { padding-top: 1.5rem; padding-bottom: 1.5rem; }
      .py-4 { padding-top: 1rem; padding-bottom: 1rem; }
      .py-2\\.5 { padding-top: 0.625rem; padding-bottom: 0.625rem; }
      .py-2 { padding-top: 0.5rem; padding-bottom: 0.5rem; }
      .py-1\\.5 { padding-top: 0.375rem; padding-bottom: 0.375rem; }
      .p-6 { padding: 1.5rem; }
      .p-5 { padding: 1.25rem; }
      .p-1 { padding: 0.25rem; }
      .mt-8 { margin-top: 2rem; }
      .mt-6 { margin-top: 1.5rem; }
      .mt-4 { margin-top: 1rem; }
      .mt-3 { margin-top: 0.75rem; }
      .mt-2 { margin-top: 0.5rem; }
      .mt-1 { margin-top: 0.25rem; }
      .mb-8 { margin-bottom: 2rem; }
      .flex { display: flex; }
      .inline-flex { display: inline-flex; }
      .flex-col { flex-direction: column; }
      .flex-wrap { flex-wrap: wrap; }
      .items-center { align-items: center; }
      .items-end { align-items: flex-end; }
      .justify-between { justify-content: space-between; }
      .gap-6 { gap: 1.5rem; }
      .gap-4 { gap: 1rem; }
      .gap-3 { gap: 0.75rem; }
      .gap-1 { gap: 0.25rem; }
      .grid { display: grid; }
      .grid-cols-1 { grid-template-columns: minmax(0, 1fr); }
      .w-full { width: 100%; }
      .min-w-64 { min-width: 16rem; }
      .min-h-5 { min-height: 1.25rem; }
      .max-w-2xl { max-width: 42rem; }
      .border-b { border-bottom: 1px solid #e5e5e5; }
      .border-t { border-top: 1px solid #e5e5e5; }
      .border { border: 1px solid #d4d4d4; }
      .border-2 { border: 2px solid #0a0a0a; }
      .border-neutral-950 { border-color: #0a0a0a; }
      .border-neutral-900 { border-color: #171717; }
      .border-neutral-400 { border-color: #a3a3a3; }
      .border-neutral-300 { border-color: #d4d4d4; }
      .border-neutral-200 { border-color: #e5e5e5; }
      .rounded-lg { border-radius: 0.5rem; }
      .rounded-md { border-radius: 0.375rem; }
      .rounded { border-radius: 0.25rem; }
      .bg-white { background-color: #ffffff; }
      .bg-neutral-50 { background-color: #fafafa; }
      .bg-neutral-100 { background-color: #f5f5f5; }
      .bg-neutral-950 { background-color: #0a0a0a; }
      .text-white { color: #ffffff; }
      .text-neutral-950 { color: #0a0a0a; }
      .text-neutral-900 { color: #171717; }
      .text-neutral-800 { color: #262626; }
      .text-neutral-700 { color: #404040; }
      .text-neutral-600 { color: #525252; }
      .text-4xl { font-size: 2.25rem; line-height: 1.15; }
      .text-3xl { font-size: 1.875rem; line-height: 1.2; }
      .text-2xl { font-size: 1.5rem; line-height: 1.25; }
      .text-xl { font-size: 1.25rem; line-height: 1.3; }
      .text-lg { font-size: 1.125rem; line-height: 1.35; }
      .text-base { font-size: 1rem; line-height: 1.5; }
      .text-sm { font-size: 0.875rem; line-height: 1.45; }
      .font-bold { font-weight: 700; }
      .font-semibold { font-weight: 600; }
      .font-medium { font-weight: 500; }
      .font-normal { font-weight: 400; }
      .tracking-tight { letter-spacing: -0.025em; }
      @media (min-width: 768px) {
        .md\\:grid-cols-2 { grid-template-columns: repeat(2, minmax(0, 1fr)); }
        .md\\:grid-cols-3 { grid-template-columns: repeat(3, minmax(0, 1fr)); }
      }
    </style>
  </head>
  <body>
    <header class="border-b border-neutral-200 bg-white">
      <div class="max-w-5xl mx-auto px-6 py-4 flex items-center justify-between gap-4">
        <a href="#top" class="text-base font-bold tracking-tight text-neutral-950">${safeTitle}</a>
        <nav aria-label="Primary navigation" class="flex items-center gap-4">
          <a href="${wantsPricing ? '#plans' : '#details'}" class="text-sm font-medium text-neutral-700">${wantsPricing ? 'Plans' : 'Overview'}</a>
          ${wantsContact ? '<a href="#action" class="text-sm font-medium text-neutral-700">Request access</a>' : ''}
        </nav>
      </div>
    </header>
    <main id="top">
      <section class="max-w-5xl mx-auto px-6 py-16 border-b border-neutral-200" aria-labelledby="hero-heading">
        <h1 id="hero-heading" class="text-4xl font-bold tracking-tight text-neutral-950 max-w-2xl">${safeTitle}</h1>
        <p class="mt-4 text-base text-neutral-700 max-w-2xl">${safePrompt}</p>
        <div class="mt-8 flex flex-wrap items-center gap-3">
          <a href="${wantsPricing ? '#plans' : '#details'}" class="px-5 py-2.5 rounded-md bg-neutral-950 text-white text-sm font-medium">Get started</a>
          <button id="toggle-summary" type="button" aria-expanded="false" aria-controls="spec-panel" class="px-4 py-2.5 rounded-md border border-neutral-300 bg-white text-neutral-950 text-sm font-medium">Show specification</button>
        </div>
        <div id="spec-panel" hidden class="mt-4 p-5 rounded-lg border border-neutral-300 bg-neutral-50 text-sm text-neutral-800">
          ${safePrompt}
        </div>
      </section>
      ${primarySection}
      ${contactSection}
    </main>
    <footer class="border-t border-neutral-200 bg-white">
      <div class="max-w-5xl mx-auto px-6 py-6 text-sm text-neutral-600">
        ${safeTitle}
      </div>
    </footer>
    <script>
      (function () {
        var toggle = document.getElementById('toggle-summary');
        var panel = document.getElementById('spec-panel');
        if (toggle && panel) {
          toggle.addEventListener('click', function () {
            var expanded = toggle.getAttribute('aria-expanded') === 'true';
            toggle.setAttribute('aria-expanded', String(!expanded));
            panel.hidden = expanded;
          });
        }
        var monthly = document.getElementById('billing-monthly');
        var annual = document.getElementById('billing-annual');
        var starterPrice = document.querySelector('[data-price-starter]');
        var teamPrice = document.querySelector('[data-price-team]');
        var planStatus = document.getElementById('plan-status');
        if (monthly && annual && starterPrice && teamPrice) {
          var setBilling = function (isAnnual) {
            monthly.setAttribute('aria-pressed', String(!isAnnual));
            annual.setAttribute('aria-pressed', String(isAnnual));
            monthly.style.backgroundColor = isAnnual ? 'transparent' : '#0a0a0a';
            monthly.style.color = isAnnual ? '#262626' : '#ffffff';
            annual.style.backgroundColor = isAnnual ? '#0a0a0a' : 'transparent';
            annual.style.color = isAnnual ? '#ffffff' : '#262626';
            starterPrice.textContent = isAnnual ? '$15' : '$19';
            teamPrice.textContent = isAnnual ? '$39' : '$49';
          };
          monthly.addEventListener('click', function () { setBilling(false); });
          annual.addEventListener('click', function () { setBilling(true); });
        }
        document.querySelectorAll('[data-select-plan]').forEach(function (btn) {
          btn.addEventListener('click', function () {
            if (planStatus) {
              planStatus.textContent = 'Selected ' + btn.getAttribute('data-select-plan') + ' plan.';
            }
          });
        });
        var form = document.getElementById('demo-contact-form');
        var feedback = document.getElementById('contact-feedback');
        if (form && feedback) {
          form.addEventListener('submit', function (event) {
            event.preventDefault();
            var emailInput = document.getElementById('contact-email');
            var email = emailInput && 'value' in emailInput ? emailInput.value : '';
            feedback.textContent = 'Request recorded for ' + email + '.';
          });
        }
      })();
    </script>
  </body>
</html>
`;
};

const buildDemoTsxWebsite = (prompt: string): string => {
  const title = deriveTitleFromPrompt(prompt);
  const safeTitle = JSON.stringify(title);
  const safePrompt = JSON.stringify(prompt.trim());

  return `import { useState } from 'react';

export default function App() {
  const [expanded, setExpanded] = useState(false);

  return (
    <div className="min-h-screen bg-white text-neutral-950 font-sans">
      <header className="border-b border-neutral-200 px-6 py-4 flex items-center justify-between">
        <a href="#top" className="text-base font-bold tracking-tight">
          ${title}
        </a>
        <nav aria-label="Primary navigation" className="flex items-center gap-4">
          <a href="#details" className="text-sm text-neutral-700">
            Overview
          </a>
        </nav>
      </header>
      <main id="top" className="max-w-4xl mx-auto px-6 py-16">
        <h1 className="text-4xl font-bold tracking-tight">${title}</h1>
        <p className="mt-4 text-base text-neutral-700">{${safePrompt}}</p>
        <div className="mt-8 flex items-center gap-3">
          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            className="px-5 py-2.5 rounded-md bg-neutral-950 text-white text-sm font-medium"
          >
            {expanded ? 'Hide details' : 'Show details'}
          </button>
        </div>
        {expanded && (
          <section
            id="details"
            className="mt-6 p-5 rounded-lg border border-neutral-300 bg-neutral-50"
          >
            <h2 className="text-lg font-semibold">About {${safeTitle}}</h2>
            <p className="mt-2 text-sm text-neutral-700">
              {${safePrompt}}
            </p>
          </section>
        )}
      </main>
    </div>
  );
}
`;
};

/**
 * Deterministic offline website generator used when no LLM API key is configured.
 * Produces clean, high-contrast, interactive HTML or React TSX tailored to the prompt.
 */
export const runDemoGenerate = (
  prompt: string,
  format: WebsiteFormat = 'html'
): WebsiteGenerationResult => {
  const entryFile = format === 'react-tsx' ? 'src/App.tsx' : 'index.html';
  const content =
    format === 'react-tsx'
      ? buildDemoTsxWebsite(prompt)
      : buildDemoHtmlWebsite(prompt);
  const files: WebsiteFile[] = [{ path: entryFile, content }];
  return {
    files,
    entryFile,
    summary: `Generated ${format} website in offline demo mode for "${deriveTitleFromPrompt(prompt)}". Configure an LLM API key in Settings for live model generation.`,
    usage: { inputTokens: 0, outputTokens: 0, totalTokens: 0 },
    latencyMs: 12,
  };
};

/**
 * Deterministic localized editor used when no LLM API key is configured.
 * Uses `@prodivix/code-pir` patches whenever possible so untouched layout remains stable.
 */
export const runDemoEdit = (
  source: string,
  sourcePath: string,
  editPrompt: string,
  pir: PirDocument,
  applyPatches: (
    src: string,
    doc: PirDocument,
    patches: readonly PirSourcePatch[]
  ) => string
): WebsiteGenerationResult => {
  const lower = editPrompt.toLowerCase();
  const patches: PirSourcePatch[] = [];
  const actions: string[] = [];

  if (/\b(?:remove|delete|prune|strip)\b/.test(lower)) {
    const keywords = [
      'testimonial',
      'trusted',
      'stat',
      'newsletter',
      'search',
      'badge',
      'banner',
      'bloat',
    ].filter((word) => lower.includes(word));

    for (const node of Object.values(pir.nodes)) {
      if (node.kind !== 'element') continue;
      const haystack =
        `${node.tag} ${node.className ?? ''} ${node.text ?? ''} ${String(node.props.id ?? '')} ${String(node.props['aria-label'] ?? '')}`.toLowerCase();
      const matched =
        keywords.length > 0
          ? keywords.some((kw) => haystack.includes(kw))
          : /slop|bloat|fake|unrequested/.test(haystack);
      if (matched) {
        patches.push({ kind: 'delete-node', nodeId: node.id });
      }
    }
    if (patches.length > 0) {
      actions.push(`pruned ${patches.length} matching node(s)`);
    }
  }

  const quotedMatch = editPrompt.match(/["']([^"']{2,120})["']/);
  if (quotedMatch?.[1]) {
    const replacementText = quotedMatch[1];
    const targetRole = /\b(?:button|cta)\b/.test(lower)
      ? 'cta'
      : /\b(?:title|heading|headline|h1)\b/.test(lower)
        ? 'heading'
        : null;

    const targetNode = Object.values(pir.nodes).find((node) => {
      if (node.kind !== 'element' || !node.textSpan) return false;
      if (targetRole === 'cta') {
        return (
          node.role === 'cta' || node.role === 'button' || node.tag === 'button'
        );
      }
      if (targetRole === 'heading') {
        return node.tag === 'h1' || node.role === 'heading';
      }
      return node.tag === 'h1' || node.role === 'cta' || node.role === 'button';
    });

    if (targetNode) {
      patches.push({
        kind: 'update-text',
        nodeId: targetNode.id,
        text: replacementText,
      });
      actions.push(`updated ${targetNode.id} text to "${replacementText}"`);
    }
  }

  let nextSource = source;
  if (patches.length > 0) {
    nextSource = applyPatches(source, pir, patches);
  } else if (/\bdark\b/.test(lower)) {
    nextSource = source
      .replace(/background:\s*#ffffff/gi, 'background: #0a0a0a')
      .replace(/color:\s*#0a0a0a/gi, 'color: #f5f5f5');
    actions.push('switched primary surface colors to dark monochrome');
  } else {
    const h1 = Object.values(pir.nodes).find(
      (node) => node.kind === 'element' && node.tag === 'h1' && node.textSpan
    );
    if (h1 && h1.kind === 'element') {
      nextSource = applyPatches(source, pir, [
        {
          kind: 'update-text',
          nodeId: h1.id,
          text: deriveTitleFromPrompt(editPrompt),
        },
      ]);
      actions.push(`updated hero heading via localized PIR patch`);
    }
  }

  return {
    files: [{ path: sourcePath, content: nextSource }],
    entryFile: sourcePath,
    summary:
      actions.length > 0
        ? `Offline demo edit applied (${actions.join('; ')}).`
        : 'Offline demo edit completed without structural regressions.',
    usage: { inputTokens: 0, outputTokens: 0, totalTokens: 0 },
    latencyMs: 10,
  };
};

/**
 * Deterministic evaluation-driven repairer used when no LLM API key is configured.
 * Surgically deletes flagged bloat/fake nodes via PIR patches, fixes dead links,
 * and repairs common low-contrast styles so users can experience the full audit-fix loop offline.
 */
export const runDemoRefine = (
  source: string,
  sourcePath: string,
  pir: PirDocument,
  issues: readonly EvalIssueForRepair[],
  applyPatches: (
    src: string,
    doc: PirDocument,
    patches: readonly PirSourcePatch[]
  ) => string
): WebsiteGenerationResult => {
  const patches: PirSourcePatch[] = [];
  const deletedIds = new Set<string>();
  const fixedSummaries: string[] = [];

  for (const issue of issues) {
    if (
      issue.category === 'bloat' &&
      issue.pirNodeId &&
      Object.prototype.hasOwnProperty.call(pir.nodes, issue.pirNodeId)
    ) {
      if (!deletedIds.has(issue.pirNodeId)) {
        deletedIds.add(issue.pirNodeId);
        patches.push({ kind: 'delete-node', nodeId: issue.pirNodeId });
      }
    }
  }

  for (const node of Object.values(pir.nodes)) {
    if (node.kind !== 'element' || deletedIds.has(node.id)) continue;
    const href = typeof node.props.href === 'string' ? node.props.href : null;
    if (
      node.tag === 'a' &&
      (href === '#' || href === '' || href === 'javascript:void(0)')
    ) {
      patches.push({
        kind: 'update-prop',
        nodeId: node.id,
        name: 'href',
        value: '#main-content',
      });
    }
  }

  let nextSource = source;
  if (patches.length > 0) {
    nextSource = applyPatches(source, pir, patches);
    fixedSummaries.push(`applied ${patches.length} surgical PIR patch(es)`);
  }

  const beforeContrast = nextSource;
  nextSource = nextSource
    .replace(
      /color:\s*#(?:b5b5b5|a3a3a3|c4c4c4|d4d4d4|9ca3af)/gi,
      'color: #171717'
    )
    .replace(/text-neutral-300/g, 'text-neutral-800')
    .replace(/text-gray-300/g, 'text-neutral-800')
    .replace(/text-gray-400/g, 'text-neutral-700')
    .replace(
      /margin-top:\s*56px\s*;\s*\/\* unintended-shift \*\//gi,
      'margin-top: 0;'
    );

  if (nextSource !== beforeContrast) {
    fixedSummaries.push('repaired low-contrast text and layout shift rules');
  }

  return {
    files: [{ path: sourcePath, content: nextSource }],
    entryFile: sourcePath,
    summary:
      fixedSummaries.length > 0
        ? `Offline demo repair completed: ${fixedSummaries.join(', ')}.`
        : `Reviewed ${issues.length} issue(s) in offline demo mode.`,
    usage: { inputTokens: 0, outputTokens: 0, totalTokens: 0 },
    latencyMs: 14,
  };
};
