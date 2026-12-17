# Prodivix

[![MIT License](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![Version](https://img.shields.io/badge/version-0.2.0--alpha-orange.svg)

Language: English | [简体中文](README.zh-CN.md)

Prodivix v2 is an open-source, **code-first AI website builder and hybrid evaluation studio**. It combines direct React/TSX + Tailwind & HTML generation with progressive lossless Code → PIR inspection/patching and a Playwright + VLM evaluator built to catch the real-world failure modes of AI-generated websites.

> **Looking for Prodivix v1?** The Summer 2026 v1 release (G0–G4 Canonical Workspace VFS, Go backend, NodeGraph/Animation editors, and Plugin platform) is archived intact at branch and tag [`archive/v1-summer-2026`](../../tree/archive/v1-summer-2026).

## Why Prodivix v2?

Modern AI coding models are great at writing standard React/TSX, Tailwind CSS, and HTML—and terrible at working inside locked-in proprietary JSON schemas or multi-step pre-approval bureaucracies. At the same time, AI-generated sites routinely fail in three predictable ways: broken accessibility, bloated unrequested "AI slop" (fake testimonials, dead `href="#"` controls, gratuitous badges), and unintended layout shifts when users ask for a small targeted edit.

Prodivix v2 solves this with three focused layers:

### 1. Code-First AI Generation with Snapshot Rollback (`@prodivix/ai`)

- Generates and edits **standard React/TSX + Tailwind CSS or standalone HTML** directly—no rigid pre-approval bureaucracy.
- Safety comes from **sandboxed preview execution** and **immutable `SnapshotHistory` rollback** (instant undo, redo, and jump-to-snapshot).
- Thin, zero-bloat native `fetch` multimodal LLM adapters for **OpenAI**, **Anthropic**, **Gemini**, **OpenAI-compatible** endpoints, and a deterministic **Mock** provider.
- Keeps generation and editing prompts lean and unconstrained, applying concrete post-hoc evaluation findings via `refineWebsiteFromEval`.

### 2. Progressive Lossless Code → PIR (`@prodivix/code-pir`)

- Progressively lifts arbitrary real-world React/TSX (hooks, TypeScript types, `.map()`, ternaries, `cond && <JSX />`, custom components, inline SVGs) and HTML into a lightweight semantic PIR—**never fail-closed** on real code.
- Represents dynamic expressions as explicit `code-island` nodes while recursively lifting inner JSX templates and detecting suspected no-op handlers (`() => {}`, `console.log`, bare `preventDefault()`).
- Injects `data-pir-id` attributes (`instrumentSourceWithPirIds`) and hydrates the PIR with live Chromium bounding boxes (`hydratePirWithDom`).
- Supports **surgical span-based source patching** (`update-text`, `update-className`, `update-prop`, `delete-node`) that preserves surrounding imports, hooks, comments, and formatting, plus compact LLM outlines (`serializePirForLlm`).

### 3. Hybrid Browser + LLM Website Evaluation (`@prodivix/web-eval`)

Runs real Chromium probes via Playwright (on URLs, standalone HTML, static folders, or on-the-fly `esbuild`-bundled React/TSX) combined with multimodal VLM judges and a **100% offline deterministic heuristic fallback**:

- **WCAG 2.1 / 2.2 Accessibility**: offline `axe-core` audit + real `Tab` keyboard navigation checks (focus visibility, focus traps, heading level skips, `<24x24px` touch targets) + VLM semantic checks (generic `alt`, vague link copy, reading order, contrast over media).
- **Unrequested Element / AI Slop & Meta-Copy Leakage**: numbered **Set-of-Mark (SoM)** screenshots (including eyebrow/subtitle/footer copy blocks) + **Dead/Fake UI click probing** + end-user LLM intent alignment classifying `required`, `necessary-support`, `unrequested-bloat`, `fake-or-dead`, and `meta-copy` (`prompt-leakage`, `tech-stack-leakage`, `tautological-subtitle`, `self-narration`), scored by element count, viewport pixel area, dead control ratio, and meta-copy area.
- **Layout Expectation, Edit Locality & Agentic Browser UX (`--agentic`)**: visual hierarchy review, desktop (`1440×900`) vs mobile (`375×812`) responsive checks, click-triggered sibling `interactionJumps`, **Edit Locality** before/after bounding-box caliper diffs (`dx/dy/dw/dh`) + VLM judgment, and an optional `Expect → Act → Observe → Judge` agentic walkthrough with live ARIA state telemetry.
- **External UX Rubric Packs & Custom Chromium**: pass `--rubric-dir` (`loadRubricPack`) to supply Markdown UX criteria/anti-pattern examples as optional VLM references and `--chromium-path` to select a custom browser binary.
- **Stdio MCP Server (`prodivix mcp`)**: expose `prodivix_eval_website`, `prodivix_lift_code_to_pir`, `prodivix_patch_pir_source`, and `prodivix_load_rubric_pack` over standard JSON-RPC 2.0 stdio to external coding agents.
- Produces self-contained monochrome HTML reports (`renderHtmlReport`) and structured `repairIssues` that feed straight back into `@prodivix/ai`.

## Repository Layout

```text
.
├── apps/
│   ├── cli/               # CLI runner (generate, lift, eval, refine)
│   └── web/               # Browser studio UI (preview, PIR inspector, eval report, rollback)
├── packages/
│   ├── shared/            # Zero-dep canonical & safety primitives, shared component types
│   ├── themes/            # Monochrome theme manifests and CSS variable projections
│   ├── ui/                # Shared React UI component library (SCSS)
│   ├── code-pir/          # Progressive lossless Code -> PIR lifter, patcher, serializer
│   ├── ai/                # Multimodal LLM client, website agent, SnapshotHistory
│   └── web-eval/          # Hybrid Playwright + VLM website evaluator & HTML report renderer
├── docs/
│   └── architecture.md    # Detailed v2 architecture diagrams & package ownership
└── package.json
```

## Getting Started

### Requirements

- Node.js 22 or newer
- pnpm 11.9.0 (Corepack recommended)
- Git

### Install

```bash
git clone https://github.com/Mdr-Tutorials/prodivix.git
cd prodivix
pnpm install
pnpm exec playwright install chromium
```

### Configure Optional LLM Provider

Copy `.env.example` to `.env.local` and set any supported provider key (`OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `GEMINI_API_KEY`, or `PRODIVIX_LLM_*`). Without an API key, `@prodivix/web-eval` runs its full Playwright browser probe + deterministic heuristic evaluation offline.

### Common Commands

| Command             | Description                                                                                                                                            |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `pnpm dev`          | Run workspace dev tasks via Turbo                                                                                                                      |
| `pnpm dev:web`      | Start the browser studio (`apps/web`)                                                                                                                  |
| `pnpm dev:cli`      | Run the CLI in development mode                                                                                                                        |
| `pnpm build`        | Build all packages and apps via Turbo                                                                                                                  |
| `pnpm lint`         | Run ESLint across the repository                                                                                                                       |
| `pnpm typecheck`    | Run TypeScript checks across workspaces                                                                                                                |
| `pnpm test`         | Run all unit and Playwright integration tests                                                                                                          |
| `pnpm format`       | Format code and docs with Prettier                                                                                                                     |
| `pnpm cli --help`   | Run the built Prodivix CLI (`eval`, `lift`, `generate`, `mcp`)                                                                                         |
| `pnpm eval --help`  | Run the website evaluator (`--out`, `--json-out`, `--markdown-out`, `--min-score`, `--fail-on-blank`, `--agentic`, `--rubric-dir`, `--heuristic-only`) |
| `pnpm cli mcp`      | Start the stdio MCP server for external coding agents                                                                                                  |
| `pnpm storybook:ui` | Launch `@prodivix/ui` Storybook                                                                                                                        |

### GitHub Actions & PR Quality Gate

Prodivix ships a reusable composite GitHub Action at [`.github/actions/web-eval/action.yml`](.github/actions/web-eval/action.yml) and a dogfooded PR workflow at [`.github/workflows/web-eval-pr.yml`](.github/workflows/web-eval-pr.yml). On every pull request, it writes standalone HTML, lean JSON (`--json-out`), and GitHub-Flavored Markdown (`--markdown-out`) reports, appends the summary to `$GITHUB_STEP_SUMMARY`, uploads the report artifact, updates a single sticky PR comment (`<!-- prodivix-web-eval-report -->`), and enforces `--min-score` / `--fail-on-blank` gates after artifacts are published.

```yaml
name: Web Eval PR Gate

on:
  pull_request:

permissions:
  contents: read
  pull-requests: write
  id-token: write # Ready for native GitHub OIDC when auditing protected preview URLs

jobs:
  eval:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v6
      - uses: actions/checkout@v6
        with:
          repository: Mdr-Tutorials/prodivix
          path: .prodivix
      - uses: pnpm/action-setup@v6
        with:
          version: 11
      - uses: actions/setup-node@v6
        with:
          node-version: 22
      - run: pnpm --dir .prodivix install --frozen-lockfile && pnpm --dir .prodivix --filter @prodivix/cli... build && pnpm --dir .prodivix exec playwright install --with-deps chromium
      - uses: ./.prodivix/.github/actions/web-eval
        env:
          # Optional LLM secrets; omit (or run on forks) to evaluate with offline heuristic probes.
          OPENAI_API_KEY: ${{ secrets.OPENAI_API_KEY }}
          ANTHROPIC_API_KEY: ${{ secrets.ANTHROPIC_API_KEY }}
          GEMINI_API_KEY: ${{ secrets.GEMINI_API_KEY }}
        with:
          target: ./dist # Or a deployed preview URL authenticated via OIDC
          prompt: 'Describe the intended user-facing site experience'
          min-score: '80'
          fail-on-blank: 'true'
          prodivix-path: .prodivix
```

## Architecture & Documentation

- [`docs/architecture.md`](docs/architecture.md) — End-to-end architecture diagrams, subsystem design, dependency DAG, and invariants
- [`AGENTS.md`](AGENTS.md) — Shared cross-agent rules and architecture invariants
- [`CLAUDE.md`](CLAUDE.md) — Claude Code repository workflow notes
- [`CONTRIBUTING.md`](CONTRIBUTING.md) — Contribution notes

## License

Prodivix is released under the [MIT License](LICENSE).
