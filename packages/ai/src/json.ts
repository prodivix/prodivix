const MAX_BALANCED_PARSE_ATTEMPTS = 64;

const tryParseJson = (
  candidate: string
): { ok: true; value: unknown } | { ok: false } => {
  try {
    return { ok: true, value: JSON.parse(candidate) as unknown };
  } catch {
    return { ok: false };
  }
};

const extractFencedBlocks = (text: string): string[] => {
  const jsonTagged: string[] = [];
  const untagged: string[] = [];
  const fenceRegex = /```([a-zA-Z0-9_-]*)[ \t]*\r?\n([\s\S]*?)```/g;
  let match: RegExpExecArray | null = fenceRegex.exec(text);
  while (match !== null) {
    const lang = (match[1] ?? '').trim().toLowerCase();
    const body = (match[2] ?? '').trim();
    if (body.length > 0) {
      if (lang === 'json' || lang === 'jsonc') {
        jsonTagged.push(body);
      } else if (lang.length === 0) {
        untagged.push(body);
      }
    }
    match = fenceRegex.exec(text);
  }
  return [...jsonTagged, ...untagged];
};

const findBalancedEnd = (text: string, startIndex: number): number => {
  const opener = text[startIndex];
  if (opener !== '{' && opener !== '[') {
    return -1;
  }

  const stack: string[] = [opener === '{' ? '}' : ']'];
  let inString = false;
  let escaping = false;

  for (let index = startIndex + 1; index < text.length; index += 1) {
    const char = text[index];
    if (inString) {
      if (escaping) {
        escaping = false;
      } else if (char === '\\') {
        escaping = true;
      } else if (char === '"') {
        inString = false;
      }
      continue;
    }

    if (char === '"') {
      inString = true;
      continue;
    }

    if (char === '{') {
      stack.push('}');
    } else if (char === '[') {
      stack.push(']');
    } else if (char === '}' || char === ']') {
      const expected = stack[stack.length - 1];
      if (char !== expected) {
        return -1;
      }
      stack.pop();
      if (stack.length === 0) {
        return index;
      }
    }
  }

  return -1;
};

/**
 * Extracts and parses the first valid JSON value from model output.
 * Supports raw JSON, markdown fenced ```json``` blocks, and prose wrapping
 * a balanced `{...}` or `[...]` structure (safely ignoring braces inside strings).
 */
export const extractJsonFromText = (text: string): unknown => {
  const normalized = text.replace(/^\uFEFF/, '').trim();
  if (normalized.length === 0) {
    throw new Error('Cannot extract JSON from empty text.');
  }

  const direct = tryParseJson(normalized);
  if (direct.ok) {
    return direct.value;
  }

  for (const block of extractFencedBlocks(normalized)) {
    const parsedBlock = tryParseJson(block);
    if (parsedBlock.ok) {
      return parsedBlock.value;
    }
  }

  let attempts = 0;
  for (let index = 0; index < normalized.length; index += 1) {
    const char = normalized[index];
    if (char !== '{' && char !== '[') {
      continue;
    }
    const endIndex = findBalancedEnd(normalized, index);
    if (endIndex === -1) {
      continue;
    }
    attempts += 1;
    const slice = normalized.slice(index, endIndex + 1);
    const parsed = tryParseJson(slice);
    if (parsed.ok) {
      return parsed.value;
    }
    if (attempts >= MAX_BALANCED_PARSE_ATTEMPTS) {
      break;
    }
  }

  throw new Error('Failed to extract valid JSON from model response.');
};
