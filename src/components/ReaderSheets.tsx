import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookBookmark,
  Check,
  DownloadSimple,
  Eye,
  Headphones,
  Lightning,
  ListBullets,
  MagnifyingGlass,
  MoonStars,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  Sliders,
  SpeakerHigh,
  Sparkle,
  Sun,
  Trash,
  Waveform,
} from '@phosphor-icons/react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import type {
  AudiobookSettings,
  Book,
  Bookmark,
  Highlight,
  ReaderFont,
  ReaderSettings,
  ReaderTheme,
  TtsEngine,
  TtsModulation,
  TtsWarmth,
} from '../types';
import { GlassSheet } from './LiquidGlass';
import { analyzeBookXRay } from '../lib/parsers';
import { extractCleanPdfPageText } from '../lib/pdfRenderer';
import { ambience, SOUNDSCAPES, type SoundscapeId } from '../lib/ambience';
import {
  KITTEN_MODELS,
  KITTEN_VOICES,
  resolveVoiceForEngine,
  type VoiceGender,
} from '../lib/kittenVoices';
import { isWakeLockSupported } from '../lib/wakeLock';
import type { LoadProgressEvent } from '../lib/kittenClient';

/* -------------------------------------------------------------------------- */
/* 1. Appearance & Reading Powerups Sheet (AA)                                */
/* -------------------------------------------------------------------------- */

interface AppearanceSheetProps {
  open: boolean;
  onClose: () => void;
  readerSettings: ReaderSettings;
  onChange: (next: ReaderSettings) => void;
  onOpenSpeedReader: () => void;
  isPdf?: boolean;
  pdfLayoutMode?: 'scroll' | 'page';
  pdfZoom?: number;
  onChangePdfLayout?: (mode: 'scroll' | 'page') => void;
  onChangePdfZoom?: (zoom: number) => void;
}

const THEMES: { id: ReaderTheme; label: string; bg: string; fg: string }[] = [
  { id: 'paper', label: 'Paper', bg: '#FBF7EA', fg: '#1D1B16' },
  { id: 'white', label: 'White', bg: '#FFFFFF', fg: '#121214' },
  { id: 'sepia', label: 'Sepia', bg: '#EFE3CE', fg: '#2C2117' },
  { id: 'slate', label: 'Night', bg: '#1C1C1E', fg: '#E8E8ED' },
  { id: 'oled', label: 'OLED', bg: '#000000', fg: '#DCDCE2' },
];

const FONTS: { id: ReaderFont; label: string; family: string }[] = [
  { id: 'newsreader', label: 'Serif', family: 'var(--font-book-serif)' },
  { id: 'literata', label: 'Literata', family: 'var(--font-book-literata)' },
  { id: 'sans', label: 'Sans', family: 'var(--font-book-sans)' },
  { id: 'dyslexic', label: 'Legible', family: 'var(--font-book-dyslexic)' },
  { id: 'mono', label: 'Mono', family: 'var(--font-book-mono)' },
];

