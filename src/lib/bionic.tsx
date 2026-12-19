import React from 'react';
import type { Highlight } from '../types';

/**
 * Computes the character fixation length for Bionic Reading.
 */
function fixationLength(word: string, strength: 1 | 2 | 3): number {
  const clean = word.replace(/[^a-zA-Z0-9\u00C0-\u024F]/g, '');
  const len = clean.length;
  if (len <= 1) return 1;
  if (len <= 3) return strength === 1 ? 1 : 2;
  const ratio = strength === 1 ? 0.35 : strength === 2 ? 0.48 : 0.62;
  return Math.max(1, Math.min(len - 1, Math.ceil(len * ratio)));
}

/**
 * Renders a plain string segment with optional Bionic Reading fixation bolding.
 */
function renderSegmentText(
  segment: string,
  bionic: boolean,
  strength: 1 | 2 | 3,
  keyPrefix: string
): React.ReactNode {
  if (!bionic) return segment;
  const tokens = segment.split(/(\s+)/);
  return tokens.map((tok, idx) => {
    if (!tok || /^\s+$/.test(tok)) return tok;
    // Separate leading punctuation from word core
    const match = tok.match(/^([^\p{L}\p{N}]*)([\p{L}\p{N}]+)(.*)$/u);
    if (!match) return tok;
    const [, lead, core, tail] = match;
    const fix = fixationLength(core, strength);
    return (
      <React.Fragment key={`${keyPrefix}-${idx}`}>
        {lead}
        <strong className="font-semibold" style={{ fontWeight: 680 }}>
          {core.slice(0, fix)}
        </strong>
        {core.slice(fix)}
        {tail}
      </React.Fragment>
    );
  });
}

export interface ActiveSentenceRange {
  start: number;
  end: number;
}

/**
 * Renders a paragraph with deterministic non-overlapping highlight spans,
 * live active-sentence highlighting, and optional Bionic Reading.
 */
export function renderFormattedParagraph(
  text: string,
  highlights: Highlight[],
  bionic: boolean,
  strength: 1 | 2 | 3,
  onClickHighlight: (h: Highlight, e: React.MouseEvent) => void,
  activeSentence?: ActiveSentenceRange | null
): React.ReactNode {
  const validHighlights = [...highlights]
    .filter((h) => h.startOffset < text.length && h.endOffset > h.startOffset)
    .sort((a, b) => a.startOffset - b.startOffset);

  const hasSentence =
    Boolean(activeSentence) &&
    activeSentence!.end > activeSentence!.start &&
    activeSentence!.start < text.length;

  if (validHighlights.length === 0 && !hasSentence) {
    return renderSegmentText(text, bionic, strength, 'seg-0');
  }

  const points = new Set<number>([0, text.length]);
  for (const h of validHighlights) {
    points.add(Math.max(0, Math.min(text.length, h.startOffset)));
    points.add(Math.max(0, Math.min(text.length, h.endOffset)));
  }
  if (hasSentence && activeSentence) {
    points.add(Math.max(0, Math.min(text.length, activeSentence.start)));
    points.add(Math.max(0, Math.min(text.length, activeSentence.end)));
  }

  const sortedPoints = [...points].sort((a, b) => a - b);
  const nodes: React.ReactNode[] = [];

  for (let idx = 0; idx < sortedPoints.length - 1; idx++) {
    const start = sortedPoints[idx];
    const end = sortedPoints[idx + 1];
    if (end <= start) continue;

    const slice = text.slice(start, end);
    const hl = validHighlights.find((h) => start >= h.startOffset && end <= h.endOffset);
    const isTts =
      hasSentence &&
      activeSentence !== null &&
      activeSentence !== undefined &&
      start >= activeSentence.start &&
      end <= activeSentence.end;

    const inner = renderSegmentText(slice, bionic, strength, `seg-${idx}`);
    const content = isTts ? (
      <span
        key={`tts-${idx}`}
        data-tts-active="true"
        className="tts-active-sentence"
      >
        {inner}
      </span>
    ) : (
      inner
    );

    if (hl) {
      const isHighlightEnd = end === Math.min(text.length, hl.endOffset);
      nodes.push(
        <mark
          key={`hl-${hl.id}-${idx}`}
          data-highlight-id={hl.id}
          onClick={(e) => {
            e.stopPropagation();
            onClickHighlight(hl, e);
          }}
          className={`hl-${hl.color} cursor-pointer transition-opacity active:opacity-75`}
        >
          {content}
          {isHighlightEnd && hl.note ? (
            <span
              className="inline-block ml-1 align-super text-[10px] font-sans font-bold opacity-70"
              aria-label="Has note"
            >
              ▪
            </span>
          ) : null}
        </mark>
      );
    } else {
      nodes.push(
        <React.Fragment key={`seg-${idx}-${start}`}>{content}</React.Fragment>
      );
    }
  }

  return nodes;
}
