# `@prodivix/cli`

Command-line interface and stdio MCP server for Prodivix v2: code-first website generation, progressive lossless Code → PIR inspection/patching, and hybrid Browser + LLM website evaluation.

## Commands

### `prodivix eval`

Evaluate a URL, HTML file, React TSX/JSX file, or static site directory across WCAG 2.1/2.2, Unrequested Element / AI Slop & Meta-Copy leakage (prompt leakage, tech-stack leakage, tautological subtitles, self-narration), Layout Expectation & Edit Locality, Runtime Health, and optional Agentic Browser UX Walkthrough:

```bash
prodivix eval ./App.tsx --prompt "Minimal SaaS pricing page" --out report.html
prodivix eval ./after.html --before ./before.html --prompt "Landing page" --edit-prompt "Update hero headline"
prodivix eval http://localhost:3000 --prompt "Portfolio site" --agentic --agentic-steps 5
prodivix eval http://localhost:3000 --prompt "Portfolio site" --rubric-dir ./ux-rubric --chromium-path /usr/bin/chromium
prodivix eval http://localhost:3000 --prompt "Portfolio site" --heuristic-only --json
```

### `prodivix lift`

Lift a React/TSX or HTML file into Prodivix Intermediate Representation (PIR), inspect lift coverage and suspected no-op handlers, or write a `data-pir-id` instrumented copy:

```bash
prodivix lift ./App.tsx
prodivix lift ./index.html --json
prodivix lift ./App.tsx --instrument ./App.instrumented.tsx
```

### `prodivix generate`

Generate a clean React/TSX or HTML website into an output directory, with optional hybrid evaluation and automatic eval-guided refinement:

```bash
prodivix generate --prompt "Minimal developer docs homepage" --out ./out --format react-tsx
prodivix generate --prompt "Pricing page" --out ./out --format html --eval --auto-fix
```

### `prodivix mcp`

Start a standard stdio MCP (Model Context Protocol) JSON-RPC 2.0 server supporting both `Content-Length` framed and newline-delimited messages:

```bash
prodivix mcp
prodivix mcp --rubric-dir ./ux-rubric --chromium-path /usr/bin/chromium
```

Exposed MCP tools:

- `prodivix_eval_website` — Run Playwright + hybrid VLM/heuristic evaluation (omits large base64 screenshots by default unless `includeScreenshots: true`).
- `prodivix_lift_code_to_pir` — Progressively lift React/TSX or HTML to PIR + compact LLM outline.
- `prodivix_patch_pir_source` — Apply surgical span-based PIR patches (`update-text`, `update-className`, `update-prop`, `delete-node`) cleanly.
- `prodivix_load_rubric_pack` — Load an external Markdown UX rubric pack (`points/*.md`, `examples/*.md`).

Example MCP client configuration:

```json
{
  "mcpServers": {
    "prodivix": {
      "command": "node",
      "args": ["apps/cli/bin/prodivix.js", "mcp"]
    }
  }
}
```
