# Prodivix

[![MIT License](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![Version](https://img.shields.io/badge/version-0.2.0--alpha-orange.svg)

语言：[English](README.md) | 简体中文

Prodivix v2 是一个开源的**代码优先（code-first）AI 网站构建与混合评估工作室**。它将直接的 React/TSX + Tailwind 与 HTML 代码生成、渐进式无损 Code → PIR 可视化检查与精确源码修补，以及面向 AI 网站真实失效模式的 Playwright + VLM 混合评估引擎整合到一个精简架构中。

> **查找 Prodivix v1？** 2026 年夏季的 v1 版本（G0–G4 Canonical Workspace VFS、Go 后端、NodeGraph/Animation 编辑器与插件平台）已完整归档于分支与标签 [`archive/v1-summer-2026`](../../tree/archive/v1-summer-2026)。

## 为什么是 Prodivix v2？

现代 AI 模型非常擅长编写标准的 React/TSX、Tailwind CSS 与 HTML，但在封闭的专有 JSON schema 或层层前置审批流程中反而处处受限。同时，AI 生成的网站在真实场景中反复暴露出三类顽疾：无障碍缺陷、未经请求的冗余元素与“AI Slop”（虚假用户评价、点不动的 `href="#"` 控件、装饰性 AI 徽章），以及做一处局部修改时引发的非预期全局布局偏移。

Prodivix v2 用三个清晰、解耦的核心层解决这些问题：

### 1. 代码优先的 AI 网站生成与快照回滚（`@prodivix/ai`）

- 直接生成和修改**标准 React/TSX + Tailwind CSS 或独立 HTML**，摒弃阻塞创作流的前置强审批官僚机制。
- 以**沙箱预览执行**与**不可变 `SnapshotHistory` 快照回滚**（即时撤销、重做与任意快照回退）作为安全边界。
- 基于原生 `fetch` 的轻量多模态 LLM 客户端，支持 **OpenAI**、**Anthropic**、**Gemini**、**OpenAI-compatible** 接口与确定性 **Mock** 模式。
- 保持生成与编辑提示词简洁、不堆砌脆弱的前置禁用词清单，而是由 `@prodivix/web-eval` 做事后评测，再通过 `refineWebsiteFromEval` 精准修复真实问题。

### 2. 渐进式无损 Code → PIR（`@prodivix/code-pir`）

- 将真实世界中的 React/TSX（hooks、TypeScript 类型、`.map()`、三元表达式、`cond && <JSX />`、自定义组件、内联 SVG）与 HTML 渐进提取为轻量语义 PIR，对任意有效代码**永不 fail-closed**。
- 将动态表达式保留为显式 `code-island` 节点并递归提取内部 JSX 模板，同时静态识别疑似空操作处理器（`() => {}`、`console.log`、仅 `preventDefault()`）。
- 通过 `instrumentSourceWithPirIds` 注入 `data-pir-id` 并在浏览器中用真实边界框回填（`hydratePirWithDom`）。
- 支持**基于精确源码 span 的外科手术式补丁**（`update-text`、`update-className`、`update-prop`、`delete-node`），完整保留周边导入、hooks、注释与格式，并提供面向评估器的紧凑语义大纲（`serializePirForLlm`）。

### 3. 混合浏览器 + LLM 网站评估（`@prodivix/web-eval`）

通过 Playwright 驱动真实 Chromium 探针（支持 URL、独立 HTML、静态目录以及 `esbuild` 即时打包的 React/TSX），结合多模态 VLM 裁决与 **100% 离线确定性启发式降级**，量化评估三大维度：

- **WCAG 2.1 / 2.2 无障碍**：本地离线注入 `axe-core` + 真实 `Tab` 键盘遍历（焦点可见率、焦点陷阱、标题层级跳级、`<24×24px` 触控目标）+ VLM 语义审查（空泛 `alt`、模糊链接文案、阅读顺序错位、图片/渐变背景对比度）。
- **未请求元素 / AI Slop 与 Meta-Copy 泄露**：编号 **Set-of-Mark（SoM）** 截图（含 eyebrow/subtitle/footer 文案块）+ **Dead/Fake UI 点击探针** + 终端用户视角 LLM 意图对齐，将元素归类为 `required`、`necessary-support`、`unrequested-bloat`、`fake-or-dead` 与 `meta-copy`（`prompt-leakage`、`tech-stack-leakage`、`tautological-subtitle`、`self-narration`），按元素数、视口面积、死控件比例与 Meta-Copy 占比量化。
- **布局预期、编辑局部性与 Agentic 浏览器走查（`--agentic`）**：视觉层级与桌面/移动响应式检查、点击引发的兄弟元素跳动（`interactionJumps`）、前后 bbox 卡尺差值（`dx/dy/dw/dh`）+ VLM 回归判定，以及带实时 ARIA 状态采集的 `Expect → Act → Observe → Judge` 自主交互走查。
- **外部 UX Rubric 包与自定义浏览器路径**：通过 `--rubric-dir`（`loadRubricPack`）注入 Markdown 评估准则与反例作为 VLM 参考，通过 `--chromium-path` 指定本地 Chromium/Chrome 可执行文件。
- **标准 Stdio MCP 服务（`prodivix mcp`）**：向外部编码 Agent 暴露 `prodivix_eval_website`、`prodivix_lift_code_to_pir`、`prodivix_patch_pir_source` 与 `prodivix_load_rubric_pack` 工具。
- 输出单文件暗/亮单色 HTML 报告（`renderHtmlReport`），并生成可直接喂回 `@prodivix/ai` 的结构化 `repairIssues`。

## 仓库结构

```text
.
├── apps/
│   ├── cli/               # 命令行入口（生成、提取 PIR、评估、定向修复）
│   └── web/               # 浏览器工作室（实时预览、PIR 检查、评估报告、快照回滚）
├── packages/
│   ├── shared/            # 零运行依赖的规范化与安全原语、共享组件类型
│   ├── themes/            # 单色产品主题清单与 CSS 变量投影
│   ├── ui/                # 共享 React UI 组件库（SCSS）
│   ├── code-pir/          # 渐进式无损 Code -> PIR 提取器、源码修补与序列化
│   ├── ai/                # 多模态 LLM 客户端、网站生成/编辑/修复 Agent 与快照历史
│   └── web-eval/          # 混合 Playwright + VLM 网站评估器与 HTML 报告渲染器
├── docs/
│   └── architecture.md    # 详细 v2 架构图、子系统设计与包职责边界
└── package.json
```

## 快速开始

### 环境要求

- Node.js 22 或更新版本
- pnpm 11.9.0（建议使用 Corepack）
- Git

### 安装

```bash
git clone https://github.com/Mdr-Tutorials/prodivix.git
cd prodivix
pnpm install
pnpm exec playwright install chromium
```

### 可选 LLM 配置

将 `.env.example` 复制为 `.env.local` 并配置任意支持的 Provider Key（`OPENAI_API_KEY`、`ANTHROPIC_API_KEY`、`GEMINI_API_KEY` 或 `PRODIVIX_LLM_*`）。未配置 API Key 时，`@prodivix/web-eval` 会自动离线运行完整的 Playwright 浏览器探针与确定性启发式评估。

### 常用命令

| 命令                | 说明                                                                                                                                                     |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm dev`          | 通过 Turbo 启动开发任务                                                                                                                                  |
| `pnpm dev:web`      | 启动浏览器工作室（`apps/web`）                                                                                                                           |
| `pnpm dev:cli`      | 以开发模式运行 CLI                                                                                                                                       |
| `pnpm build`        | 通过 Turbo 构建全部包与应用                                                                                                                              |
| `pnpm lint`         | 运行全仓库 ESLint 检查                                                                                                                                   |
| `pnpm typecheck`    | 运行全仓库 TypeScript 类型检查                                                                                                                           |
| `pnpm test`         | 运行全部单元测试与 Playwright 集成测试                                                                                                                   |
| `pnpm format`       | 使用 Prettier 格式化代码与文档                                                                                                                           |
| `pnpm cli --help`   | 运行构建后的 Prodivix CLI（`eval`、`lift`、`generate`、`mcp`）                                                                                           |
| `pnpm eval --help`  | 通过 CLI 运行网站评估（支持 `--out`、`--json-out`、`--markdown-out`、`--min-score`、`--fail-on-blank`、`--agentic`、`--rubric-dir`、`--heuristic-only`） |
| `pnpm cli mcp`      | 启动标准 stdio MCP 服务供外部编码 Agent 调用                                                                                                             |
| `pnpm storybook:ui` | 启动 `@prodivix/ui` Storybook                                                                                                                            |

### GitHub Actions 与 PR 质量门禁

Prodivix 内置了可复用的组合 GitHub Action（[`.github/actions/web-eval/action.yml`](.github/actions/web-eval/action.yml)）与仓库自测 PR 工作流（[`.github/workflows/web-eval-pr.yml`](.github/workflows/web-eval-pr.yml)）。在 PR 中会自动生成单文件 HTML、精简 JSON（`--json-out`）与 GitHub 风格 Markdown（`--markdown-out`）报告，写入 `$GITHUB_STEP_SUMMARY`、上传报告产物、维护单条固定 PR 评论（`<!-- prodivix-web-eval-report -->`），并在产物发布后再执行 `--min-score` 与 `--fail-on-blank` 质量门禁。

```yaml
name: Web Eval PR Gate

on:
  pull_request:

permissions:
  contents: read
  pull-requests: write
  id-token: write # 支持原生 GitHub OIDC，便于访问受保护的预览环境 URL（无需长期云凭据）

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
          # 可选 LLM 密钥；未配置或来自 Fork PR 时自动降级为离线 Playwright + 启发式评估。
          OPENAI_API_KEY: ${{ secrets.OPENAI_API_KEY }}
          ANTHROPIC_API_KEY: ${{ secrets.ANTHROPIC_API_KEY }}
          GEMINI_API_KEY: ${{ secrets.GEMINI_API_KEY }}
        with:
          target: ./dist # 或通过 OIDC 访问的预览部署 URL
          prompt: '描述预期面向终端用户的网站体验'
          min-score: '80'
          fail-on-blank: 'true'
          prodivix-path: .prodivix
```

## 架构与文档

- [`docs/architecture.md`](docs/architecture.md)：端到端架构图、子系统设计、依赖 DAG 与架构不变量
- [`AGENTS.md`](AGENTS.md)：跨 AI 工具共享的仓库架构与开发规则
- [`CLAUDE.md`](CLAUDE.md)：Claude Code 专属仓库工作流说明
- [`CONTRIBUTING.md`](CONTRIBUTING.md)：贡献说明

## 许可证

Prodivix 基于 [MIT License](LICENSE) 发布。
