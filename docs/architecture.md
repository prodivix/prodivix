# Prodivix v2 Architecture

Prodivix v2 is a lean, code-first AI website builder and hybrid evaluation studio built around three core ideas:

1. **Code-first authoring with instant rollback** — AI generates and edits standard React/TSX + Tailwind CSS or standalone HTML directly, without rigid pre-approval bureaucracy. Safety comes from sandboxed preview execution and immutable snapshot rollback rather than blocking every edit behind multi-step approval gates.
2. **Progressive lossless Code -> PIR (`@prodivix/code-pir`)** — Arbitrary real-world React/TSX and HTML is progressively lifted into a lightweight, rebuildable Prodivix Intermediate Representation (PIR) with exact source spans, `code-island` preservation, `data-pir-id` DOM hydration, surgical source patching, and compact LLM outlines.
3. **Hybrid Browser + LLM Website Evaluation (`@prodivix/web-eval`)** — Real Chromium/Playwright probes gather hard runtime facts (WCAG, keyboard focus, Set-of-Mark geometry, dead/fake interactive controls, before/after bounding-box diffs), and multimodal VLM/LLM judges (with a deterministic offline heuristic fallback) evaluate intent alignment, AI slop, and layout expectation violations.

> **v1 Archive:** Prodivix v1 (Summer 2026 G0–G4 Canonical Workspace VFS, Go backend, NodeGraph/Animation editors, and Plugin platform) is preserved intact at git branch and tag `archive/v1-summer-2026`.

## End-to-End Flow

```mermaid
flowchart TD
    Prompt["User Prompt / Edit Instruction"] --> Agent["@prodivix/ai<br/>Code-First Website Agent"]
    Agent --> Snapshots["SnapshotHistory<br/>Immutable Undo / Redo / Rollback"]
    Agent --> Source["Standard Source Code<br/>React/TSX + Tailwind or HTML"]

    Source --> Lifter["@prodivix/code-pir<br/>Progressive Lossless Lifter"]
    Lifter --> PirDoc["PirDocument<br/>Elements / Components / Code Islands + Exact Spans"]
    Lifter --> Instrument["data-pir-id Instrumentation"]

    Instrument --> Server["@prodivix/web-eval<br/>Ephemeral Preview Server (esbuild / HTTP)"]
    Server --> Browser["Playwright Chromium Probes<br/>Desktop 1440x900 + Mobile 375x812"]

    Browser --> WcagProbe["WCAG Probe<br/>Offline axe-core + Tab Keyboard + Touch Targets"]
    Browser --> SomProbe["SoM + Dead/Fake UI Probe<br/>Numbered Overlay + Click Mutation & Shift Check"]
    Browser --> DiffProbe["Spatial & Edit-Locality Diff<br/>Before/After BBox Delta (dx, dy, dw, dh)"]

    PirDoc --> Hydrate["DOM Hydration + Compact LLM Outline"]
    Browser --> Hydrate

    WcagProbe & SomProbe & DiffProbe & Hydrate --> Judges["Hybrid Judges<br/>Multimodal VLM/LLM + Offline Heuristic Fallback"]
    Judges --> Report["WebEvalReport + Standalone HTML Report"]
    Report -->|"repairIssues"| Refine["@prodivix/ai<br/>refineWebsiteFromEval"]
    Report -->|"surgical span patch"| Patch["@prodivix/code-pir<br/>applyPirPatchesToSource"]
    Refine --> Source
    Patch --> Source
```

## Core Subsystems

### 1. Code-First AI Generation & Snapshot Safety (`@prodivix/ai`)

