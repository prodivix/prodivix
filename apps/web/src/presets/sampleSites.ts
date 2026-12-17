import type { PirFramework } from '@prodivix/code-pir';

export interface ShowcasePreset {
  id: string;
  name: string;
  badge: string;
  description: string;
  framework: PirFramework;
  sourcePath: string;
  prompt: string;
  editPrompt?: string;
  source: string;
  beforeSource?: string;
}

const SHARED_SLOP_STYLES = `
      *, *::before, *::after { box-sizing: border-box; }
      body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #111827; background: #ffffff; line-height: 1.5; }
      a { color: inherit; text-decoration: none; }
      button, input { font: inherit; }
      button { cursor: pointer; }
      .max-w-5xl { max-width: 64rem; width: 100%; }
      .mx-auto { margin-left: auto; margin-right: auto; }
      .px-6 { padding-left: 1.5rem; padding-right: 1.5rem; }
      .px-4 { padding-left: 1rem; padding-right: 1rem; }
      .px-3 { padding-left: 0.75rem; padding-right: 0.75rem; }
      .px-2 { padding-left: 0.5rem; padding-right: 0.5rem; }
      .py-12 { padding-top: 3rem; padding-bottom: 3rem; }
      .py-10 { padding-top: 2.5rem; padding-bottom: 2.5rem; }
      .py-8 { padding-top: 2rem; padding-bottom: 2rem; }
      .py-6 { padding-top: 1.5rem; padding-bottom: 1.5rem; }
      .py-4 { padding-top: 1rem; padding-bottom: 1rem; }
      .py-2\\.5 { padding-top: 0.625rem; padding-bottom: 0.625rem; }
      .py-2 { padding-top: 0.5rem; padding-bottom: 0.5rem; }
      .py-1 { padding-top: 0.25rem; padding-bottom: 0.25rem; }
      .p-5 { padding: 1.25rem; }
      .p-4 { padding: 1rem; }
      .mt-6 { margin-top: 1.5rem; }
      .mt-4 { margin-top: 1rem; }
      .mt-3 { margin-top: 0.75rem; }
      .mt-2 { margin-top: 0.5rem; }
      .mb-4 { margin-bottom: 1rem; }
      .flex { display: flex; }
      .inline-flex { display: inline-flex; }
      .flex-wrap { flex-wrap: wrap; }
      .items-center { align-items: center; }
      .justify-between { justify-content: space-between; }
      .gap-6 { gap: 1.5rem; }
      .gap-4 { gap: 1rem; }
      .gap-3 { gap: 0.75rem; }
      .gap-2 { gap: 0.5rem; }
      .grid { display: grid; }
      .grid-cols-1 { grid-template-columns: minmax(0, 1fr); }
      .max-w-2xl { max-width: 42rem; }
      .border-b { border-bottom: 1px solid #e5e7eb; }
      .border-t { border-top: 1px solid #e5e7eb; }
      .border { border: 1px solid #d1d5db; }
      .rounded-lg { border-radius: 0.5rem; }
      .rounded-md { border-radius: 0.375rem; }
      .rounded-full { border-radius: 9999px; }
      .bg-white { background-color: #ffffff; }
      .bg-neutral-50 { background-color: #f9fafb; }
      .bg-neutral-100 { background-color: #f4f4f5; }
      .bg-neutral-900 { background-color: #111827; }
      .text-white { color: #ffffff; }
      .text-neutral-900 { color: #111827; }
      .text-neutral-700 { color: #374151; }
      .text-neutral-600 { color: #4b5563; }
      .text-neutral-300 { color: #b5b5b5; }
      .text-4xl { font-size: 2.25rem; line-height: 1.15; }
      .text-2xl { font-size: 1.5rem; line-height: 1.25; }
      .text-xl { font-size: 1.25rem; line-height: 1.3; }
      .text-base { font-size: 1rem; line-height: 1.5; }
      .text-sm { font-size: 0.875rem; line-height: 1.45; }
      .text-xs { font-size: 0.75rem; line-height: 1.3; }
      .font-bold { font-weight: 700; }
      .font-semibold { font-weight: 600; }
      .font-medium { font-weight: 500; }
      .tracking-tight { letter-spacing: -0.025em; }
      .slop-badge { background: #f4f4f5; color: #b5b5b5; padding: 3px 10px; border-radius: 9999px; font-size: 12px; display: inline-block; }
      .tiny-btn { width: 18px; height: 18px; padding: 0; font-size: 10px; border: 1px solid #d1d5db; background: #ffffff; color: #6b7280; }
      @media (min-width: 768px) {
        .md\\:grid-cols-2 { grid-template-columns: repeat(2, minmax(0, 1fr)); }
        .md\\:grid-cols-3 { grid-template-columns: repeat(3, minmax(0, 1fr)); }
      }
`;

