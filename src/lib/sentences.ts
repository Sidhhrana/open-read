export interface SentenceSpan {
  index: number;
  text: string;
  start: number;
  end: number;
  isDialogue: boolean;
  punctuation: '.' | '?' | '!' | '…' | '';
}

const ABBREV_END_RE = /\b(?:Mr|Mrs|Ms|Dr|Prof|Sr|Jr|Rev|Hon|St|Mt|Ft|vs|etc|approx|ext|fig|eq|vol|pp|inc|ltd|corp|e\.g|i\.e|U\.S|U\.K|a\.m|p\.m|[A-Z])\.$/i;

/**
 * Splits a paragraph or page into natural sentences while preserving exact [start, end)
 * character indices for live reading highlights.
 */
export function splitParagraphSentences(paragraph: string): SentenceSpan[] {
  if (!paragraph || !paragraph.trim()) return [];

  const spans: SentenceSpan[] = [];
  const len = paragraph.length;
  let segStart = 0;

  while (segStart < len && /\s/.test(paragraph[segStart])) segStart++;

  for (let i = segStart; i < len; i++) {
    const ch = paragraph[i];
    if (ch !== '.' && ch !== '!' && ch !== '?' && ch !== '…') continue;

    // Skip ellipsis runs except the final dot
    if (ch === '.' && paragraph[i + 1] === '.') continue;
    // Skip decimals like 3.14 or numbered list prefixes like "1. "
    if (ch === '.' && i > 0 && /\d/.test(paragraph[i - 1]) && (i + 1 < len && /\d/.test(paragraph[i + 1]))) {
      continue;
    }

    // Consume trailing closing quotes or brackets attached to the sentence punctuation
    let end = i + 1;
    while (end < len && /["”’')\]\s]/.test(paragraph[end])) {
      if (/\s/.test(paragraph[end])) break;
      end++;
    }

    // Must be at end of paragraph or followed by whitespace
    if (end < len && !/\s/.test(paragraph[end])) continue;

    const candidate = paragraph.slice(segStart, end).trim();
    if (!candidate) continue;

    // Avoid splitting on common abbreviations like "Dr." or initials like "J."
    if (ch === '.' && ABBREV_END_RE.test(paragraph.slice(segStart, i + 1))) {
      continue;
    }

    const isDialogue =
      /^["“‘']/.test(candidate) ||
      /["”’']$/.test(candidate) ||
      (candidate.match(/["“”]/g)?.length || 0) >= 2;

    spans.push({
      index: spans.length,
      text: candidate,
      start: segStart,
      end,
      isDialogue,
      punctuation: ch,
    });

    i = end;
    while (i < len && /\s/.test(paragraph[i])) i++;
    segStart = i;
    i--; // loop will increment
  }

  if (segStart < len) {
    let end = len;
    while (end > segStart && /\s/.test(paragraph[end - 1])) end--;
    if (end > segStart) {
      const tail = paragraph.slice(segStart, end);
      const isDialogue =
        /^["“‘']/.test(tail) ||
        /["”’']$/.test(tail) ||
        (tail.match(/["“”]/g)?.length || 0) >= 2;
      spans.push({
        index: spans.length,
        text: tail,
        start: segStart,
        end,
        isDialogue,
        punctuation: '',
      });
    }
  }

  return spans;
}