- **Native multimodal LLM client**: Thin `fetch`-based adapters for OpenAI, Anthropic, Gemini, generic OpenAI-compatible endpoints, and a deterministic `Mock` adapter for offline tests and demos. API keys are read from environment variables (`PRODIVIX_LLM_*`, `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `GEMINI_API_KEY`) and redacted from error diagnostics.
- **Code-first website agent**:
  - `generateWebsite` & `editWebsite`: intentionally keep prompts lean and unconstrained (avoiding brittle pre-emptive negative-constraint laundry lists) so models produce clean, runnable React/TSX + Tailwind or HTML and preserve untouched sections on targeted edits.
  - `refineWebsiteFromEval`: applies post-hoc feedback from `@prodivix/web-eval` — consuming structured `EvalIssueForRepair[]` (`wcag`, `bloat` including `meta-copy`, `layout`, `runtime`) plus optional PIR outlines and line hints to make targeted repairs.
- **Snapshot rollback safety**: `SnapshotHistory` stores deep-cloned immutable snapshots for every generation, manual edit, and eval-guided refinement, giving users instant undo, redo, and arbitrary rollback without pre-execution approval friction.

### 2. Progressive Lossless Code -> PIR (`@prodivix/code-pir`)

Real-world AI-generated React/TSX uses hooks, TypeScript types, `.map()` loops, ternaries, conditional rendering (`cond && <JSX />`), inline SVGs, and custom components. `@prodivix/code-pir` is designed to **never fail-closed** on valid real-world code:

- **Progressive lifting**: HTML tags lift to `element` nodes, PascalCase/member JSX tags lift to `component` nodes, and dynamic expressions (`.map()`, ternaries, logical `&&`, fragments) lift to `code-island` nodes whose inner JSX templates are recursively lifted.
- **Static signal extraction**: Captures exact UTF-16 `SourceSpan`s (including `textSpan` and `classNameSpan`), semantic roles (`header`, `nav`, `cta`, `card`, `badge`, etc.), categorized Tailwind tokens (`layout`, `spacing`, `sizing`, `typography`, `colors`, `effects`, `other`), literal props, dynamic prop names, and suspected no-op event handlers (`() => {}`, `() => console.log(...)`, bare `preventDefault()`).
- **Runtime correlation**: `instrumentSourceWithPirIds` injects `data-pir-id` attributes onto lifted elements without breaking TSX/HTML syntax; `hydratePirWithDom` attaches live browser bounding boxes (`bbox`), visibility, and accessible names back onto the PIR graph.
- **Surgical source patching**: `applyPirPatchToSource` / `applyPirPatchesToSource` perform span-exact edits (`update-text`, `update-className`, `update-prop`, `delete-node`) while leaving imports, hooks, comments, and surrounding formatting untouched.
- **LLM outline serialization**: `serializePirForLlm` emits a compact, indented semantic outline with node IDs, tags, line spans, hydrated geometry, and `[NOOP]` markers for evaluator and refinement prompts.

### 3. Hybrid Browser + LLM Website Evaluation (`@prodivix/web-eval`)

`@prodivix/web-eval` evaluates URLs, standalone HTML, static directories, and React/TSX files (bundled on the fly with `esbuild` over an ephemeral loopback HTTP server) across three real-world failure axes:

1. **WCAG 2.1 / 2.2 Accessibility**:
   - Injects `axe-core` directly from local `node_modules` (100% offline, zero CDN dependency) and runs `wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa`, and `wcag22aa` rules.
   - Runs real keyboard `Tab` traversal to verify focus visibility ratios, detect keyboard focus traps, catch skipped heading levels, and flag undersized WCAG 2.2 touch targets (`<24x24px`).
   - Layers VLM semantic checks (generic `alt` text, vague link labels like "Click here", reading-order mismatch, and contrast over images/gradients) on top of deterministic checks.
2. **Unrequested Element / AI Slop & Meta-Copy Leakage**:
   - Captures clean and numbered **Set-of-Mark (SoM)** screenshots (`M1`, `M2`, ...) covering sections, interactive controls, media, and visible copy blocks (`eyebrow`, `subtitle`, `footer-meta`, `badge-copy` with `associatedHeading`) linked back to `pirNodeId`s.
   - Runs a **Dead / Fake UI Probe**: detects dead anchors (`href="#"`, empty `href`, `javascript:void(0)`) and safely clicks interactive controls while observing DOM mutations, URL/hash transitions, `aria-*` updates, and dialog/focus changes.
   - Adopts an **end-user critic perspective** to classify regions and copy as `required`, `necessary-support`, `unrequested-bloat`, `fake-or-dead`, or `meta-copy` (`prompt-leakage`, `tech-stack-leakage`, `tautological-subtitle`, `self-narration`), scoring **bloat element ratio**, **bloat viewport pixel area ratio**, **dead control ratio**, and **meta-copy count & area ratio**.
3. **Layout, Positional Expectation & Agentic Browser UX Walkthrough**:
   - Checks visual hierarchy and spatial mental models, desktop (`1440x900`) vs mobile (`375x812`) responsive regressions (horizontal overflow, overlaps, buried primary actions), and click-induced sibling `interactionJumps`.
   - In edit mode (`beforeTarget` + `editPrompt`), computes **Edit Locality** before/after bounding-box diffs (`dx`, `dy`, `dw`, `dh`), renders an annotated diff overlay screenshot, and treats geometric deltas as auxiliary physical caliper telemetry alongside VLM regression judgment.
   - Optional **Agentic Browser UX Walkthrough (`--agentic` / `runAgenticProbe`)**: runs an `Expect -> Act -> Observe -> Judge` loop in Playwright with live ARIA state enrichment (`aria-expanded`, `aria-selected`, `aria-checked`, `aria-pressed`, `disabled`, input value previews), committing to an `expectedOutcome` before acting so hindsight bias cannot hide deceptive toggles, dead controls, or unexpected element jumps.
4. **Optional External UX Rubric Packs & Custom Browser Binary**:
   - `loadRubricPack(dirPath)` (`--rubric-dir`) loads Markdown criteria (`points/*.md`) and anti-pattern examples (`examples/*.md`) as bounded few-shot reference material for VLM judges without hardcoding brittle rules.
   - `chromiumExecutablePath` (`--chromium-path`) lets CLI, MCP, and Studio target a specific local Chromium/Chrome executable cleanly.

When `llmClient` is omitted, every judge falls back cleanly to deterministic browser + heuristic rules so local tests and CI stay fast, reproducible, and offline-capable. `renderHtmlReport` produces a self-contained monochrome HTML report, and `report.repairIssues` feeds directly into `@prodivix/ai`'s `refineWebsiteFromEval`.

### 4. Stdio MCP Server (`apps/cli` — `prodivix mcp`)

`prodivix mcp [--rubric-dir <path>] [--chromium-path <path>]` exposes Prodivix v2 over standard JSON-RPC 2.0 stdio (supporting both `Content-Length` framed and newline-delimited messages) so external coding agents can invoke `prodivix_eval_website` (screenshots omitted by default to keep agent context compact), `prodivix_lift_code_to_pir`, `prodivix_patch_pir_source`, and `prodivix_load_rubric_pack` directly.

## Repository & Dependency Structure

```mermaid
flowchart TD
    Web["apps/web<br/>Visual Studio & Eval UI"] --> UI["@prodivix/ui"]
    Web --> Themes["@prodivix/themes"]
    Web --> CodePir["@prodivix/code-pir"]
    Web --> AI["@prodivix/ai"]
    Web --> Shared["@prodivix/shared"]

    CLI["apps/cli<br/>CLI & Eval Runner"] --> WebEval["@prodivix/web-eval"]
    CLI --> CodePir
    CLI --> AI
    CLI --> Shared

    WebEval --> CodePir
    WebEval --> AI
    WebEval --> Shared

    CodePir --> Shared
    AI --> Shared
    UI --> Themes
    UI --> Shared
```

### Package & App Ownership

| Workspace           | Package Name         | Responsibility                                                                                                                                                                                                        |
| ------------------- | -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/shared`   | `@prodivix/shared`   | Zero-dependency cross-cutting primitives: canonical ordering/JSON (`@prodivix/shared/canonical`), object-key/URL/HTML/SVG safety (`@prodivix/shared/safety`), `iconPolicy`, and `PdxComponent` base props.            |
| `packages/themes`   | `@prodivix/themes`   | Monochrome product-theme manifests (light, dark, high-contrast) and CSS variable / font-stack projection.                                                                                                             |
| `packages/ui`       | `@prodivix/ui`       | Shared React UI component library authored in SCSS with built-in accessibility and theme integration.                                                                                                                 |
| `packages/code-pir` | `@prodivix/code-pir` | Progressive lossless React/TSX + HTML lifter, Tailwind tokenizer, `data-pir-id` instrumentation, DOM hydration, surgical source span patching, and LLM outline serializer.                                            |
| `packages/ai`       | `@prodivix/ai`       | Thin multimodal LLM client (`openai`, `anthropic`, `gemini`, `openai-compatible`, `mock`), code-first website generator/editor/refiner, and immutable `SnapshotHistory`. Zero dependency on `code-pir` or `web-eval`. |
| `packages/web-eval` | `@prodivix/web-eval` | Hybrid Browser + LLM website evaluator (ephemeral preview server, Playwright WCAG/SoM/Dead-UI/spatial-diff probes, multimodal VLM + heuristic judges, standalone HTML report generator).                              |
| `apps/cli`          | `@prodivix/cli`      | Command-line interface (`eval`, `lift`, `generate`) and standard stdio MCP server (`prodivix mcp`) for terminal, CI, and external coding agent workflows.                                                             |
| `apps/web`          | `@prodivix/web`      | Browser studio combining live preview, progressive PIR visual inspector & surgical patching, AI generation/refinement, snapshot rollback, and evaluation reports.                                                     |

## Architectural Invariants

1. **Source code is the authoring truth**: Generated websites are ordinary React/TSX + Tailwind or HTML files. PIR is a rebuildable, span-mapped projection — never a second locked-in storage format.
2. **Never fail-closed on real code**: `@prodivix/code-pir` represents unsupported dynamic syntax as explicit `code-island` nodes while preserving surrounding source verbatim.
3. **Browser facts anchor every evaluation**: WCAG, dead controls, and geometric deltas are measured directly in Chromium before VLM/heuristic scoring; every evaluator runs deterministically offline when no LLM client is configured.
4. **Acyclic package DAG**: `@prodivix/shared` has no runtime dependencies; `@prodivix/ai` and `@prodivix/code-pir` depend only on `@prodivix/shared`; `@prodivix/web-eval` composes both.
5. **Cross-process determinism & safety**: Canonical sorting/serialization uses `@prodivix/shared/canonical` (`compareUnicodeCodePoints`, `canonicalJsonText`), and dynamic key writes guard against prototype pollution via `@prodivix/shared/safety` (`isUnsafeObjectKey`, `isPlainObject`).
6. **Secret isolation**: Provider API keys stay in server/CLI runtime environment variables and must never appear in logs, error messages, HTML evaluation reports, or generated site source.