const AI_SLOP_BEFORE_HTML = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>RelayOps Changelog</title>
    <style>${SHARED_SLOP_STYLES}</style>
  </head>
  <body>
    <header id="site-header" class="border-b bg-white">
      <div class="max-w-5xl mx-auto px-6 py-4 flex items-center justify-between gap-4">
        <a href="#main-content" class="text-base font-bold tracking-tight text-neutral-900">RelayOps</a>
        <nav aria-label="Primary navigation" class="flex items-center gap-4">
          <a href="#" class="text-sm text-neutral-600">Features</a>
          <a href="#" class="text-sm text-neutral-600">Enterprise</a>
          <a href="#" class="text-sm text-neutral-600">Pricing</a>
          <input type="search" placeholder="Search docs..." class="px-3 py-1 border rounded-md text-sm" />
          <button type="button" onclick="void 0" class="tiny-btn">Go</button>
        </nav>
      </div>
    </header>
    <main id="main-content">
      <section class="max-w-5xl mx-auto px-6 py-12 border-b">
        <span class="slop-badge text-neutral-300">LOCAL-FIRST · WCAG 2.2 AA · ZERO BACKEND · REACT 19 + TAILWIND</span>
        <h1 class="mt-3 text-4xl font-bold tracking-tight text-neutral-900 max-w-2xl">RelayOps Developer Changelog</h1>
        <p class="mt-3 text-base text-neutral-600 max-w-2xl">Track every protocol update, webhook fix, and SDK release for your production queues.</p>
        <div class="mt-6 flex flex-wrap items-center gap-3">
          <button id="release-toggle" type="button" aria-expanded="false" aria-controls="release-notes" class="px-4 py-2.5 rounded-md bg-neutral-900 text-white text-sm font-medium">View Release Notes</button>
          <a href="#" class="px-4 py-2.5 rounded-md border text-sm text-neutral-700">Learn more</a>
        </div>
        <div id="release-notes" hidden class="mt-6 p-5 rounded-lg border bg-neutral-50 text-sm text-neutral-700">
          <strong>v2.4.0</strong>: Reduced cold-start latency by 34% and added deterministic webhook replay filters.
        </div>
      </section>
      <section id="tautological-features" class="max-w-5xl mx-auto px-6 py-8 border-b">
        <h2 class="text-xl font-semibold text-neutral-900">Features</h2>
        <p class="mt-2 text-sm text-neutral-600">Explore, view, and manage the features listed below in this responsive layout.</p>
      </section>
      <section id="fake-stats" class="max-w-5xl mx-auto px-6 py-8 border-b bg-neutral-50">
        <div class="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div class="p-4 bg-white border rounded-lg">
            <div class="text-2xl font-bold text-neutral-900">99.99%</div>
            <div class="text-xs text-neutral-600">Guaranteed Uptime</div>
          </div>
          <div class="p-4 bg-white border rounded-lg">
            <div class="text-2xl font-bold text-neutral-900">10,000+</div>
            <div class="text-xs text-neutral-600">Teams Worldwide</div>
          </div>
          <div class="p-4 bg-white border rounded-lg">
            <div class="text-2xl font-bold text-neutral-900">50M+</div>
            <div class="text-xs text-neutral-600">Daily Events Processed</div>
          </div>
        </div>
      </section>
      <section id="fake-testimonials" class="max-w-5xl mx-auto px-6 py-10 border-b">
        <h2 class="text-xl font-semibold text-neutral-900">Trusted by 10,000+ Teams</h2>
        <div class="grid grid-cols-1 md:grid-cols-2 gap-4 mt-4">
          <blockquote class="p-5 rounded-lg border bg-white text-sm text-neutral-700">
            "RelayOps transformed our deployment velocity overnight. Best developer experience we have ever used!" — Alex Rivera, CTO at AcmeCorp
          </blockquote>
          <blockquote class="p-5 rounded-lg border bg-white text-sm text-neutral-700">
            "Switching to RelayOps saved our engineering team 40 hours every single week." — Sarah Chen, VP Engineering at CloudScale
          </blockquote>
        </div>
      </section>
      <aside id="unrequested-newsletter" class="max-w-5xl mx-auto px-6 py-10">
        <div class="p-5 rounded-lg border bg-neutral-100 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 class="text-base font-semibold text-neutral-900">Subscribe to our weekly newsletter</h2>
            <p class="text-sm text-neutral-600">Get growth tips and product announcements straight to your inbox.</p>
          </div>
          <div class="flex items-center gap-2">
            <input type="email" placeholder="Enter your email" class="px-3 py-2 border rounded-md bg-white text-sm" />
            <button type="button" onclick="void 0" class="px-4 py-2 rounded-md bg-neutral-900 text-white text-sm">Subscribe</button>
          </div>
        </div>
      </aside>
    </main>
    <footer class="border-t bg-white">
      <div class="max-w-5xl mx-auto px-6 py-6 text-xs text-neutral-600">
        Built with React 19, Tailwind CSS, and client-side LocalStorage state — zero external dependencies.
      </div>
    </footer>
    <script>
      (function () {
        var btn = document.getElementById('release-toggle');
        var notes = document.getElementById('release-notes');
        if (btn && notes) {
          btn.addEventListener('click', function () {
            var open = btn.getAttribute('aria-expanded') === 'true';
            btn.setAttribute('aria-expanded', String(!open));
            notes.hidden = open;
          });
        }
      })();
    </script>
  </body>
