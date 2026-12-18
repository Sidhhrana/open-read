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

/**
 * Renders a paragraph with deterministic non-overlapping highlight spans and optional Bionic Reading.
 */
export function renderFormattedParagraph(
  text: string,
  highlights: Highlight[],
  bionic: boolean,
  strength: 1 | 2 | 3,
  onClickHighlight: (h: Highlight, e: React.MouseEvent) => void
): React.ReactNode {
  if (highlights.length === 0) {
    return renderSegmentText(text, bionic, strength, 'seg-0');
  }

  // Sort highlights by startOffset and build clean sequential segments
  const sorted = [...highlights]
    .filter((h) => h.startOffset < text.length && h.endOffset > h.startOffset)
    .sort((a, b) => a.startOffset - b.startOffset);

  const nodes: React.ReactNode[] = [];
  let cursor = 0;

  sorted.forEach((hl, idx) => {
    const start = Math.max(cursor, hl.startOffset);
    const end = Math.min(text.length, hl.endOffset);
    if (start > cursor) {
      nodes.push(
        <React.Fragment key={`plain-${idx}-${cursor}`}>
          {renderSegmentText(text.slice(cursor, start), bionic, strength, `p-${idx}`)}
        </React.Fragment>
      );
    }
    if (end > start) {
      nodes.push(
        <mark
          key={`hl-${hl.id}`}
          data-highlight-id={hl.id}
          onClick={(e) => {
            e.stopPropagation();
            onClickHighlight(hl, e);
          }}
          className={`hl-${hl.color} cursor-pointer transition-opacity active:opacity-75`}
        >
          {renderSegmentText(text.slice(start, end), bionic, strength, `h-${idx}`)}
          {hl.note ? (
            <span
              className="inline-block ml-1 align-super text-[10px] font-sans font-bold opacity-70"
              aria-label="Has note"
            >
              ▪
            </span>
          ) : null}
        </mark>
      );
      cursor = end;
    }
  });

  if (cursor < text.length) {
    nodes.push(
      <React.Fragment key={`tail-${cursor}`}>
        {renderSegmentText(text.slice(cursor), bionic, strength, 'tail')}
      </React.Fragment>
    );
  }

  return nodes;
}
