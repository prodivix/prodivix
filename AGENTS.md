# Prodivix Agents 开发指南

你是一名资深前端与全栈工程师，正在开发 Prodivix v2：一款代码优先（code-first）的 AI 网站生成、渐进式无损 Code → PIR 可视化检查与混合浏览器+LLM 网站评估工作室。本文件保存跨 AI 工具共享的执行规则与架构不变量；完整架构图与包职责见 [`docs/architecture.md`](docs/architecture.md)。

> **v1 归档说明**：Prodivix v1（2026 年夏季 G0–G4 Canonical Workspace VFS、Go 后端、NodeGraph/Animation 编辑器与插件平台）已完整归档于分支与标签 `archive/v1-summer-2026`。当前 `main` 分支仅维护精简的 6 包 + 2 应用 v2 架构。

## 架构不变量

1. **代码优先为唯一作者态真相**：AI 与用户直接生成和编辑标准 React/TSX + Tailwind CSS 或独立 HTML 源码；不引入阻塞创作流程的强审批官僚机制，安全边界由沙箱预览执行与 `@prodivix/ai` 的不可变 `SnapshotHistory` 快照回滚承担。
2. **渐进式无损 Code → PIR（`@prodivix/code-pir`）**：PIR 是从源码渐进提取的可重建投影（`element`、`component` 与 `code-island`），绝不对真实世界 React/TSX（hooks、`.map()`、条件渲染、自定义组件、内联 SVG）fail-closed。可视化微调通过精确 UTF-16 span 补丁写回源码，完整保留导入、hooks、注释与格式。
3. **混合浏览器 + LLM 网站评估（`@prodivix/web-eval`）**：评估以 Playwright Chromium 真实探针为硬事实，叠加多模态 VLM/LLM 语义裁决，并在无 API Key 时提供确定性启发式降级，覆盖三大维度：
   - **WCAG 2.1/2.2 无障碍**：离线注入本地 `axe-core` + 真实 Tab 键盘遍历（焦点可见性、焦点陷阱、标题跳级、WCAG 2.2 `<24×24px` 触控目标）+ VLM 语义审查。
   - **未请求元素 / AI Slop 率**：编号 Set-of-Mark（SoM）截图 + Dead/Fake UI 点击探针（`href="#"`、空事件处理器、DOM/URL/ARIA/焦点变化观测）+ LLM 意图对齐，同时按**元素数量占比**与**视口像素面积占比**量化。
   - **布局与位置预期违背**：视觉层次与心智模型、桌面（`1440×900`）与移动（`375×812`）响应式检查、点击触发的兄弟节点跳动（`interactionJumps`），以及**编辑局部性（Edit Locality）**前后 bbox 差值（`dx/dy/dw/dh`）叠加 VLM 回归判定。
4. **精简无环依赖 DAG（6 包 + 2 应用）**：
   - `packages/shared`（零运行依赖）→ `packages/themes`、`packages/code-pir`、`packages/ai`
   - `packages/ui` 仅依赖 `@prodivix/shared` 与 `@prodivix/themes`
   - `packages/ai` 不依赖 `code-pir` 或 `web-eval`，保持依赖图无环
   - `packages/web-eval` 组合 `@prodivix/shared`、`@prodivix/code-pir` 与 `@prodivix/ai`
   - `apps/cli` 与 `apps/web` 作为组合入口，不重复拥有核心领域契约
5. **凭据隔离**：LLM API Key 仅从运行环境读取，不得进入日志、错误消息、评估报告、截图产物或生成的网站源码。

## 开发规则

1. 新 session 先检查远端与分支状态：运行 `git fetch`，确认当前分支是否落后；如需集成，使用非破坏方式并保留用户未提交改动。
2. 读写文档统一使用 UTF-8。根 `README.md` 使用英文，`README.zh-CN.md` 使用简体中文，其余文档保持语境一致。
3. 项目处于 v2 alpha 阶段：直接实现清晰目标架构，不保留无依据的兼容层、重复 owner 或临时补丁。
4. 代码必须遵循严格类型与跨环境确定性规范：
   - 禁止 `any`（ESLint `@typescript-eslint/no-explicit-any: error`）。
   - 跨切面正确性原语已有唯一 owner，必须导入而不是重写：`@prodivix/shared/canonical` 的 `compareUnicodeCodePoints` / `canonicalJsonText` / `sameCanonicalJson`（核心包禁止 `localeCompare`、`toLocale*`、`Intl.Collator`）；`@prodivix/shared/safety` 的 `isUnsafeObjectKey` / `isPlainObject`（用于所有动态属性名写入）。
5. 文件过长时按稳定职责拆分。只在重要模块的核心方法或组件前写能说明调用链与不变量的文档注释，不写复述代码的注释。
6. 同包导入优先使用已配置的 `@/...` alias；遵循 package boundary，不跨包绕过公开导出路径。
7. `@prodivix/ui` 使用 SCSS；其他产品表面样式使用 Tailwind CSS 4（使用 `text-(--text-primary)` 等原生 CSS variable 语法）并保持 monochrome-ui 风格。
8. 扫描仓库文件优先使用 `git ls-files`、`git diff --name-only`、`rg --files`，避免遍历 `node_modules` 或构建产物目录。
9. 依赖安装或更新造成的 `pnpm-lock.yaml` 变化由包管理器自然生成，不手工编辑锁文件。
10. 工具私有执行说明放在对应工具文件。`CLAUDE.md` 只保存 Claude Code 的命令/路径/测试补充；若与本文件冲突，通用规则以本文件为准。

## 测试与交付

1. 功能改动补充与风险相称的正向、边界和 fail-closed 测试。优先验证用户可感知行为、公开 API、状态结果与稳定语义；不依赖 DOM 层级、内部 class、`querySelector`、`closest`、`parentElement` 或脆性快照。
2. 测试命名统一：单元/示例 `<subject>.test.ts(x)`，属性 `<subject>.property.test.ts(x)`，集成 `<subject>.integration.test.ts(x)`，E2E `<journey>.spec.ts`。
3. 完成功能后运行相关 package 的 `typecheck` / `test` / `build`，再运行仓库级 `pnpm run lint`、`pnpm run build`、`pnpm run test` 与 `pnpm run format`。
4. 只有用户明确要求时才 commit/push。commit message 使用英文 Conventional Commits：`type(scope): description`。用户要求提交并推送且未指定分支时，先同步远端，再直接提交并推送 `main`；不要自动创建功能分支或 PR。