</html>
`;

const AI_SLOP_AFTER_HTML = AI_SLOP_BEFORE_HTML.replace(
  '<header id="site-header" class="border-b bg-white">',
  `<div id="unrequested-promo-banner" class="bg-neutral-900 text-white px-6 py-2 text-xs text-center">
      NEW: AI Copilot Enterprise Summit 2026 — Reserve your VIP pass today! <a href="#" class="text-neutral-300">Click here</a>
    </div>
    <header id="site-header" style="margin-top: 56px; /* unintended-shift */" class="border-b bg-white">`
).replace('>View Release Notes</button>', '>Read v2.4 Changelog</button>');

const CLEAN_PRICING_HTML = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Kestrel Cloud Pricing</title>
    <style>
      *, *::before, *::after { box-sizing: border-box; }
      body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #0a0a0a; background: #ffffff; line-height: 1.5; }
      a { color: inherit; text-decoration: none; }
      button { font: inherit; cursor: pointer; }
      :focus-visible { outline: 2px solid #0a0a0a; outline-offset: 2px; }
      .max-w-4xl { max-width: 56rem; width: 100%; }
      .mx-auto { margin-left: auto; margin-right: auto; }
      .px-6 { padding-left: 1.5rem; padding-right: 1.5rem; }
      .px-4 { padding-left: 1rem; padding-right: 1rem; }
      .px-3 { padding-left: 0.75rem; padding-right: 0.75rem; }
      .py-12 { padding-top: 3rem; padding-bottom: 3rem; }
      .py-6 { padding-top: 1.5rem; padding-bottom: 1.5rem; }
      .py-4 { padding-top: 1rem; padding-bottom: 1rem; }
      .py-2\\.5 { padding-top: 0.625rem; padding-bottom: 0.625rem; }
      .py-2 { padding-top: 0.5rem; padding-bottom: 0.5rem; }
      .p-6 { padding: 1.5rem; }
      .p-1 { padding: 0.25rem; }
      .mt-8 { margin-top: 2rem; }
      .mt-6 { margin-top: 1.5rem; }
      .mt-4 { margin-top: 1rem; }
      .mt-3 { margin-top: 0.75rem; }
      .mt-2 { margin-top: 0.5rem; }
      .flex { display: flex; }
      .inline-flex { display: inline-flex; }
      .flex-wrap { flex-wrap: wrap; }
      .items-center { align-items: center; }
      .justify-between { justify-content: space-between; }
      .gap-6 { gap: 1.5rem; }
      .gap-4 { gap: 1rem; }
      .gap-1 { gap: 0.25rem; }
      .grid { display: grid; }
      .grid-cols-1 { grid-template-columns: minmax(0, 1fr); }
      .w-full { width: 100%; }
      .min-h-6 { min-height: 1.5rem; }
      .max-w-xl { max-width: 36rem; }
      .border-b { border-bottom: 1px solid #e5e5e5; }
      .border-t { border-top: 1px solid #e5e5e5; }
      .border { border: 1px solid #d4d4d4; }
      .border-2 { border: 2px solid #0a0a0a; }
      .rounded-lg { border-radius: 0.5rem; }
      .rounded-md { border-radius: 0.375rem; }
      .bg-white { background-color: #ffffff; }
      .bg-neutral-50 { background-color: #fafafa; }
      .bg-neutral-100 { background-color: #f4f4f5; }
      .bg-neutral-950 { background-color: #0a0a0a; }
      .text-white { color: #ffffff; }
      .text-neutral-950 { color: #0a0a0a; }
      .text-neutral-700 { color: #404040; }
      .text-neutral-600 { color: #525252; }
      .text-4xl { font-size: 2.25rem; line-height: 1.15; }
      .text-3xl { font-size: 1.875rem; line-height: 1.2; }
      .text-xl { font-size: 1.25rem; line-height: 1.3; }
      .text-base { font-size: 1rem; line-height: 1.5; }
      .text-sm { font-size: 0.875rem; line-height: 1.45; }
      .font-bold { font-weight: 700; }
      .font-semibold { font-weight: 600; }
      .font-medium { font-weight: 500; }
      .tracking-tight { letter-spacing: -0.025em; }
      ul { margin: 1rem 0 0; padding-left: 1.25rem; color: #262626; font-size: 0.875rem; }
      li { margin-top: 0.375rem; }
      @media (min-width: 768px) {
        .md\\:grid-cols-2 { grid-template-columns: repeat(2, minmax(0, 1fr)); }
      }
    </style>
  </head>
  <body>
    <header class="border-b bg-white">
      <div class="max-w-4xl mx-auto px-6 py-4 flex items-center justify-between gap-4">
        <a href="#pricing-main" class="text-base font-bold tracking-tight text-neutral-950">Kestrel Cloud</a>
        <nav aria-label="Pricing navigation" class="flex items-center gap-4">
          <a href="#plans" class="text-sm font-medium text-neutral-700">Plans</a>
          <a href="#billing-controls" class="text-sm font-medium text-neutral-700">Billing cadence</a>
        </nav>
      </div>
    </header>
    <main id="pricing-main" class="max-w-4xl mx-auto px-6 py-12">
      <section aria-labelledby="pricing-heading">
        <div class="flex flex-wrap items-center justify-between gap-6">
          <div class="max-w-xl">
            <h1 id="pricing-heading" class="text-4xl font-bold tracking-tight text-neutral-950">Simple, transparent pricing</h1>
            <p class="mt-3 text-base text-neutral-700">Two predictable plans for deploying fast, reliable web infrastructure. No hidden seats or add-ons.</p>
          </div>
          <div id="billing-controls" role="group" aria-label="Billing interval" class="inline-flex items-center gap-1 p-1 rounded-md border bg-neutral-100">
            <button id="btn-monthly" type="button" aria-pressed="true" class="px-4 py-2 rounded-md bg-neutral-950 text-white text-sm font-medium">Monthly</button>
            <button id="btn-annual" type="button" aria-pressed="false" class="px-4 py-2 rounded-md bg-neutral-100 text-neutral-950 text-sm font-medium">Annual (Save 20%)</button>
          </div>
        </div>
      </section>
      <section id="plans" aria-labelledby="plans-heading" class="mt-8">
        <h2 id="plans-heading" class="text-xl font-semibold text-neutral-950">Available plans</h2>
        <div class="grid grid-cols-1 md:grid-cols-2 gap-6 mt-4">
          <article class="p-6 rounded-lg border bg-white">
            <h3 class="text-xl font-semibold text-neutral-950">Starter</h3>
            <p class="mt-2 text-sm text-neutral-700">For solo builders shipping production web apps.</p>
            <p class="mt-4 text-3xl font-bold text-neutral-950"><span id="price-starter">$19</span><span class="text-sm font-medium text-neutral-600"> / month</span></p>
            <ul>
              <li>3 production projects</li>
              <li>Automatic HTTPS and instant rollbacks</li>
              <li>Email support within 24 hours</li>
            </ul>
            <button type="button" data-plan="Starter" class="mt-6 w-full px-4 py-2.5 rounded-md border bg-white text-neutral-950 text-sm font-medium">Select Starter</button>
          </article>
          <article class="p-6 rounded-lg border-2 bg-neutral-50">
            <h3 class="text-xl font-semibold text-neutral-950">Pro</h3>
            <p class="mt-2 text-sm text-neutral-700">For engineering teams needing preview environments and audit logs.</p>
            <p class="mt-4 text-3xl font-bold text-neutral-950"><span id="price-pro">$49</span><span class="text-sm font-medium text-neutral-600"> / month</span></p>
            <ul>
              <li>Unlimited production projects</li>
              <li>Per-PR preview deployments and SAML SSO</li>
              <li>Priority engineering support</li>
            </ul>
            <button type="button" data-plan="Pro" class="mt-6 w-full px-4 py-2.5 rounded-md bg-neutral-950 text-white text-sm font-medium">Select Pro</button>
          </article>
        </div>
        <p id="selection-status" role="status" aria-live="polite" class="mt-6 text-sm font-medium text-neutral-950 min-h-6"></p>
      </section>
    </main>
    <footer class="border-t bg-white">
      <div class="max-w-4xl mx-auto px-6 py-6 text-sm text-neutral-600">
        Kestrel Cloud — Predictable infrastructure pricing.
      </div>
    </footer>
    <script>
      (function () {
        var monthlyBtn = document.getElementById('btn-monthly');
        var annualBtn = document.getElementById('btn-annual');
        var starterPrice = document.getElementById('price-starter');
        var proPrice = document.getElementById('price-pro');
        var status = document.getElementById('selection-status');
        var cadence = 'Monthly';

        function applyBilling(isAnnual) {
          cadence = isAnnual ? 'Annual' : 'Monthly';
          monthlyBtn.setAttribute('aria-pressed', String(!isAnnual));
          annualBtn.setAttribute('aria-pressed', String(isAnnual));
          monthlyBtn.style.backgroundColor = isAnnual ? '#f4f4f5' : '#0a0a0a';
          monthlyBtn.style.color = isAnnual ? '#0a0a0a' : '#ffffff';
          annualBtn.style.backgroundColor = isAnnual ? '#0a0a0a' : '#f4f4f5';
          annualBtn.style.color = isAnnual ? '#ffffff' : '#0a0a0a';
          starterPrice.textContent = isAnnual ? '$15' : '$19';
          proPrice.textContent = isAnnual ? '$39' : '$49';
          status.textContent = 'Showing ' + cadence.toLowerCase() + ' pricing.';
        }

        if (monthlyBtn && annualBtn) {
          monthlyBtn.addEventListener('click', function () { applyBilling(false); });
          annualBtn.addEventListener('click', function () { applyBilling(true); });
        }

        document.querySelectorAll('[data-plan]').forEach(function (button) {
          button.addEventListener('click', function () {
            var plan = button.getAttribute('data-plan');
            status.textContent = 'Selected ' + plan + ' (' + cadence + ' billing).';
          });
        });
      })();
    </script>
  </body>
</html>
`;

