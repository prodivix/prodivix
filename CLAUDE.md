# CLAUDE.md

This file provides Claude Code-specific guidance for working in this repository.

**Primary rule source:** read [`AGENTS.md`](AGENTS.md) first for cross-agent rules and invariants, and [`docs/architecture.md`](docs/architecture.md) for the Prodivix v2 architecture diagram and package ownership.

> **v1 Archive:** Prodivix v1 (Summer 2026 G0–G4 Canonical Workspace VFS, Go backend, NodeGraph/Animation editors, and Plugin platform) is archived at git branch and tag `archive/v1-summer-2026`.

## Claude Operating Rules

1. Follow `AGENTS.md` for architecture, determinism, safety, and coding policy.
2. At the start of a new coding session, run `git fetch` and check whether the current branch is behind its remote before editing. Integrate remote changes non-destructively if needed.
3. Use UTF-8 for reading and writing documentation. Match target language conventions: `README.md` is English, `README.zh-CN.md` is Simplified Chinese.
4. Prefer `git ls-files`, `git diff --name-only`, and `git grep` for repository discovery. Avoid broad recursive scans that enter `node_modules` or `dist`.
5. Do not commit or push unless explicitly asked. When asked without a branch strategy, sync and push `main` directly; do not create a feature branch or pull request unless requested.
6. Never manually edit `pnpm-lock.yaml`; let `pnpm` generate lockfile updates.

## Project Summary (Prodivix v2)

Prodivix v2 is a code-first AI website builder and hybrid evaluation studio:

```text
Prompt / Edit Instruction
    -> @prodivix/ai (Code-First Website Agent + Immutable SnapshotHistory)
    -> Standard React/TSX + Tailwind or HTML
    -> @prodivix/code-pir (Progressive Lossless Code -> PIR + Surgical Span Patching)
    -> @prodivix/web-eval (Playwright WCAG / SoM / Dead-UI / Edit-Locality Diff + Hybrid VLM Judges)
    -> Standalone HTML Report + Eval-Guided Refinement or Instant Rollback
```

- **Code-first, zero pre-approval bureaucracy**: AI edits standard React/TSX + Tailwind or HTML directly; sandboxed preview execution and immutable `SnapshotHistory` rollback provide safety without multi-step approval gates.
- **Progressive lossless Code -> PIR (`@prodivix/code-pir`)**: Lifts arbitrary real-world React/TSX (hooks, `.map()`, conditionals, custom components) and HTML into a semantic PIR with `code-island` preservation, `data-pir-id` DOM hydration, surgical source span patching, and compact LLM outlines.
- **Hybrid Browser + LLM Evaluation (`@prodivix/web-eval`)**: Evaluates WCAG 2.1/2.2 (offline `axe-core` + real Tab keyboard audit + VLM semantics), Unrequested Element / AI Slop rate (SoM screenshots + Dead/Fake UI click probing + LLM intent alignment by element count and pixel area), and Layout/Positional Expectation Violations (mental model, responsive, click interaction jumps, and Edit Locality before/after bbox diffs + VLM). Falls back cleanly to deterministic offline heuristics when no LLM key is configured.

## Repository Map

- `packages/shared` — Zero-dependency cross-cutting primitives (`@prodivix/shared/canonical`, `@prodivix/shared/safety`, `iconPolicy`, `PdxComponent`).
- `packages/themes` — Monochrome product-theme manifests and CSS variable / font-stack projections.
- `packages/ui` — Shared React UI component library authored in SCSS.
- `packages/code-pir` — Progressive lossless React/TSX + HTML lifter, Tailwind tokenizer, `data-pir-id` instrumentation, DOM hydration, surgical source patching, and LLM serializer.
- `packages/ai` — Thin native `fetch` multimodal LLM client (`openai`, `anthropic`, `gemini`, `openai-compatible`, `mock`), code-first website generator/editor/refiner, and `SnapshotHistory`.
- `packages/web-eval` — Ephemeral preview server, Playwright WCAG/SoM/Dead-UI/spatial-diff probes, multimodal VLM + heuristic judges, and standalone HTML report renderer.
- `apps/cli` — CLI entrypoint (`prodivix`) for generating, lifting, evaluating (`prodivix eval`), and refining websites.
- `apps/web` — Browser studio UI for code-first generation, live preview, PIR inspection, surgical edits, snapshot rollback, and evaluation reports.

## Common Commands

### Development

```bash
pnpm dev
pnpm dev:web
pnpm dev:cli
pnpm storybook:ui
```

### Build, Quality, and CLI

```bash
pnpm lint
pnpm typecheck
pnpm build
pnpm build:web
pnpm build:cli
pnpm test
pnpm format
pnpm format:check
pnpm cli --help
pnpm eval --help
```

### Targeted Package Checks

```bash
pnpm --filter @prodivix/code-pir test
pnpm --filter @prodivix/ai test
pnpm --filter @prodivix/web-eval test
pnpm --filter @prodivix/web test
```

## Frontend & Coding Conventions

- Strict TypeScript: zero `any`.
- Outside presentation surfaces (`apps/web`, `packages/ui`, and test files), ESLint forbids `localeCompare`, `toLocale*`, and `Intl.Collator`; use `compareUnicodeCodePoints` and `canonicalJsonText` from `@prodivix/shared/canonical`.
- Guard dynamic object key assignments with `isUnsafeObjectKey` / `isPlainObject` from `@prodivix/shared/safety`.
- Use `@/...` imports inside packages where configured.
- `@prodivix/ui` styles use SCSS; product app styles use Tailwind CSS 4 with custom-property shorthand (e.g., `text-(--text-primary)`, `bg-(--bg-raised)`) and the monochrome-ui aesthetic.
- Add doc comments only before core methods/components when clarifying call chains or invariants.

## Testing Policy

Avoid coupled tests that depend on DOM hierarchy, internal CSS class names, exact tag structure, `querySelector`, `closest`, `parentElement`, or brittle snapshots. Test user-visible behavior, public APIs, state outcomes, and stable semantics.
