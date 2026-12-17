# @prodivix/web (Prodivix Studio v2)

Code-first AI Website Generation, Progressive Lossless Code -> PIR Visual Inspection, and Hybrid Browser + LLM Website Evaluation Studio built with React 19, Tailwind CSS 4, `@prodivix/ui`, and `@prodivix/themes`.

## Architecture

- **Browser Workspace (`src/`)**: Sleek monochrome IDE shell with AI prompt + immutable snapshot rollback history, live instrumented preview iframe with click-to-select PIR inspection, Set-of-Mark & spatial diff screenshot viewer, editable code view, PIR tree + visual attribute patcher, and hybrid Web Eval audit panel with 1-click bloat pruning and AI repair.
- **Local Studio API Middleware (`server/studioApiPlugin.ts`)**: Vite dev/preview middleware bridging the browser UI to the Node-side engines without bloating the client bundle:
  - `GET /api/status` — detects server-side LLM env provider/model (never returns API keys)
  - `POST /api/lift` — `@prodivix/code-pir` progressive lifting + `data-pir-id` instrumentation + LLM outline
  - `POST /api/patch` — surgical UTF-16 span source patching + refreshed PIR
  - `POST /api/eval` — real Playwright Chromium + `axe-core` + keyboard + SoM + Dead UI + spatial edit-locality evaluation via `@prodivix/web-eval`
  - `POST /api/generate` / `POST /api/edit` / `POST /api/refine` — code-first generation, localized editing, and evaluation-driven repair via `@prodivix/ai` (with built-in deterministic demo fallback when no API key is configured)

## Commands

```bash
pnpm dev:web
pnpm build:web
pnpm --filter @prodivix/web test
pnpm --filter @prodivix/web typecheck
pnpm --filter @prodivix/web lint
```
