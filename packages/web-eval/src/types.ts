import type { EvalIssueForRepair, LlmClient, LlmUsage } from '@prodivix/ai';
import type {
  DomElementSnapshot,
  DomRectBox,
  PirDocument,
} from '@prodivix/code-pir';

export type EvalSeverity = 'critical' | 'serious' | 'moderate' | 'minor';

export type EvalViewport = {
  name: 'desktop' | 'mobile' | string;
  width: number;
  height: number;
};

export type EvalTarget =
  | { kind: 'url'; url: string }
  | { kind: 'html'; html: string; sourcePath?: string }
  | { kind: 'tsx'; source: string; sourcePath?: string; title?: string }
  | { kind: 'directory'; dirPath: string };

export type EvalRubricEntry = {
  id: string;
  title: string;
  kind: 'point' | 'example';
  sourcePath: string;
  summary: string;
  bullets: string[];
};

export type EvalRubricPack = {
  name: string;
  dirPath: string;
  rules: EvalRubricEntry[];
  examples: EvalRubricEntry[];
};

export type EvalOptions = {
  prompt: string;
  target: EvalTarget;
  beforeTarget?: EvalTarget;
  editPrompt?: string;
  llmClient?: LlmClient;
  viewports?: EvalViewport[];
  runDeadUiProbe?: boolean;
  runKeyboardProbe?: boolean;
  includeScreenshots?: boolean;
  maxInteractiveProbes?: number;
  runAgenticProbe?: boolean;
  maxAgentSteps?: number;
  captureAgenticStepScreenshots?: boolean;
  rubricPack?: EvalRubricPack;
  chromiumExecutablePath?: string;
};

export type InteractiveProbeResult = {
  tested: boolean;
  effectObserved: boolean;
  detail: string;
  layoutShiftScore: number;
};

export type MarkedElementCopyRole =
  'eyebrow' | 'subtitle' | 'footer-meta' | 'badge-copy';

export type MarkedElementAriaState = {
  expanded?: string;
  selected?: string;
  checked?: string;
  pressed?: string;
  disabled?: boolean;
  valuePreview?: string;
};

export type MarkedElement = {
  markId: string;
  selector: string;
  pirNodeId?: string;
  tag: string;
  role: string;
  text: string;
  accessibleName: string;
  kind: 'section' | 'interactive' | 'media' | 'copy';
  copyRole?: MarkedElementCopyRole;
  associatedHeading?: string;
  ariaState?: MarkedElementAriaState;
  bbox: DomRectBox;
  areaRatio: number;
  visible: boolean;
  href?: string;
  interactiveProbe?: InteractiveProbeResult;
};

export type AxeViolationNode = {
  target: string[];
  html: string;
  markId?: string;
  pirNodeId?: string;
};

export type AxeViolation = {
  id: string;
  impact: EvalSeverity;
  description: string;
  helpUrl: string;
  nodes: AxeViolationNode[];
};

export type UndersizedTouchTarget = {
  markId?: string;
  selector: string;
  width: number;
  height: number;
};

export type KeyboardAuditReport = {
  tabStepsTested: number;
  focusVisibleRatio: number;
  trapped: boolean;
  skippedHeadingLevels: string[];
  undersizedTouchTargets: UndersizedTouchTarget[];
};

export type WcagSemanticFinding = {
  severity: EvalSeverity;
  markId?: string;
  pirNodeId?: string;
  criterion: string;
  summary: string;
  suggestion: string;
};

export type WcagReport = {
  score: number;
  level: 'pass' | 'warn' | 'fail';
  axeViolations: AxeViolation[];
  keyboardAudit: KeyboardAuditReport;
  semanticFindings: WcagSemanticFinding[];
};

export type MetaCopyKind =
  | 'prompt-leakage'
  | 'tech-stack-leakage'
  | 'tautological-subtitle'
  | 'self-narration';

export type BloatClassification =
  | 'required'
  | 'necessary-support'
  | 'unrequested-bloat'
  | 'fake-or-dead'
  | 'meta-copy';

export type BloatSuggestedAction = 'keep' | 'remove' | 'simplify' | 'implement';

export type BloatItem = {
  markId: string;
  selector: string;
  pirNodeId?: string;
  label: string;
  bbox: DomRectBox;
  areaRatio: number;
  classification: BloatClassification;
  metaCopyKind?: MetaCopyKind;
  ruleRef?: string;
  reason: string;
  suggestedAction: BloatSuggestedAction;
};

export type BloatReport = {
  score: number;
  bloatElementRatio: number;
  bloatAreaRatio: number;
  deadControlRatio: number;
  metaCopyCount: number;
  metaCopyAreaRatio: number;
  judgedBy: 'llm' | 'heuristic';
  items: BloatItem[];
};

export type SpatialDiffStatus =
  'unchanged' | 'moved' | 'resized' | 'added' | 'removed';

export type SpatialElementDiff = {
  key: string;
  beforeMarkId?: string;
  afterMarkId?: string;
  pirNodeId?: string;
  label: string;
  status: SpatialDiffStatus;
  beforeBox?: DomRectBox;
  afterBox?: DomRectBox;
  dx: number;
  dy: number;
  dw: number;
  dh: number;
  shiftMagnitude: number;
};

export type EditLocalityViolation = {
  markId?: string;
  pirNodeId?: string;
  label: string;
  expectedByEdit: boolean;
  severity: EvalSeverity;
  ruleRef?: string;
  reason: string;
  dx: number;
  dy: number;
};

