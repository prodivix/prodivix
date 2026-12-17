export {
  DEFAULT_VIEWPORTS,
  type AgenticBrowserAction,
  type AgenticBrowserActionKind,
  type AgenticStepRecord,
  type AgenticStepVerdict,
  type AgenticUxReport,
  type AgenticViolationKind,
  type AxeViolation,
  type AxeViolationNode,
  type BloatClassification,
  type BloatItem,
  type BloatReport,
  type BloatSuggestedAction,
  type BrowserProbeResult,
  type EditLocalityReport,
  type EditLocalityViolation,
  type EvalGrade,
  type EvalOptions,
  type EvalRubricEntry,
  type EvalRubricPack,
  type EvalScreenshots,
  type EvalSeverity,
  type EvalTarget,
  type EvalViewport,
  type InteractionJump,
  type InteractiveProbeResult,
  type KeyboardAuditReport,
  type LayoutExpectationReport,
  type MarkedElement,
  type MarkedElementAriaState,
  type MarkedElementCopyRole,
  type MetaCopyKind,
  type OverlapPair,
  type RuntimeHealthReport,
  type SpatialDiffStatus,
  type SpatialElementDiff,
  type StaticLayoutViolation,
  type StaticLayoutViolationKind,
  type UndersizedTouchTarget,
  type ViewportOverflowCheck,
  type ViewportProbeSnapshot,
  type WcagReport,
  type WcagSemanticFinding,
  type WebEvalReport,
} from './types.js';

export {
  buildRepairIssues,
  computeOverallScoreAndGrade,
  evaluateWebsite,
} from './evaluateWebsite.js';
export { renderHtmlReport } from './htmlReport.js';
export {
  detectStaticBasePath,
  renderTsxPreviewHtml,
  startStaticDirectoryServer,
  startTargetServer,
  type RenderTsxPreviewOptions,
  type RenderTsxPreviewResult,
  type RunningEvalTarget,
  type StaticDirectoryServerHandle,
} from './targetServer.js';
export {
  computeSpatialDiff,
  detectOverlaps,
  evaluateEditLocalityHeuristic,
} from './spatialDiff.js';
export {
  buildBloatReportFromItems,
  classifyBloatHeuristic,
  judgeBloat,
  type JudgeBloatInput,
} from './judges/bloatJudge.js';
export { judgeWcag, type JudgeWcagInput } from './judges/wcagJudge.js';
export {
  buildStaticLayoutViolationsHeuristic,
  judgeLayout,
  type JudgeLayoutInput,
} from './judges/layoutJudge.js';
export {
  buildDeterministicWcagSemanticFindings,
  runAxeProbe,
  runKeyboardAndStructureAudit,
} from './wcagProbe.js';
export { runDeadUiProbe, type DeadUiProbeOutput } from './deadUiProbe.js';
export {
  DIFF_OVERLAY_ID,
  SOM_OVERLAY_ID,
  extractPageStructure,
  removeEditDiffOverlay,
  removeSomOverlay,
  renderEditDiffOverlay,
  renderSomOverlay,
  type ExtractedPageStructure,
} from './somOverlay.js';
export {
  launchChromiumBrowser,
  runBrowserProbes,
  type RunBrowserProbesOptions,
} from './browserProbe.js';
export {
  mapAgenticViolationToRepairCategory,
  runAgenticUxProbe,
  scoreAgenticSteps,
  type RunAgenticUxProbeOptions,
  type RunAgenticUxProbeResult,
} from './agenticProbe.js';
export { formatRubricPackForPrompt, loadRubricPack } from './rubricPack.js';
