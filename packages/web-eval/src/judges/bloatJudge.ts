import type {
  LlmClient,
  LlmContentPart,
  LlmMessage,
  LlmUsage,
} from '@prodivix/ai';
import type { DomRectBox } from '@prodivix/code-pir';
import { formatRubricPackForPrompt } from '../rubricPack.js';
import type {
  BloatClassification,
  BloatItem,
  BloatReport,
  BloatSuggestedAction,
  EvalRubricPack,
  MarkedElement,
  MetaCopyKind,
} from '../types.js';
import {
  buildPngImagePart,
  clampScore,
  elementLabel,
  formatMarkedElementsTable,
  isRecord,
  readString,
} from './shared.js';

const PLACEHOLDER_HREF_PATTERN = /^(\s*|\s*#\s*|\s*javascript\s*:.*)$/iu;

const PROMPT_INTENT_PATTERNS = {
  testimonials:
    /\b(testimonial|testimonials|review|reviews|quote|quotes|social proof|customer stor)/iu,
  stats:
    /\b(stat|stats|metric|metrics|kpi|counter|analytics|dashboard|benchmark|numbers)\b/iu,
  newsletter:
    /\b(newsletter|subscribe|mailing list|waitlist|email signup|updates)\b/iu,
  search: /\b(search|filter|lookup|query|find)\b/iu,
  auth: /\b(login|log in|sign in|signup|sign up|auth|account|register|profile)\b/iu,
  badges: /\b(badge|badges|pill|tag|tags|status|ai-powered|beta)\b/iu,
  chat: /\b(chat|support widget|assistant|chatbot|helpdesk)\b/iu,
  logos: /\b(logo|logos|trusted by|partner|partners|clients|customers)\b/iu,
} as const;

const SLOP_PATTERNS = {
  testimonials:
    /\b(trusted by|what our customers|what people say|testimonials?|customer review|5\/5|★★★★★|ceo of|cto at|founder of|love using)\b/iu,
  stats:
    /(\b\d+[kKmMbB]\+\s*(users|customers|downloads|companies|teams|projects|clients)\b|\b99\.9%\s*uptime\b|\b10x\s*faster\b|\$\d+[mMbB]\+|\bhappy customers\b|\bactive users\b)/iu,
  promoBadge:
    /\b(ai[- ]powered|powered by ai|new release|introducing|beta|featured|#1\s+(rated|choice|platform)|limited offer|trending now)\b/iu,
  newsletter:
    /\b(subscribe to our newsletter|join our newsletter|stay updated|get weekly updates|sign up for updates)\b/iu,
  authControl: /^(sign in|log in|login|sign up|create account|register)$/iu,
  placeholderCopy:
    /\b(lorem ipsum|dolor sit amet|coming soon|placeholder text|sample text)\b/iu,
  chatWidget: /\b(chat with us|live chat|need help\?|ask ai)\b/iu,
  logoStrip: /\b(trusted by leading|as seen in|featured in|backed by)\b/iu,
} as const;

const META_COPY_PATTERNS = {
  promptLeakage:
    /\b(local[- ]first|zero[- ]backend|no[- ]backend|no external dependencies|zero dependencies|wcag\s*2(?:\.[012])?\s*aa(?:\s*compliant)?|wcag\s*aa\s*compliant|a11y[- ]ready|monochrome design system|responsive layout|mobile[- ]first design|no pre[- ]approval|strictly deterministic)\b/iu,
  techStackLeakage:
    /\b(react\s*1[89]|built with react|powered by react|tailwind\s*css(?:\s*[34])?|localstorage|indexeddb|client[- ]side state|client[- ]side storage|in[- ]browser storage|playwright|axe[- ]core|ast\s*(?:lift|parser|engine)|vite\s*\d|typescript\s*\d)\b/iu,
  selfNarration:
    /\b(use the (?:form|inputs?|controls?|buttons?|search|filter|panel|menu|tabs?|sidebar) (?:below|above|here|on the left|on the right) to|click (?:the|any) button (?:below|above) to|enter your .{1,40} (?:below|above) and click|(?:inspect|manage|view|explore) .{1,40} listed below)\b/iu,
} as const;

const TAUTOLOGICAL_STOP_WORDS = new Set([
  'the',
  'and',
  'for',
  'with',
  'your',
  'our',
  'this',
  'that',
  'from',
  'into',
  'all',
  'are',
  'you',
  'can',
  'here',
  'below',
  'above',
]);

const TAUTOLOGICAL_VERB_PATTERN =
  /\b(manage|view|explore|organize|filter|browse|track|access|see|configure|update|inspect)\b/iu;

const TAUTOLOGICAL_FILLER_PATTERN =
  /\b(below|here|above|listed below|easily|seamlessly|all your|your daily|in one place|at a glance|in this (?:section|panel|layout|view|page))\b/iu;

function isTechSubjectOfSite(prompt: string, matchedPhrase: string): boolean {
  const escaped = matchedPhrase
    .toLowerCase()
    .trim()
    .replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
  const topicPattern = new RegExp(
    `\\b(about|teaching|tutorial|documentation|docs|guide|course|showcase)\\s+(?:for\\s+)?${escaped}\\b`,
    'iu'
  );
  return topicPattern.test(prompt);
}

function isTautologicalSubtitle(
  subtitleText: string,
  associatedHeading: string
): boolean {
  const normalizedSub = subtitleText.trim();
  if (normalizedSub.length < 12 || normalizedSub.length > 200) return false;
  if (!TAUTOLOGICAL_VERB_PATTERN.test(normalizedSub)) return false;
  if (!TAUTOLOGICAL_FILLER_PATTERN.test(normalizedSub)) return false;

  // Avoid flagging concrete informational copy with numbers, prices, URLs, or code paths.
  if (/\d+|https?:\/\/|\/v\d+\//u.test(normalizedSub)) return false;

  const tokenize = (input: string): string[] =>
    input
      .toLowerCase()
      .split(/[^a-z0-9]+/u)
      .filter((tok) => tok.length >= 3 && !TAUTOLOGICAL_STOP_WORDS.has(tok));

  const headingTokens = tokenize(associatedHeading);
  if (headingTokens.length === 0) return false;
  const subLower = normalizedSub.toLowerCase();

  const overlapsHeading = headingTokens.some((tok) => {
    const stem = tok.endsWith('s') && tok.length > 4 ? tok.slice(0, -1) : tok;
    return subLower.includes(stem);
  });

  return overlapsHeading;
}

function detectMetaCopyHeuristic(
  el: MarkedElement,
  prompt: string
): { kind: MetaCopyKind; reason: string } | null {
  const text = el.text.trim();
  if (!text) return null;

  // Evaluate copy blocks, standalone badges/eyebrows/footers, and short text elements.
  const isCandidateForLeakage =
    el.kind === 'copy' ||
    el.tag === 'footer' ||
    (el.kind === 'section' && text.length <= 160);

  if (isCandidateForLeakage) {
    const promptMatch = META_COPY_PATTERNS.promptLeakage.exec(text);
    if (promptMatch?.[0] && !isTechSubjectOfSite(prompt, promptMatch[0])) {
      return {
        kind: 'prompt-leakage',
        reason: `Leaks prompt/architectural constraint ("${promptMatch[0]}") into end-user UI copy.`,
      };
    }

    const techMatch = META_COPY_PATTERNS.techStackLeakage.exec(text);
    if (techMatch?.[0] && !isTechSubjectOfSite(prompt, techMatch[0])) {
      return {
        kind: 'tech-stack-leakage',
        reason: `Surfaces internal tech-stack term ("${techMatch[0]}") that end users do not need in UI copy.`,
      };
    }

    const selfNarrationMatch = META_COPY_PATTERNS.selfNarration.exec(text);
    if (selfNarrationMatch?.[0]) {
      return {
        kind: 'self-narration',
        reason: `Self-narrating filler copy ("${selfNarrationMatch[0]}") explains obvious UI chrome.`,
      };
    }
  }

  if (
    el.kind === 'copy' &&
    el.copyRole === 'subtitle' &&
    el.associatedHeading &&
    isTautologicalSubtitle(text, el.associatedHeading)
  ) {
    return {
      kind: 'tautological-subtitle',
      reason: `Tautological subtitle merely restates heading "${el.associatedHeading}" with generic filler.`,
    };
  }

  return null;
}

function computeDeduplicatedAreaRatio(items: readonly BloatItem[]): number {
  const sortedByArea = [...items].sort((a, b) => b.areaRatio - a.areaRatio);
  const topLevel: BloatItem[] = [];
  for (const item of sortedByArea) {
    const nested = topLevel.some((outer) =>
      boxContainedWithin(item.bbox, outer.bbox)
    );
    if (!nested) {
      topLevel.push(item);
    }
  }
  const rawAreaSum = topLevel.reduce((sum, item) => sum + item.areaRatio, 0);
  return Number(Math.min(1, Math.max(0, rawAreaSum)).toFixed(4));
}

function isMetaCopyKind(value: unknown): value is MetaCopyKind {
  return (
    value === 'prompt-leakage' ||
    value === 'tech-stack-leakage' ||
    value === 'tautological-subtitle' ||
    value === 'self-narration'
  );
}

function isDeadInteractive(el: MarkedElement): boolean {
  if (el.kind !== 'interactive') return false;
  if (el.interactiveProbe?.tested) {
    return !el.interactiveProbe.effectObserved;
  }
  if (el.tag === 'a' && el.href !== undefined) {
    return PLACEHOLDER_HREF_PATTERN.test(el.href);
  }
  return false;
}

function boxContainedWithin(inner: DomRectBox, outer: DomRectBox): boolean {
  const pad = 4;
  return (
    inner.x >= outer.x - pad &&
    inner.y >= outer.y - pad &&
    inner.x + inner.width <= outer.x + outer.width + pad &&
    inner.y + inner.height <= outer.y + outer.height + pad
  );
}

/**
 * Classifies rendered elements against the user's prompt using deterministic
 * anti-bloat and dead-UI heuristics.
 */
export function classifyBloatHeuristic(
  prompt: string,
  markedElements: readonly MarkedElement[]
): BloatItem[] {
  const wants = {
    testimonials: PROMPT_INTENT_PATTERNS.testimonials.test(prompt),
    stats: PROMPT_INTENT_PATTERNS.stats.test(prompt),
    newsletter: PROMPT_INTENT_PATTERNS.newsletter.test(prompt),
    search: PROMPT_INTENT_PATTERNS.search.test(prompt),
    auth: PROMPT_INTENT_PATTERNS.auth.test(prompt),
    badges: PROMPT_INTENT_PATTERNS.badges.test(prompt),
    chat: PROMPT_INTENT_PATTERNS.chat.test(prompt),
    logos: PROMPT_INTENT_PATTERNS.logos.test(prompt),
  };

  return markedElements.map((el) => {
    const label = elementLabel(el);
    const combined = `${el.accessibleName} ${el.text} ${el.selector}`.trim();
    const dead = isDeadInteractive(el);

    let classification: BloatClassification = 'required';
    let metaCopyKind: MetaCopyKind | undefined;
    let reason = 'Aligned with the user request.';
    let suggestedAction: BloatSuggestedAction = 'keep';

    const metaCopy =
      el.tag === 'main' || el.role === 'main'
        ? null
        : detectMetaCopyHeuristic(el, prompt);

    if (el.tag === 'main' || el.role === 'main') {
      classification = 'necessary-support';
      suggestedAction = 'keep';
      reason = 'Primary <main> document landmark.';
    } else if (dead) {
      classification = 'fake-or-dead';
      const unrequestedWidget =
        (!wants.newsletter && SLOP_PATTERNS.newsletter.test(combined)) ||
        (!wants.search && /\bsearch\b/iu.test(combined)) ||
        (!wants.auth && SLOP_PATTERNS.authControl.test(label)) ||
        (!wants.chat && SLOP_PATTERNS.chatWidget.test(combined));
      suggestedAction = unrequestedWidget ? 'remove' : 'implement';
      reason = el.interactiveProbe?.detail
        ? `Dead/fake control: ${el.interactiveProbe.detail}`
        : 'Dead placeholder interactive control (href="#" / non-functional).';
    } else if (metaCopy) {
      classification = 'meta-copy';
      metaCopyKind = metaCopy.kind;
      suggestedAction =
        metaCopy.kind === 'tautological-subtitle' ? 'remove' : 'remove';
      reason = metaCopy.reason;
    } else if (SLOP_PATTERNS.placeholderCopy.test(combined)) {
      classification = 'unrequested-bloat';
      suggestedAction = 'remove';
      reason =
        'Contains placeholder/lorem ipsum copy instead of requested content.';
    } else if (
      !wants.testimonials &&
      SLOP_PATTERNS.testimonials.test(combined)
    ) {
      classification = 'unrequested-bloat';
      suggestedAction = 'remove';
      reason =
        'Unrequested testimonials/social-proof block not asked for in the prompt.';
    } else if (!wants.stats && SLOP_PATTERNS.stats.test(combined)) {
      classification = 'unrequested-bloat';
      suggestedAction = 'remove';
      reason =
        'Unrequested vanity stat/metrics counter not asked for in the prompt.';
    } else if (
      !wants.badges &&
      el.tag !== 'h1' &&
      el.text.length > 0 &&
      el.text.length <= 60 &&
      SLOP_PATTERNS.promoBadge.test(el.text)
    ) {
      classification = 'unrequested-bloat';
      suggestedAction = 'remove';
      reason = `Gratuitous promotional/AI badge ("${label}") not requested in the prompt.`;
    } else if (!wants.newsletter && SLOP_PATTERNS.newsletter.test(combined)) {
      classification = 'unrequested-bloat';
      suggestedAction = 'remove';
      reason =
        'Unrequested newsletter signup form not asked for in the prompt.';
    } else if (
      !wants.search &&
      (el.role === 'searchbox' ||
        (el.tag === 'input' && /\bsearch\b/iu.test(combined)))
    ) {
      classification = 'unrequested-bloat';
      suggestedAction = 'remove';
      reason = 'Unrequested search input widget not asked for in the prompt.';
    } else if (
      !wants.auth &&
      el.kind === 'interactive' &&
      SLOP_PATTERNS.authControl.test(label)
    ) {
      classification = 'unrequested-bloat';
      suggestedAction = 'remove';
      reason = `Unrequested authentication button/link ("${label}") not asked for in the prompt.`;
    } else if (!wants.chat && SLOP_PATTERNS.chatWidget.test(combined)) {
      classification = 'unrequested-bloat';
      suggestedAction = 'remove';
      reason = 'Unrequested chat/assistant widget not asked for in the prompt.';
    } else if (!wants.logos && SLOP_PATTERNS.logoStrip.test(combined)) {
      classification = 'unrequested-bloat';
      suggestedAction = 'remove';
      reason =
        'Unrequested partner/press logo strip not asked for in the prompt.';
    } else if (
      el.tag === 'header' ||
      el.tag === 'nav' ||
      el.tag === 'footer' ||
      el.tag === 'main' ||
      el.tag === 'aside'
    ) {
      classification = 'necessary-support';
      suggestedAction = 'keep';
      reason = 'Structural page landmark supporting navigation and layout.';
    }

    return {
      markId: el.markId,
      selector: el.selector,
      ...(el.pirNodeId ? { pirNodeId: el.pirNodeId } : {}),
      label,
      bbox: el.bbox,
      areaRatio: el.areaRatio,
      classification,
      ...(metaCopyKind ? { metaCopyKind } : {}),
      reason,
      suggestedAction,
    };
  });
}

/**
 * Aggregates classified bloat items into quantitative ratios and a 0–100 cleanliness score.
 */
export function buildBloatReportFromItems(
  items: readonly BloatItem[],
  markedElements: readonly MarkedElement[],
  judgedBy: 'llm' | 'heuristic'
): BloatReport {
  const total = items.length;
  const unwantedItems = items.filter(
    (item) =>
      item.classification === 'unrequested-bloat' ||
      item.classification === 'fake-or-dead' ||
      item.classification === 'meta-copy'
  );
  const metaCopyItems = items.filter(
    (item) => item.classification === 'meta-copy'
  );

  const bloatElementRatio =
    total > 0 ? Number((unwantedItems.length / total).toFixed(4)) : 0;

  // Deduplicate nested bounding boxes so a bloated <section> + its inner bloat
  // badges/buttons do not double-count pixel area.
  const bloatAreaRatio = computeDeduplicatedAreaRatio(unwantedItems);
  const metaCopyCount = metaCopyItems.length;
  const metaCopyAreaRatio = computeDeduplicatedAreaRatio(metaCopyItems);

  const interactiveElements = markedElements.filter(
    (el) => el.kind === 'interactive'
  );
  const deadCount = interactiveElements.filter(isDeadInteractive).length;
  const deadControlRatio =
    interactiveElements.length > 0
      ? Number((deadCount / interactiveElements.length).toFixed(4))
      : 0;

  const ratioPenalty =
    bloatElementRatio * 55 + bloatAreaRatio * 45 + deadControlRatio * 40;
  const discreteDeadPenalty = Math.min(20, deadCount * 4);
  const score = clampScore(
    100 - Math.min(100, ratioPenalty + discreteDeadPenalty)
  );

  return {
    score,
    bloatElementRatio,
    bloatAreaRatio,
    deadControlRatio,
    metaCopyCount,
    metaCopyAreaRatio,
    judgedBy,
    items: [...items],
  };
}

type RawLlmBloatPayload = {
  items: Array<{
    markId: string;
    classification: BloatClassification;
    metaCopyKind?: string;
    ruleRef?: string;
    reason: string;
    suggestedAction: BloatSuggestedAction;
  }>;
};

function isBloatClassification(value: unknown): value is BloatClassification {
  return (
    value === 'required' ||
    value === 'necessary-support' ||
    value === 'unrequested-bloat' ||
    value === 'fake-or-dead' ||
    value === 'meta-copy'
  );
}

function isBloatAction(value: unknown): value is BloatSuggestedAction {
  return (
    value === 'keep' ||
    value === 'remove' ||
    value === 'simplify' ||
    value === 'implement'
  );
}

function validateLlmBloatPayload(value: unknown): value is RawLlmBloatPayload {
  if (!isRecord(value) || !Array.isArray(value.items)) return false;
  return value.items.every((entry) => {
    if (!isRecord(entry)) return false;
    return (
      typeof entry.markId === 'string' &&
      isBloatClassification(entry.classification)
    );
  });
}

export type JudgeBloatInput = {
  prompt: string;
  markedElements: readonly MarkedElement[];
  desktopSomBase64?: string;
  mobileSomBase64?: string;
  pirOutline?: string;
  rubricPack?: EvalRubricPack;
  llmClient?: LlmClient;
};

/**
 * Evaluates unrequested AI bloat, meta-copy leakage, and fake/dead UI controls
 * using a hybrid VLM + hard-probe judge with a deterministic heuristic fallback.
 */
export async function judgeBloat(
  input: JudgeBloatInput
): Promise<{ report: BloatReport; usage?: LlmUsage }> {
  const heuristicItems = classifyBloatHeuristic(
    input.prompt,
    input.markedElements
  );

  if (!input.llmClient || input.markedElements.length === 0) {
    return {
      report: buildBloatReportFromItems(
        heuristicItems,
        input.markedElements,
        'heuristic'
      ),
    };
  }

  const rubricSection = input.rubricPack
    ? ['', formatRubricPackForPrompt(input.rubricPack, 2000)]
    : [];

  const userParts: LlmContentPart[] = [
    {
      type: 'text',
      text: [
        `Original user prompt:\n"""${input.prompt}"""`,
        '',
        'ADOPT AN END-USER CRITIC PERSPECTIVE — evaluate this page as a real end user arriving at the finished product, NOT as the developer who wrote the prompt.',
        'Evaluate EVERY numbered Set-of-Mark element below:',
        '1. Unrequested UI bloat ("unrequested-bloat"): fake testimonials ("Trusted by..."), unrequested vanity stat bars ("99.9% uptime", "50k+ users"), gratuitous promo badges ("AI-Powered", "NEW", "Beta"), unrequested search bars, login/signup buttons, newsletter signups, chat widgets, or redundant CTAs.',
        '2. Fake or dead controls ("fake-or-dead"): any interactive control already marked [DEAD: ...] by browser click probing MUST remain "fake-or-dead".',
        '3. Meta-copy & prompt leakage ("meta-copy") with exact `metaCopyKind`:',
        '   - "prompt-leakage": parroting build/prompt constraints into user-facing UI (e.g. "Local-First", "Zero Backend", "WCAG AA Compliant", "Monochrome Design System", "No External Dependencies", "Responsive Layout").',
        '   - "tech-stack-leakage": surfacing implementation details end users do not care about ("React 19", "Tailwind CSS", "LocalStorage", "IndexedDB", "Playwright", "AST", "Client-Side State").',
        '   - "tautological-subtitle": reflexive "Big Heading + Small Explanatory Subtitle" pairs that merely restate an obvious title (e.g. "Tasks" -> "Manage, filter, and organize your daily tasks below").',
        '   - "self-narration": UI chrome narrating how to use obvious controls ("Use the form below to...", "Click the button to...").',
        ...rubricSection,
        '',
        'Elements table:',
        formatMarkedElementsTable(input.markedElements),
        ...(input.pirOutline
          ? ['', 'Compact PIR outline:', input.pirOutline.slice(0, 3500)]
          : []),
        '',
        'Respond with STRICT JSON: { "items": [{ "markId": "M1", "classification": "required" | "necessary-support" | "unrequested-bloat" | "fake-or-dead" | "meta-copy", "metaCopyKind": "prompt-leakage" | "tech-stack-leakage" | "tautological-subtitle" | "self-narration", "ruleRef": "optional rubric entry id", "reason": "concise reason", "suggestedAction": "keep" | "remove" | "simplify" | "implement" }] }',
      ].join('\n'),
    },
  ];

  if (input.desktopSomBase64) {
    userParts.push(buildPngImagePart(input.desktopSomBase64));
  }
  if (input.mobileSomBase64) {
    userParts.push(buildPngImagePart(input.mobileSomBase64));
  }

  const messages: LlmMessage[] = [
    {
      role: 'system',
      content:
        'You are a ruthless end-user UX critic specializing in detecting unrequested AI-generated website bloat, meta-copy / prompt-leakage / tautological subtitles, and dead/fake UI controls. Judge strictly from an end user perspective, not the prompt author perspective. Return only valid JSON.',
    },
    {
      role: 'user',
      content: userParts,
    },
  ];

  try {
    const { data, response } =
      await input.llmClient.completeJson<RawLlmBloatPayload>({
        messages,
        temperature: 0.1,
        validate: validateLlmBloatPayload,
      });

    const llmByMarkId = new Map<
      string,
      {
        classification: BloatClassification;
        metaCopyKind?: MetaCopyKind;
        ruleRef?: string;
        reason: string;
        suggestedAction: BloatSuggestedAction;
      }
    >();

    for (const raw of data.items) {
      if (!isRecord(raw)) continue;
      const markId = readString(raw, 'markId');
      if (!markId || !isBloatClassification(raw.classification)) continue;
      const metaCopyKind =
        raw.classification === 'meta-copy' && isMetaCopyKind(raw.metaCopyKind)
          ? raw.metaCopyKind
          : undefined;
      const ruleRef = readString(raw, 'ruleRef');
      const suggestedAction: BloatSuggestedAction = isBloatAction(
        raw.suggestedAction
      )
        ? raw.suggestedAction
        : raw.classification === 'unrequested-bloat' ||
            raw.classification === 'meta-copy'
          ? 'remove'
          : raw.classification === 'fake-or-dead'
            ? 'implement'
            : 'keep';
      llmByMarkId.set(markId, {
        classification: raw.classification,
        ...(metaCopyKind ? { metaCopyKind } : {}),
        ...(ruleRef ? { ruleRef } : {}),
        reason: readString(raw, 'reason') ?? 'Classified by VLM evaluator.',
        suggestedAction,
      });
    }

    const elementByMarkId = new Map<string, MarkedElement>();
    for (const el of input.markedElements) {
      elementByMarkId.set(el.markId, el);
    }

    const mergedItems: BloatItem[] = heuristicItems.map((fallback) => {
      const llmDecision = llmByMarkId.get(fallback.markId);
      if (!llmDecision) {
        return fallback;
      }
      const el = elementByMarkId.get(fallback.markId);
      // Hard Playwright probe truth cannot be overridden to "required".
      if (el && isDeadInteractive(el)) {
        return {
          ...fallback,
          classification: 'fake-or-dead',
          suggestedAction:
            llmDecision.suggestedAction === 'remove' ? 'remove' : 'implement',
          ...(llmDecision.ruleRef ? { ruleRef: llmDecision.ruleRef } : {}),
          reason: `${llmDecision.reason} (Confirmed non-functional by browser probe.)`,
        };
      }
      const resolvedMetaKind =
        llmDecision.classification === 'meta-copy'
          ? (llmDecision.metaCopyKind ?? fallback.metaCopyKind)
          : undefined;
      return {
        markId: fallback.markId,
        selector: fallback.selector,
        ...(fallback.pirNodeId ? { pirNodeId: fallback.pirNodeId } : {}),
        label: fallback.label,
        bbox: fallback.bbox,
        areaRatio: fallback.areaRatio,
        classification: llmDecision.classification,
        ...(resolvedMetaKind ? { metaCopyKind: resolvedMetaKind } : {}),
        ...(llmDecision.ruleRef ? { ruleRef: llmDecision.ruleRef } : {}),
        reason: llmDecision.reason,
        suggestedAction: llmDecision.suggestedAction,
      };
    });

    return {
      report: buildBloatReportFromItems(
        mergedItems,
        input.markedElements,
        'llm'
      ),
      usage: response.usage,
    };
  } catch {
    return {
      report: buildBloatReportFromItems(
        heuristicItems,
        input.markedElements,
        'heuristic'
      ),
    };
  }
}