export type EditLocalityReport = {
  editPrompt: string;
  editLocalityScore: number;
  diffs: SpatialElementDiff[];
  violations: EditLocalityViolation[];
};

export type StaticLayoutViolationKind =
  'hierarchy' | 'responsive' | 'alignment' | 'interaction-jump' | 'convention';

export type StaticLayoutViolation = {
  viewport: string;
  markId?: string;
  pirNodeId?: string;
  kind: StaticLayoutViolationKind;
  severity: EvalSeverity;
  ruleRef?: string;
  summary: string;
  suggestion: string;
};

export type ViewportOverflowCheck = {
  viewport: string;
  hasHorizontalOverflow: boolean;
  overflowPx: number;
};

export type InteractionJump = {
  triggerMarkId: string;
  triggerLabel: string;
  maxShiftPx: number;
  affectedCount: number;
};

export type LayoutExpectationReport = {
  score: number;
  judgedBy: 'llm' | 'heuristic';
  overflowCheck: ViewportOverflowCheck[];
  overlapCount: number;
  interactionJumps: InteractionJump[];
  editLocality?: EditLocalityReport;
  staticViolations: StaticLayoutViolation[];
};

export type RuntimeHealthReport = {
  score: number;
  consoleErrors: string[];
  pageErrors: string[];
  failedRequests: string[];
  brokenImages: number;
  visibleTextLength?: number;
  renderedElementCount?: number;
  blankRender?: boolean;
};

export type EvalScreenshots = {
  desktopCleanBase64?: string;
  desktopSomBase64?: string;
  mobileCleanBase64?: string;
  mobileSomBase64?: string;
  editDiffBase64?: string;
};

export type EvalGrade = 'A' | 'B' | 'C' | 'D' | 'F';

export type AgenticBrowserActionKind =
  'click' | 'fill' | 'press' | 'hover' | 'resize' | 'done';

export type AgenticBrowserAction = {
  kind: AgenticBrowserActionKind;
  markId?: string;
  text?: string;
  key?: string;
  viewport?: { width: number; height: number };
};

export type AgenticStepVerdict = 'matched' | 'violation' | 'blocked';

export type AgenticViolationKind =
  | 'dead-control'
  | 'unexpected-element-jump'
  | 'control-mismatch'
  | 'focus-lost'
  | 'state-broken'
  | 'other';

export type AgenticStepRecord = {
  step: number;
  goal: string;
  expectedOutcome: string;
  action: AgenticBrowserAction;
  executed: boolean;
  executionError?: string;
  domChanged: boolean;
  urlChanged: boolean;
  focusChanged: boolean;
  consoleErrorsAdded: string[];
  significantShifts: SpatialElementDiff[];
  verdict: AgenticStepVerdict;
  violationKind?: AgenticViolationKind;
  severity?: EvalSeverity;
  explanation: string;
  beforeScreenshotBase64?: string;
  afterScreenshotBase64?: string;
};

export type AgenticUxReport = {
  stepsExecuted: number;
  score: number;
  steps: AgenticStepRecord[];
  violations: AgenticStepRecord[];
};

export type WebEvalReport = {
  version: 1;
  evaluatedAt: string;
  prompt: string;
  editPrompt?: string;
  overallScore: number;
  grade: EvalGrade;
  wcag: WcagReport;
  bloat: BloatReport;
  layout: LayoutExpectationReport;
  runtime: RuntimeHealthReport;
  pir?: PirDocument;
  markedElements: MarkedElement[];
  screenshots: EvalScreenshots;
  repairIssues: EvalIssueForRepair[];
  llmUsage?: LlmUsage;
  agenticUx?: AgenticUxReport;
};

export type OverlapPair = {
  firstMarkId: string;
  secondMarkId: string;
  firstLabel: string;
  secondLabel: string;
  firstPirNodeId?: string;
  secondPirNodeId?: string;
  overlapRatio: number;
  intersectionArea: number;
};

export type ViewportProbeSnapshot = {
  viewport: EvalViewport;
  overflow: ViewportOverflowCheck;
  markedElements: MarkedElement[];
  domSnapshots: DomElementSnapshot[];
  overlaps: OverlapPair[];
  cleanScreenshotBase64?: string;
  somScreenshotBase64?: string;
  scrollHeight: number;
  visibleTextLength?: number;
  renderedElementCount?: number;
  hasMainLandmark: boolean;
  headingCount: number;
  h1Count: number;
  positiveTabindexCount: number;
  altAuditItems: Array<{
    markId?: string;
    pirNodeId?: string;
    selector: string;
    alt: string | null;
    ariaHidden: boolean;
    role: string;
  }>;
};

export type BrowserProbeResult = {
  primaryViewport: ViewportProbeSnapshot;
  viewportSnapshots: ViewportProbeSnapshot[];
  wcagAxeViolations: AxeViolation[];
  keyboardAudit: KeyboardAuditReport;
  deterministicSemanticFindings: WcagSemanticFinding[];
  interactionJumps: InteractionJump[];
  runtime: RuntimeHealthReport;
  screenshots: EvalScreenshots;
  editDiffs?: SpatialElementDiff[];
  agenticUx?: AgenticUxReport;
  agenticUsage?: LlmUsage;
};

export const DEFAULT_VIEWPORTS: readonly EvalViewport[] = Object.freeze([
  Object.freeze({ name: 'desktop', width: 1440, height: 900 }),
  Object.freeze({ name: 'mobile', width: 375, height: 812 }),
]);