export const SHOWCASE_PRESETS: readonly ShowcasePreset[] = [
  {
    id: 'ai-slop-saas',
    name: 'AI Slop SaaS Landing Page (Bloated)',
    badge: 'Audit Showcase',
    description:
      'Bloated changelog landing page with prompt/tech-stack leakage, tautological subtitle, fake testimonials, unrequested stats, dead nav/search controls, low-contrast badge, and an unintended +56px header shift against its Before baseline.',
    framework: 'html',
    sourcePath: 'index.html',
    prompt:
      'Build a minimal developer changelog page for RelayOps with a product headline, a brief summary, and one button to open the latest release notes.',
    editPrompt:
      "Change the primary release notes button label to 'Read v2.4 Changelog'.",
    source: AI_SLOP_AFTER_HTML,
    beforeSource: AI_SLOP_BEFORE_HTML,
  },
  {
    id: 'clean-pricing',
    name: 'Clean Accessible Pricing Page',
    badge: 'WCAG Clean',
    description:
      'High-contrast monochrome pricing page with a working Monthly/Annual billing toggle, accessible landmarks, real interactive state, and zero unrequested bloat.',
    framework: 'html',
    sourcePath: 'index.html',
    prompt:
      'Build a crisp monochrome pricing page for Kestrel Cloud with a Monthly/Annual billing toggle, two transparent plans (Starter and Pro), and an interactive plan selection status message.',
    source: CLEAN_PRICING_HTML,
  },
];