export const ReaderAppearanceSheet: React.FC<AppearanceSheetProps> = ({
  open,
  onClose,
  readerSettings,
  onChange,
  onOpenSpeedReader,
  isPdf = false,
  pdfLayoutMode = 'scroll',
  pdfZoom = 1,
  onChangePdfLayout,
  onChangePdfZoom,
}) => {
  const update = (patch: Partial<ReaderSettings>) =>
    onChange({ ...readerSettings, ...patch });

  return (
    <GlassSheet open={open} onClose={onClose} title={isPdf ? 'PDF Display' : 'Themes & Reading Studio'}>
      <div className="space-y-5">
        {/* Themes */}
        <div>
          <div className="text-[12px] font-semibold uppercase tracking-wider text-[var(--text-tertiary)] mb-2">
            {isPdf ? 'Backdrop Theme' : 'Paper Theme'}
          </div>
          <div className="grid grid-cols-5 gap-2">
            {THEMES.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => update({ theme: t.id })}
                className={`py-2.5 rounded-2xl border flex flex-col items-center gap-1 cursor-pointer transition-transform ${
                  readerSettings.theme === t.id
                    ? 'border-[var(--accent-teal)] ring-2 ring-[var(--accent-teal)]/35 scale-[1.03]'
                    : 'border-[var(--border-hairline)]'
                }`}
                style={{ backgroundColor: t.bg, color: t.fg }}
              >
                <span className="text-[14px] font-serif font-bold">Aa</span>
                <span className="text-[10.5px] font-semibold">{t.label}</span>
              </button>
            ))}
          </div>
        </div>

        {isPdf ? (
          <>
            {/* PDF Page Layout */}
            <div>
              <div className="text-[12px] font-semibold uppercase tracking-wider text-[var(--text-tertiary)] mb-2">
                Page Layout
              </div>
              <div className="grid grid-cols-2 gap-2 p-1 rounded-2xl bg-[var(--bg-card-muted)]">
                {(
                  [
                    { id: 'scroll', label: 'Continuous Scroll' },
                    { id: 'page', label: 'Single Page' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onChangePdfLayout?.(opt.id)}
                    className={`py-2.5 rounded-xl text-[13px] font-semibold cursor-pointer ${
                      pdfLayoutMode === opt.id
                        ? 'bg-[var(--bg-card)] text-[var(--accent-teal)] shadow-xs'
                        : 'text-[var(--text-secondary)]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {/* PDF Zoom */}
            <div>
              <div className="flex items-center justify-between mb-2">
                <span className="text-[12px] font-semibold uppercase tracking-wider text-[var(--text-tertiary)]">
                  Zoom
                </span>
                <span className="text-[12.5px] font-bold text-[var(--accent-teal)] tabular-nums">
                  {Math.round(pdfZoom * 100)}%
                </span>
              </div>
              <div className="grid grid-cols-4 gap-2">
                {[
                  { label: 'Fit', val: 1 },
                  { label: '125%', val: 1.25 },
                  { label: '150%', val: 1.5 },
                  { label: '200%', val: 2 },
                ].map((opt) => (
                  <button
                    key={opt.label}
                    type="button"
                    onClick={() => onChangePdfZoom?.(opt.val)}
                    className={`py-2.5 rounded-xl text-[13px] font-semibold cursor-pointer ${
                      Math.abs(pdfZoom - opt.val) < 0.05
                        ? 'bg-[var(--accent-teal)] text-white shadow-xs'
                        : 'bg-[var(--bg-card-muted)]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="p-3 rounded-2xl bg-[var(--bg-card-muted)] text-[12px] text-[var(--text-secondary)] leading-relaxed">
              Displaying original PDF pages with exact spacing, fonts, and formatting untouched.
            </div>

            {/* Keep Screen Awake (PDF mode) */}
            <div className="flex items-center justify-between p-3 rounded-2xl bg-[var(--bg-card-muted)]">
              <div>
                <div className="text-[14px] font-bold flex items-center gap-1.5">
                  <Sun size={16} weight="duotone" className="text-[var(--accent-teal)]" />
                  Keep Screen Awake
                </div>
                <div className="text-[11.5px] text-[var(--text-secondary)]">
                  {isWakeLockSupported()
                    ? 'Screen Wake Lock stays on while reading'
                    : 'Not supported in this browser'}
                </div>
              </div>
              <button
                type="button"
                disabled={!isWakeLockSupported()}
                onClick={() => update({ keepScreenAwake: !readerSettings.keepScreenAwake })}
                className={`w-12 h-7 rounded-full p-0.5 transition-colors cursor-pointer disabled:opacity-40 ${
                  readerSettings.keepScreenAwake
                    ? 'bg-[var(--accent-teal)]'
                    : 'bg-black/20 dark:bg-white/20'
                }`}
                aria-label="Toggle Screen Wake Lock"
              >
                <div
                  className={`w-6 h-6 rounded-full bg-white shadow transition-transform ${
                    readerSettings.keepScreenAwake ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>
          </>
        ) : (
          <>

        {/* Font Size */}
        <div className="p-3.5 rounded-2xl bg-[var(--bg-card-muted)] flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() =>
              update({ fontSize: Math.max(14, readerSettings.fontSize - 1) })
            }
            className="w-11 h-9 rounded-xl bg-[var(--bg-card)] font-bold text-[15px] shadow-xs cursor-pointer"
          >
            A-
          </button>
          <div className="text-center">
            <div className="text-[14px] font-bold tabular-nums">
              {readerSettings.fontSize} pt
            </div>
            <div className="text-[11px] text-[var(--text-tertiary)]">Font Size</div>
          </div>
          <button
            type="button"
            onClick={() =>
              update({ fontSize: Math.min(28, readerSettings.fontSize + 1) })
            }
            className="w-11 h-9 rounded-xl bg-[var(--bg-card)] font-bold text-[17px] shadow-xs cursor-pointer"
          >
            A+
          </button>
        </div>

        {/* Typeface */}
        <div>
          <div className="text-[12px] font-semibold uppercase tracking-wider text-[var(--text-tertiary)] mb-2">
            Typeface
          </div>
          <div className="flex gap-2 overflow-x-auto no-scrollbar pb-1">
            {FONTS.map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => update({ font: f.id })}
                className={`px-3.5 py-2 rounded-xl text-[13.5px] font-medium shrink-0 cursor-pointer border ${
                  readerSettings.font === f.id
                    ? 'bg-[var(--accent-teal-soft)] border-[var(--accent-teal)] text-[var(--accent-teal)] font-semibold'
                    : 'bg-[var(--bg-card-muted)] border-transparent'
                }`}
                style={{ fontFamily: f.family }}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        {/* Layout: Paginated vs Scroll + Margins */}
        <div className="grid grid-cols-2 gap-2.5">
          <div className="p-1 rounded-2xl bg-[var(--bg-card-muted)] flex">
            {(['paginated', 'scroll'] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => update({ mode: m })}
                className={`flex-1 py-2 rounded-xl text-[12.5px] font-semibold capitalize cursor-pointer ${
                  readerSettings.mode === m
                    ? 'bg-[var(--bg-card)] text-[var(--accent-teal)] shadow-xs'
                    : 'text-[var(--text-secondary)]'
                }`}
              >
                {m === 'paginated' ? 'Pages' : 'Scroll'}
              </button>
            ))}
          </div>

          <div className="p-1 rounded-2xl bg-[var(--bg-card-muted)] flex">
            {(['compact', 'standard', 'wide'] as const).map((mg) => (
              <button
                key={mg}
                type="button"
                onClick={() => update({ margin: mg })}
                className={`flex-1 py-2 rounded-xl text-[11.5px] font-semibold capitalize cursor-pointer ${
                  readerSettings.margin === mg
                    ? 'bg-[var(--bg-card)] text-[var(--accent-teal)] shadow-xs'
                    : 'text-[var(--text-secondary)]'
                }`}
              >
                {mg === 'compact' ? 'Narrow' : mg === 'standard' ? 'Std' : 'Wide'}
              </button>
            ))}
          </div>
        </div>

        {/* Line Spacing */}
        <div className="flex items-center justify-between gap-3 px-1">
          <span className="text-[13.5px] font-semibold">Line Spacing</span>
          <div className="flex gap-1.5">
            {[
              { label: 'Tight', val: 1.42 },
              { label: 'Relaxed', val: 1.62 },
              { label: 'Airy', val: 1.85 },
            ].map((opt) => (
              <button
                key={opt.label}
                type="button"
                onClick={() => update({ lineHeight: opt.val })}
                className={`px-3 py-1.5 rounded-xl text-[12px] font-semibold cursor-pointer ${
                  Math.abs(readerSettings.lineHeight - opt.val) < 0.08
                    ? 'bg-[var(--accent-teal)] text-white'
                    : 'bg-[var(--bg-card-muted)]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* Bionic Reading & Focus Band */}
        <div className="space-y-2.5 pt-1 border-t border-[var(--border-hairline)]">
          <div className="flex items-center justify-between p-3 rounded-2xl bg-[var(--bg-card-muted)]">
            <div>
              <div className="text-[14.5px] font-bold flex items-center gap-1.5">
                <Sparkle size={16} weight="fill" className="text-[var(--accent-teal)]" />
                Bionic Reading
              </div>
              <div className="text-[12px] text-[var(--text-secondary)]">
                Bold fixation prefixes for faster eye tracking
              </div>
            </div>
            <button
              type="button"
              onClick={() => update({ bionicReading: !readerSettings.bionicReading })}
              className={`w-12 h-7 rounded-full p-0.5 transition-colors cursor-pointer ${
                readerSettings.bionicReading ? 'bg-[var(--accent-teal)]' : 'bg-black/20 dark:bg-white/20'
              }`}
              aria-label="Toggle Bionic Reading"
            >
              <div
                className={`w-6 h-6 rounded-full bg-white shadow transition-transform ${
                  readerSettings.bionicReading ? 'translate-x-5' : 'translate-x-0'
                }`}
              />
            </button>
          </div>

          {readerSettings.bionicReading && (
            <div className="flex items-center justify-between px-3">
              <span className="text-[12.5px] text-[var(--text-secondary)]">Fixation Boldness</span>
              <div className="flex gap-1.5">
                {([1, 2, 3] as const).map((lvl) => (
                  <button
                    key={lvl}
                    type="button"
                    onClick={() => update({ bionicStrength: lvl })}
                    className={`px-3 py-1 rounded-lg text-[12px] font-semibold cursor-pointer ${
                      readerSettings.bionicStrength === lvl
                        ? 'bg-[var(--accent-teal)] text-white'
                        : 'bg-[var(--bg-card-muted)]'
                    }`}
                  >
                    {lvl === 1 ? 'Light' : lvl === 2 ? 'Medium' : 'Strong'}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="flex items-center justify-between p-3 rounded-2xl bg-[var(--bg-card-muted)]">
            <div>
              <div className="text-[14.5px] font-bold flex items-center gap-1.5">
                <Eye size={16} weight="duotone" className="text-[var(--accent-teal)]" />
                Focus Spotlight
              </div>
              <div className="text-[12px] text-[var(--text-secondary)]">
                Tap any paragraph to spotlight & dim distraction
              </div>
            </div>
            <button
              type="button"
              onClick={() => update({ focusBand: !readerSettings.focusBand })}
              className={`w-12 h-7 rounded-full p-0.5 transition-colors cursor-pointer ${
                readerSettings.focusBand ? 'bg-[var(--accent-teal)]' : 'bg-black/20 dark:bg-white/20'
              }`}
              aria-label="Toggle Focus Spotlight"
            >
              <div
                className={`w-6 h-6 rounded-full bg-white shadow transition-transform ${
                  readerSettings.focusBand ? 'translate-x-5' : 'translate-x-0'
                }`}
              />
            </button>
          </div>
          <div className="flex items-center justify-between p-3 rounded-2xl bg-[var(--bg-card-muted)]">
            <div>
              <div className="text-[14.5px] font-bold flex items-center gap-1.5">
                <Sun size={16} weight="duotone" className="text-[var(--accent-teal)]" />
                Keep Screen Awake
              </div>
              <div className="text-[12px] text-[var(--text-secondary)]">
                {isWakeLockSupported()
                  ? 'Prevent screen auto-sleep while reading'
                  : 'Not supported in this browser'}
              </div>
            </div>
            <button
              type="button"
              disabled={!isWakeLockSupported()}
              onClick={() => update({ keepScreenAwake: !readerSettings.keepScreenAwake })}
              className={`w-12 h-7 rounded-full p-0.5 transition-colors cursor-pointer disabled:opacity-40 ${
                readerSettings.keepScreenAwake ? 'bg-[var(--accent-teal)]' : 'bg-black/20 dark:bg-white/20'
              }`}
              aria-label="Toggle Screen Wake Lock"
            >
              <div
                className={`w-6 h-6 rounded-full bg-white shadow transition-transform ${
                  readerSettings.keepScreenAwake ? 'translate-x-5' : 'translate-x-0'
                }`}
              />
            </button>
          </div>
        </div>

        {/* Hyper-Read RSVP Speed Reader CTA (non-PDF) */}
          </>
        )}

        {!isPdf && (
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenSpeedReader();
            }}
            className="w-full py-3.5 rounded-2xl bg-[var(--accent-teal)] text-white font-bold text-[15px] flex items-center justify-center gap-2 glass-press cursor-pointer shadow-md"
          >
            <Lightning size={18} weight="fill" />
            Launch Hyper-Read Speed Reader
          </button>
        )}
      </div>
    </GlassSheet>
  );
};

/* -------------------------------------------------------------------------- */
/* 2. Table of Contents / Bookmarks / Notes / X-Ray Drawer                    */
/* -------------------------------------------------------------------------- */

interface TocXRaySheetProps {
  open: boolean;
  onClose: () => void;
  book: Book;
  currentChapterIndex: number;
  currentPdfPage?: number;
  bookmarks: Bookmark[];
  highlights: Highlight[];
  wpm: number;
  onJumpTo: (chapterIndex: number, paragraphIndex?: number, pdfPage?: number) => void;
  onDeleteBookmark: (id: string) => void;
}

export const ReaderTocXRaySheet: React.FC<TocXRaySheetProps> = ({
  open,
  onClose,
  book,
  currentChapterIndex,
  currentPdfPage,
  bookmarks,
  highlights,
  wpm,
  onJumpTo,
  onDeleteBookmark,
}) => {
  const [tab, setTab] = useState<'toc' | 'bookmarks' | 'notes' | 'xray'>('toc');
  const isPdf = book.sourceType === 'pdf';

  const xray = useMemo(
    () => (open && tab === 'xray' ? analyzeBookXRay(book, currentChapterIndex, wpm) : null),
    [open, tab, book, currentChapterIndex, wpm]
  );

  const tabs = isPdf
    ? ([
        { id: 'toc', label: 'Outline', Icon: ListBullets },
        { id: 'bookmarks', label: `Marks (${bookmarks.length})`, Icon: BookBookmark },
        { id: 'notes', label: `Notes (${highlights.length})`, Icon: Check },
      ] as const)
    : ([
        { id: 'toc', label: 'Chapters', Icon: ListBullets },
        { id: 'bookmarks', label: `Marks (${bookmarks.length})`, Icon: BookBookmark },
        { id: 'notes', label: `Notes (${highlights.length})`, Icon: Check },
        { id: 'xray', label: 'X-Ray', Icon: Sparkle },
      ] as const);

  return (
    <GlassSheet open={open} onClose={onClose} title={book.title}>
      <div className="flex gap-1 p-1 rounded-2xl bg-[var(--bg-card-muted)] mb-4">
        {tabs.map(({ id, label }) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`flex-1 py-2 rounded-xl text-[12px] font-semibold cursor-pointer ${
              tab === id
                ? 'bg-[var(--bg-card)] text-[var(--accent-teal)] shadow-xs'
                : 'text-[var(--text-secondary)]'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'toc' && (
        <div className="divide-y divide-[var(--border-hairline)]">
          {book.chapters.map((ch, idx) => {
            const nextCh = book.chapters[idx + 1];
            const active = isPdf && currentPdfPage
              ? currentPdfPage >= (ch.pdfPageStart || 1) &&
                (!nextCh?.pdfPageStart || currentPdfPage < nextCh.pdfPageStart)
              : idx === currentChapterIndex;
            const words = ch.paragraphs.reduce((s, p) => s + p.split(/\s+/).filter(Boolean).length, 0);
            const mins = Math.max(1, Math.round(words / Math.max(120, wpm)));
            return (
              <button
                key={ch.id}
                type="button"
                onClick={() => {
                  onJumpTo(idx, 0, isPdf ? ch.pdfPageStart || 1 : undefined);
                  onClose();
                }}
                className={`w-full py-3 px-2 flex items-center justify-between text-left cursor-pointer ${
                  active ? 'text-[var(--accent-teal)] font-bold' : ''
                }`}
              >
                <span className="text-[14.5px] truncate pr-3">{ch.title}</span>
                <span className="text-[12px] text-[var(--text-tertiary)] shrink-0 tabular-nums">
                  {isPdf ? `p. ${ch.pdfPageStart || 1}` : `${mins}m`}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {tab === 'bookmarks' && (
        <div className="space-y-2.5">
          {bookmarks.length === 0 ? (
            <div className="py-10 text-center text-[13.5px] text-[var(--text-secondary)]">
              Tap the bookmark ribbon in the top bar to save any page.
            </div>
          ) : (
            bookmarks.map((bm) => (
              <div
                key={bm.id}
                className="p-3.5 rounded-2xl bg-[var(--bg-card-muted)] flex items-start justify-between gap-3"
              >
                <button
                  type="button"
                  onClick={() => {
                    onJumpTo(bm.chapterIndex, bm.paragraphIndex, bm.pdfPage);
                    onClose();
                  }}
                  className="text-left flex-1 min-w-0 cursor-pointer"
                >
                  <div className="text-[12.5px] font-bold text-[var(--accent-teal)]">
                    {bm.pageLabel}
                  </div>
                  <div className="text-[13.5px] text-[var(--text-primary)] line-clamp-2 mt-0.5">
                    {bm.snippet}
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => onDeleteBookmark(bm.id)}
                  className="p-1.5 text-red-500 cursor-pointer"
                  aria-label="Remove bookmark"
                >
                  <Trash size={16} />
                </button>
              </div>
            ))
          )}
        </div>
      )}

      {tab === 'notes' && (
        <div className="space-y-2.5">
          {highlights.length === 0 ? (
            <div className="py-10 text-center text-[13.5px] text-[var(--text-secondary)]">
              Select text in the book to highlight and take notes.
            </div>
          ) : (
            highlights.map((h) => (
              <button
                key={h.id}
                type="button"
                onClick={() => {
                  onJumpTo(h.chapterIndex, h.paragraphIndex, h.pdfPage);
                  onClose();
                }}
                className="w-full p-3.5 rounded-2xl bg-[var(--bg-card-muted)] text-left cursor-pointer"
              >
                <div className="text-[12px] font-semibold text-[var(--accent-teal)]">
                  {h.pageLabel}
                </div>
                <div className="text-[14px] mt-0.5 line-clamp-3">{h.text}</div>
                {h.note && (
                  <div className="text-[12.5px] text-[var(--text-secondary)] mt-1">
                    Note: {h.note}
                  </div>
                )}
              </button>
            ))
          )}
        </div>
      )}

      {tab === 'xray' && xray && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-2.5">
            <div className="p-3 rounded-2xl bg-[var(--bg-card-muted)]">
              <div className="text-[11.5px] text-[var(--text-tertiary)]">Est. Book Time</div>
              <div className="text-[20px] font-bold">
                {Math.floor(xray.estimatedMinutes / 60)}h {xray.estimatedMinutes % 60}m
              </div>
            </div>
            <div className="p-3 rounded-2xl bg-[var(--bg-card-muted)]">
              <div className="text-[11.5px] text-[var(--text-tertiary)]">Avg Sentence</div>
              <div className="text-[20px] font-bold">{xray.avgSentenceLength} words</div>
            </div>
          </div>

          {xray.characters.length > 0 && (
            <div>
              <div className="text-[12px] font-bold uppercase tracking-wider text-[var(--text-tertiary)] mb-2">
                Key Figures & Entities (Spoiler-Safe)
              </div>
              <div className="flex flex-wrap gap-1.5">
                {xray.characters.map((c) => (
                  <span
                    key={c.name}
                    className="px-3 py-1 rounded-full bg-[var(--accent-teal-soft)] text-[var(--accent-teal)] text-[12.5px] font-semibold"
                  >
                    {c.name} · {c.count}
                  </span>
                ))}
              </div>
            </div>
          )}

          <div>
            <div className="text-[12px] font-bold uppercase tracking-wider text-[var(--text-tertiary)] mb-2">
              Recurring Motifs
            </div>
            <div className="flex flex-wrap gap-1.5">
              {xray.keywords.map((k) => (
                <span
                  key={k.word}
                  className="px-2.5 py-1 rounded-xl bg-[var(--bg-card-muted)] text-[12px] font-medium capitalize"
                >
                  {k.word}
                </span>
              ))}
            </div>
          </div>

          <div>
            <div className="text-[12px] font-bold uppercase tracking-wider text-[var(--text-tertiary)] mb-2">
              Previously in this book…
            </div>
            <div className="space-y-2">
              {xray.recapItems.map((r, i) => (
                <div key={i} className="p-3 rounded-2xl bg-[var(--bg-card-muted)]">
                  <div className="text-[12.5px] font-bold text-[var(--accent-teal)]">
                    {r.chapterTitle}
                  </div>
                  <p className="text-[13px] text-[var(--text-secondary)] mt-0.5 leading-snug">
                    {r.opening}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </GlassSheet>
  );
};

/* -------------------------------------------------------------------------- */
/* 3. Audiobook TTS + Ambient Soundscapes Sheet                               */
/* -------------------------------------------------------------------------- */

interface AudioDeckSheetProps {
  open: boolean;
  onClose: () => void;
  isPdf?: boolean;
  isSpeaking: boolean;
  isSynthesizing: boolean;
  currentSentenceText?: string;
  audiobookSettings: AudiobookSettings;
  onChangeAudiobookSettings: (next: AudiobookSettings) => void;
  cachedModels: Record<'kitten-nano' | 'kitten-mini', boolean>;
  loadProgress: LoadProgressEvent | null;
  ttsError: string | null;
  voices: SpeechSynthesisVoice[];
  selectedVoiceUri: string;
  sleepMinutesLeft: number | null;
  keepScreenAwake: boolean;
  onToggleKeepScreenAwake: () => void;
  onToggleSpeak: () => void;
  onStepSentence: (dir: -1 | 1) => void;
  onPreviewVoice: (voiceKey: string) => void;
  previewingVoiceKey: string | null;
  onChangeDeviceVoice: (uri: string) => void;
  onSetSleepTimer: (mins: number | null) => void;
  onExportAudiobookWav: () => void;
  exportProgress: { current: number; total: number } | null;
}

export const ReaderAudioSheet: React.FC<AudioDeckSheetProps> = ({
  open,
  onClose,
  isPdf = false,
  isSpeaking,
  isSynthesizing,
  currentSentenceText,
  audiobookSettings,
  onChangeAudiobookSettings,
  cachedModels,
  loadProgress,
  ttsError,
  voices,
  selectedVoiceUri,
  sleepMinutesLeft,
  keepScreenAwake,
  onToggleKeepScreenAwake,
  onToggleSpeak,
  onStepSentence,
  onPreviewVoice,
  previewingVoiceKey,
  onChangeDeviceVoice,
  onSetSleepTimer,
  onExportAudiobookWav,
  exportProgress,
}) => {
  const [volumes, setVolumes] = useState<Record<SoundscapeId, number>>(() =>
    ambience.getVolumes()
  );
  const [genderFilter, setGenderFilter] = useState<'all' | VoiceGender>('all');

  const updateVolume = (id: SoundscapeId, val: number) => {
    ambience.setVolume(id, val);
    setVolumes(ambience.getVolumes());
  };

  const updateAb = (patch: Partial<AudiobookSettings>) =>
    onChangeAudiobookSettings({ ...audiobookSettings, ...patch });

  const isKitten = audiobookSettings.engine !== 'device';
  const activeVoice = resolveVoiceForEngine(audiobookSettings.voiceKey, audiobookSettings.engine);

  const visibleKittenVoices = useMemo(
    () =>
      KITTEN_VOICES.filter((v) => {
        if (audiobookSettings.engine !== 'kitten-mini' && v.miniOnly) return false;
        if (genderFilter !== 'all' && v.gender !== genderFilter) return false;
        return true;
      }),
    [audiobookSettings.engine, genderFilter]
  );

  const wakeSupported = isWakeLockSupported();

  return (
    <GlassSheet open={open} onClose={onClose} title="Audiobook Studio">
      <div className="space-y-4">
        {/* Hero Audiobook Player Card */}
        <div className="p-4 rounded-3xl bg-gradient-to-br from-[var(--accent-teal)]/14 via-[var(--bg-card-muted)] to-[var(--bg-card-muted)] border border-[var(--accent-teal)]/20 space-y-3.5">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-10 h-10 rounded-2xl bg-[var(--accent-teal)] text-white flex items-center justify-center shrink-0 shadow-sm">
                {isSpeaking ? (
                  <div className="flex items-end gap-[2.5px] h-4">
                    <span className="w-[3px] h-full rounded-full bg-white eq-bar-1 origin-bottom" />
                    <span className="w-[3px] h-full rounded-full bg-white eq-bar-2 origin-bottom" />
                    <span className="w-[3px] h-full rounded-full bg-white eq-bar-3 origin-bottom" />
                  </div>
                ) : (
                  <Headphones size={20} weight="fill" />
                )}
              </div>
              <div className="min-w-0">
                <div className="text-[14.5px] font-bold truncate">
                  {isKitten ? `${activeVoice.name} · ${activeVoice.style}` : 'Device Voice'}
                </div>
                <div className="text-[11.5px] text-[var(--text-secondary)] truncate">
                  {isKitten
                    ? `${KITTEN_MODELS[audiobookSettings.engine as 'kitten-nano' | 'kitten-mini'].label} · ${
                        audiobookSettings.modulation === 'expressive'
                          ? 'Expressive Audiobook'
                          : audiobookSettings.modulation === 'calm'
                            ? 'Calm Storyteller'
                            : 'Neutral Pace'
                      }`
                    : 'Built-in browser speech synthesizer'}
                </div>
              </div>
            </div>

            {sleepMinutesLeft !== null && (
              <span className="text-[11px] font-semibold px-2.5 py-1 rounded-full bg-[var(--accent-teal-soft)] text-[var(--accent-teal)] shrink-0 flex items-center gap-1">
                <MoonStars size={12} weight="fill" />
                {sleepMinutesLeft}m
              </span>
            )}
          </div>

          {currentSentenceText && (
            <div className="px-3 py-2 rounded-2xl bg-[var(--bg-card)]/75 border border-[var(--border-hairline)] text-[12.5px] text-[var(--text-secondary)] line-clamp-2 italic">
              “{currentSentenceText}”
            </div>
          )}

          {/* Model Download / Init Progress */}
          {loadProgress && loadProgress.progress < 1 && (
            <div className="space-y-1.5 px-1">
              <div className="flex items-center justify-between text-[11.5px] font-semibold text-[var(--accent-teal)]">
                <span>{loadProgress.stage}</span>
                <span className="tabular-nums">{Math.round(loadProgress.progress * 100)}%</span>
              </div>
              <div className="h-1.5 w-full rounded-full bg-black/10 dark:bg-white/10 overflow-hidden">
                <div
                  className="h-full rounded-full bg-[var(--accent-teal)] transition-all duration-200"
                  style={{ width: `${Math.max(4, Math.round(loadProgress.progress * 100))}%` }}
                />
              </div>
            </div>
          )}

          {ttsError && (
            <div className="px-3 py-2 rounded-xl bg-red-500/12 text-red-500 text-[12px] font-medium">
              {ttsError}
            </div>
          )}

          {/* Transport Controls */}
          <div className="flex items-center justify-center gap-5 pt-0.5">
            <button
              type="button"
              onClick={() => onStepSentence(-1)}
              className="w-11 h-11 rounded-full bg-[var(--bg-card)] flex items-center justify-center glass-press cursor-pointer shadow-xs"
              aria-label="Previous sentence"
            >
              <SkipBack size={19} weight="fill" />
            </button>
            <button
              type="button"
              onClick={onToggleSpeak}
              className="w-14 h-14 rounded-full bg-[var(--accent-teal)] text-white flex items-center justify-center glass-press cursor-pointer shadow-lg"
              aria-label={isSpeaking ? 'Pause audiobook' : 'Start audiobook'}
            >
              {isSynthesizing && !isSpeaking ? (
                <div className="w-5 h-5 rounded-full border-2 border-white/40 border-t-white animate-spin" />
              ) : isSpeaking ? (
                <Pause size={24} weight="fill" />
              ) : (
                <Play size={24} weight="fill" />
              )}
            </button>
            <button
              type="button"
              onClick={() => onStepSentence(1)}
              className="w-11 h-11 rounded-full bg-[var(--bg-card)] flex items-center justify-center glass-press cursor-pointer shadow-xs"
              aria-label="Next sentence"
            >
              <SkipForward size={19} weight="fill" />
            </button>
          </div>
        </div>

        {/* KittenTTS 2 Engine Selector */}
        <div>
          <div className="flex items-center justify-between mb-2">
            <span className="text-[12px] font-semibold uppercase tracking-wider text-[var(--text-tertiary)]">
              Voice Engine
            </span>
            <span className="text-[11px] text-[var(--text-tertiary)]">
              Cached locally for offline reading
            </span>
          </div>
          <div className="grid grid-cols-3 gap-2">
            {(
              [
                {
                  id: 'kitten-nano' as TtsEngine,
                  title: 'Kitten 2 Nano',
                  sub: cachedModels['kitten-nano'] ? 'Cached ✓' : '17M · ~25 MB',
                },
                {
                  id: 'kitten-mini' as TtsEngine,
                  title: 'Kitten 2 Mini',
                  sub: cachedModels['kitten-mini'] ? 'Cached ✓' : '82M · ~54 MB',
                },
                {
                  id: 'device' as TtsEngine,
                  title: 'Device Voice',
                  sub: 'Instant OS',
                },
              ] as const
            ).map((opt) => {
              const selected = audiobookSettings.engine === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => updateAb({ engine: opt.id })}
                  className={`p-2.5 rounded-2xl border text-left cursor-pointer transition-all ${
                    selected
                      ? 'bg-[var(--accent-teal-soft)] border-[var(--accent-teal)] text-[var(--accent-teal)]'
                      : 'bg-[var(--bg-card-muted)] border-transparent'
                  }`}
                >
                  <div className="text-[12.5px] font-bold leading-tight">{opt.title}</div>
                  <div className="text-[10.5px] opacity-80 mt-0.5">{opt.sub}</div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Gender-Filtered Character Voices */}
        {isKitten ? (
          <div>
            <div className="flex items-center justify-between mb-2">
              <span className="text-[12px] font-semibold uppercase tracking-wider text-[var(--text-tertiary)]">
                Narrator Voices
              </span>
              <div className="flex gap-1 p-0.5 rounded-xl bg-[var(--bg-card-muted)]">
                {(['all', 'female', 'male'] as const).map((g) => (
                  <button
                    key={g}
                    type="button"
                    onClick={() => setGenderFilter(g)}
                    className={`px-2.5 py-0.5 rounded-lg text-[11px] font-semibold capitalize cursor-pointer ${
                      genderFilter === g
                        ? 'bg-[var(--bg-card)] text-[var(--accent-teal)] shadow-xs'
                        : 'text-[var(--text-secondary)]'
                    }`}
                  >
                    {g}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              {visibleKittenVoices.map((v) => {
                const selected = activeVoice.key === v.key;
                const isPreviewing = previewingVoiceKey === v.key;
                return (
                  <div
                    key={v.key}
                    className={`p-2.5 rounded-2xl border flex items-center justify-between gap-2 transition-colors ${
                      selected
                        ? 'bg-[var(--accent-teal-soft)] border-[var(--accent-teal)]'
                        : 'bg-[var(--bg-card-muted)] border-transparent'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => updateAb({ voiceKey: v.key })}
                      className="flex-1 min-w-0 text-left cursor-pointer"
                    >
                      <div className="flex items-center gap-1.5">
                        <span
                          className={`text-[13.5px] font-bold truncate ${
                            selected ? 'text-[var(--accent-teal)]' : ''
                          }`}
                        >
                          {v.name}
                        </span>
                        <span
                          className={`text-[9.5px] font-bold uppercase px-1.5 py-0.5 rounded-md ${
                            v.gender === 'female'
                              ? 'bg-pink-500/12 text-pink-600 dark:text-pink-300'
                              : 'bg-sky-500/12 text-sky-600 dark:text-sky-300'
                          }`}
                        >
                          {v.gender === 'female' ? 'F' : 'M'}
                        </span>
                      </div>
                      <div className="text-[11px] text-[var(--text-secondary)] truncate mt-0.5">
                        {v.style}
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        updateAb({ voiceKey: v.key });
                        onPreviewVoice(v.key);
                      }}
                      aria-label={`Preview ${v.name}`}
                      className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 cursor-pointer glass-press ${
                        isPreviewing
                          ? 'bg-[var(--accent-teal)] text-white'
                          : 'bg-[var(--bg-card)] text-[var(--accent-teal)]'
                      }`}
                    >
                      <SpeakerHigh size={14} weight={isPreviewing ? 'fill' : 'regular'} />
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        ) : (
          voices.length > 0 && (
            <select
              value={selectedVoiceUri}
              onChange={(e) => onChangeDeviceVoice(e.target.value)}
              className="w-full px-3 py-2.5 rounded-xl bg-[var(--bg-card-muted)] border border-[var(--border-hairline)] text-[13px] outline-none"
            >
              {voices.slice(0, 24).map((v) => (
                <option key={v.voiceURI} value={v.voiceURI}>
                  {v.name} ({v.lang})
                </option>
              ))}
            </select>
          )
        )}

        {/* Voice Modulation, Warmth & Speed */}
        <div className="p-3.5 rounded-3xl bg-[var(--bg-card-muted)] border border-[var(--border-hairline)] space-y-3">
          <div className="flex items-center gap-1.5 text-[13px] font-bold">
            <Sliders size={15} className="text-[var(--accent-teal)]" />
            <span>Voice Modulation & Pacing</span>
          </div>

          {/* Speed */}
          <div className="flex items-center justify-between gap-2">
            <span className="text-[12px] font-semibold text-[var(--text-secondary)]">Speed</span>
            <div className="flex gap-1">
              {[0.85, 1.0, 1.15, 1.3, 1.5].map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => updateAb({ rate: r })}
                  className={`px-2.5 py-1 rounded-lg text-[11.5px] font-semibold cursor-pointer tabular-nums ${
                    Math.abs(audiobookSettings.rate - r) < 0.04
                      ? 'bg-[var(--accent-teal)] text-white'
                      : 'bg-[var(--bg-card)]'
                  }`}
                >
                  {r}x
                </button>
              ))}
            </div>
          </div>

          {isKitten && (
            <>
              {/* Modulation Style */}
              <div className="flex items-center justify-between gap-2">
                <span className="text-[12px] font-semibold text-[var(--text-secondary)]">
                  Modulation
                </span>
                <div className="flex gap-1">
                  {(
                    [
                      { id: 'expressive' as TtsModulation, label: 'Expressive' },
                      { id: 'calm' as TtsModulation, label: 'Calm' },
                      { id: 'neutral' as TtsModulation, label: 'Steady' },
                    ] as const
                  ).map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => updateAb({ modulation: m.id })}
                      className={`px-2.5 py-1 rounded-lg text-[11.5px] font-semibold cursor-pointer ${
                        audiobookSettings.modulation === m.id
                          ? 'bg-[var(--accent-teal)] text-white'
                          : 'bg-[var(--bg-card)]'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Voice Warmth */}
              <div className="flex items-center justify-between gap-2">
                <span className="text-[12px] font-semibold text-[var(--text-secondary)]">
                  Tone Warmth
                </span>
                <div className="flex gap-1">
                  {(
                    [
                      { id: 'deep' as TtsWarmth, label: 'Deep' },
                      { id: 'natural' as TtsWarmth, label: 'Natural' },
                      { id: 'bright' as TtsWarmth, label: 'Bright' },
                    ] as const
                  ).map((w) => (
                    <button
                      key={w.id}
                      type="button"
                      onClick={() => updateAb({ warmth: w.id })}
                      className={`px-2.5 py-1 rounded-lg text-[11.5px] font-semibold cursor-pointer ${
                        audiobookSettings.warmth === w.id
                          ? 'bg-[var(--accent-teal)] text-white'
                          : 'bg-[var(--bg-card)]'
                      }`}
                    >
                      {w.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Dialogue Character Shift */}
              <div className="flex items-center justify-between pt-1">
                <div>
                  <div className="text-[12.5px] font-semibold">Dialogue Character Shift</div>
                  <div className="text-[11px] text-[var(--text-tertiary)]">
                    Subtle voice shift for quoted dialogue
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => updateAb({ dialogueShift: !audiobookSettings.dialogueShift })}
                  className={`w-11 h-6 rounded-full p-0.5 transition-colors cursor-pointer shrink-0 ${
                    audiobookSettings.dialogueShift
                      ? 'bg-[var(--accent-teal)]'
                      : 'bg-black/20 dark:bg-white/20'
                  }`}
                  aria-label="Toggle dialogue character shift"
                >
                  <div
                    className={`w-5 h-5 rounded-full bg-white shadow transition-transform ${
                      audiobookSettings.dialogueShift ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>
            </>
          )}
        </div>

        {/* Screen Wake Lock + Sleep Timer + WAV Audiobook Export */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between p-3 rounded-2xl bg-[var(--bg-card-muted)]">
            <div>
              <div className="text-[13px] font-bold flex items-center gap-1.5">
                <Sun size={15} weight="duotone" className="text-[var(--accent-teal)]" />
                Keep Screen Awake
              </div>
              <div className="text-[11px] text-[var(--text-secondary)]">
                {wakeSupported
                  ? 'Keep display on while listening & following along'
                  : 'Not supported in this browser'}
              </div>
            </div>
            <button
              type="button"
              disabled={!wakeSupported}
              onClick={onToggleKeepScreenAwake}
              className={`w-11 h-6 rounded-full p-0.5 transition-colors cursor-pointer disabled:opacity-40 ${
                keepScreenAwake ? 'bg-[var(--accent-teal)]' : 'bg-black/20 dark:bg-white/20'
              }`}
              aria-label="Toggle Keep Screen Awake"
            >
              <div
                className={`w-5 h-5 rounded-full bg-white shadow transition-transform ${
                  keepScreenAwake ? 'translate-x-5' : 'translate-x-0'
                }`}
              />
            </button>
          </div>

          <div className="flex items-center justify-between p-3 rounded-2xl bg-[var(--bg-card-muted)]">
            <span className="text-[12.5px] font-semibold text-[var(--text-secondary)]">
              Sleep Timer
            </span>
            <div className="flex gap-1.5">
              {[null, 15, 30, 45].map((m) => (
                <button
                  key={String(m)}
                  type="button"
                  onClick={() => onSetSleepTimer(m)}
                  className={`px-2.5 py-1 rounded-lg text-[12px] font-semibold cursor-pointer ${
                    sleepMinutesLeft === m
                      ? 'bg-[var(--accent-teal)] text-white'
                      : 'bg-[var(--bg-card)]'
                  }`}
                >
                  {m === null ? 'Off' : `${m}m`}
                </button>
              ))}
            </div>
          </div>

          {isKitten && (
            <button
              type="button"
              disabled={Boolean(exportProgress)}
              onClick={onExportAudiobookWav}
              className="w-full py-3 rounded-2xl bg-[var(--accent-teal-soft)] text-[var(--accent-teal)] border border-[var(--accent-teal)]/25 font-bold text-[13.5px] flex items-center justify-center gap-2 glass-press cursor-pointer disabled:opacity-70"
            >
              <DownloadSimple size={17} weight="bold" />
              {exportProgress
                ? `Rendering Audiobook (${exportProgress.current}/${exportProgress.total})…`
                : isPdf
                  ? 'Save PDF Page as Audio (.wav)'
                  : 'Save Chapter as Audiobook (.wav)'}
            </button>
          )}
        </div>

        {/* Ambient Soundscapes */}
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5 text-[14.5px] font-bold">
              <Waveform size={18} className="text-[var(--accent-teal)]" />
              <span>Offline Focus Ambience</span>
            </div>
            <button
              type="button"
              onClick={() => {
                ambience.stopAll();
                setVolumes(ambience.getVolumes());
              }}
              className="text-[12px] font-semibold text-[var(--accent-teal)] cursor-pointer"
            >
              Mute All
            </button>
          </div>

          <div className="space-y-2.5">
            {SOUNDSCAPES.map((sc) => (
              <div
                key={sc.id}
                className="p-3 rounded-2xl bg-[var(--bg-card-muted)] flex items-center gap-3"
              >
                <div className="w-[120px] shrink-0">
                  <div className="text-[13.5px] font-semibold leading-tight">{sc.label}</div>
                  <div className="text-[11px] text-[var(--text-tertiary)]">{sc.subtitle}</div>
                </div>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={volumes[sc.id] || 0}
                  onChange={(e) => updateVolume(sc.id, Number(e.target.value))}
                  className="flex-1 accent-[var(--accent-teal)]"
                  aria-label={`${sc.label} volume`}
                />
              </div>
            ))}
          </div>
        </div>
      </div>
    </GlassSheet>
  );
};

/* -------------------------------------------------------------------------- */
/* 4. In-Book Full Text Search Sheet                                          */
/* -------------------------------------------------------------------------- */

interface InBookSearchSheetProps {
  open: boolean;
  onClose: () => void;
  book: Book;
  pdfDoc?: PDFDocumentProxy | null;
  onJumpTo: (chapterIndex: number, paragraphIndex: number, pdfPage?: number) => void;
}

export const ReaderSearchSheet: React.FC<InBookSearchSheetProps> = ({
  open,
  onClose,
  book,
  pdfDoc,
  onJumpTo,
}) => {
  const [query, setQuery] = useState('');
  const [pdfMatches, setPdfMatches] = useState<{ pageNumber: number; snippet: string }[]>([]);
  const [searchingPdf, setSearchingPdf] = useState(false);
  const pageTextCacheRef = useRef<Map<number, string>>(new Map());
  const isPdf = book.sourceType === 'pdf';

  useEffect(() => {
    pageTextCacheRef.current.clear();
    setPdfMatches([]);
  }, [book.id, pdfDoc]);

  useEffect(() => {
    if (!open || !isPdf || !pdfDoc) return;
    const q = query.trim().toLowerCase();
    if (q.length < 2) {
      setPdfMatches([]);
      setSearchingPdf(false);
      return;
    }

    let cancelled = false;
    setSearchingPdf(true);
    const timer = window.setTimeout(async () => {
      const results: { pageNumber: number; snippet: string }[] = [];
      for (let p = 1; p <= pdfDoc.numPages; p++) {
        if (cancelled) return;
        let text = pageTextCacheRef.current.get(p);
        if (text === undefined) {
          try {
            const page = await pdfDoc.getPage(p);
            text = await extractCleanPdfPageText(page);
            pageTextCacheRef.current.set(p, text);
          } catch {
            text = '';
          }
        }
        const idx = text.toLowerCase().indexOf(q);
        if (idx !== -1) {
          const s = Math.max(0, idx - 32);
          const e = Math.min(text.length, idx + q.length + 76);
          results.push({
            pageNumber: p,
            snippet: (s > 0 ? '…' : '') + text.slice(s, e) + (e < text.length ? '…' : ''),
          });
          if (results.length >= 40) break;
        }
      }
      if (!cancelled) {
        setPdfMatches(results);
        setSearchingPdf(false);
      }
    }, 180);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [open, isPdf, pdfDoc, query]);

  const matches = useMemo(() => {
    if (isPdf) return [];
    const q = query.trim().toLowerCase();
    if (q.length < 2) return [];
    const list: { ci: number; pi: number; title: string; snippet: string }[] = [];
    for (let ci = 0; ci < book.chapters.length; ci++) {
      const ch = book.chapters[ci];
      for (let pi = 0; pi < ch.paragraphs.length; pi++) {
        const p = ch.paragraphs[pi];
        const idx = p.toLowerCase().indexOf(q);
        if (idx !== -1) {
          const s = Math.max(0, idx - 32);
          const e = Math.min(p.length, idx + q.length + 76);
          list.push({
            ci,
            pi,
            title: ch.title,
            snippet: (s > 0 ? '…' : '') + p.slice(s, e) + (e < p.length ? '…' : ''),
          });
          if (list.length >= 40) return list;
        }
      }
    }
    return list;
  }, [query, book, isPdf]);

  return (
    <GlassSheet open={open} onClose={onClose} title={isPdf ? 'Search in PDF' : 'Search in Book'}>
      <div className="space-y-3">
        <div className="flex items-center gap-2 px-3.5 py-2.5 rounded-2xl bg-[var(--bg-card-muted)] border border-[var(--border-hairline)]">
          <MagnifyingGlass size={18} className="text-[var(--text-secondary)]" />
          <input
            type="search"
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={`Search inside ${book.title}…`}
            className="w-full bg-transparent text-[15px] outline-none"
          />
        </div>

        <div className="space-y-2">
          {isPdf ? (
            <>
              {searchingPdf && (
                <div className="py-6 text-center text-[13px] text-[var(--text-secondary)]">
                  Searching PDF pages…
                </div>
              )}
              {!searchingPdf && query.trim().length >= 2 && pdfMatches.length === 0 && (
                <div className="py-8 text-center text-[13.5px] text-[var(--text-secondary)]">
                  No pages match “{query}”.
                </div>
              )}
              {pdfMatches.map((m, idx) => (
                <button
                  key={`pdf-match-${m.pageNumber}-${idx}`}
                  type="button"
                  onClick={() => {
                    onJumpTo(0, 0, m.pageNumber);
                    onClose();
                  }}
                  className="w-full p-3 rounded-2xl bg-[var(--bg-card-muted)] text-left cursor-pointer"
                >
                  <div className="text-[12px] font-bold text-[var(--accent-teal)]">
                    Page {m.pageNumber}
                  </div>
                  <div className="text-[13.5px] mt-0.5 leading-snug">{m.snippet}</div>
                </button>
              ))}
            </>
          ) : (
            <>
              {query.trim().length >= 2 && matches.length === 0 && (
                <div className="py-8 text-center text-[13.5px] text-[var(--text-secondary)]">
                  No passages match “{query}”.
                </div>
              )}
              {matches.map((m, idx) => (
                <button
                  key={`${m.ci}-${m.pi}-${idx}`}
                  type="button"
                  onClick={() => {
                    onJumpTo(m.ci, m.pi);
                    onClose();
                  }}
                  className="w-full p-3 rounded-2xl bg-[var(--bg-card-muted)] text-left cursor-pointer"
                >
                  <div className="text-[12px] font-bold text-[var(--accent-teal)]">{m.title}</div>
                  <div className="text-[13.5px] mt-0.5 leading-snug">{m.snippet}</div>
                </button>
              ))}
            </>
          )}
        </div>
      </div>
    </GlassSheet>
  );
};
