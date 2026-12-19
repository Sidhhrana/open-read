import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowCounterClockwise,
  Lightning,
  Pause,
  Play,
  X,
} from '@phosphor-icons/react';
import type { Book } from '../types';
import { getPdfBlob } from '../lib/db';
import { extractCleanPdfPageText, loadPdfFromBlob } from '../lib/pdfRenderer';
import { GlassCircleButton } from './LiquidGlass';

interface SpeedReaderModalProps {
  open: boolean;
  onClose: () => void;
  book: Book | null;
  startChapterIndex?: number;
  startParagraphIndex?: number;
}

export const SpeedReaderModal: React.FC<SpeedReaderModalProps> = ({
  open,
  onClose,
  book,
  startChapterIndex = 0,
  startParagraphIndex = 0,
}) => {
  const [wpm, setWpm] = useState(360);
  const [playing, setPlaying] = useState(false);
  const [wordIndex, setWordIndex] = useState(0);

  const [pdfWords, setPdfWords] = useState<string[]>([]);

  const chapterWords = useMemo(() => {
    if (!book) return [];
    const list: string[] = [];
    for (let ci = startChapterIndex; ci < book.chapters.length; ci++) {
      const ch = book.chapters[ci];
      const pStart = ci === startChapterIndex ? startParagraphIndex : 0;
      for (let pi = pStart; pi < ch.paragraphs.length; pi++) {
        const tokens = ch.paragraphs[pi].split(/\s+/).filter(Boolean);
        list.push(...tokens);
      }
      if (list.length > 6000) break; // keep snappy
    }
    return list;
  }, [book, startChapterIndex, startParagraphIndex]);

  useEffect(() => {
    if (!open || !book || book.sourceType !== 'pdf' || chapterWords.length > 0) {
      setPdfWords([]);
      return;
    }
    let cancelled = false;
    getPdfBlob(book.id)
      .then((blob) => (blob && !cancelled ? loadPdfFromBlob(blob) : null))
      .then(async (doc) => {
        if (!doc || cancelled) return;
        const collected: string[] = [];
        const startPage = Math.max(1, book.currentPdfPage || 1);
        for (let p = startPage; p <= doc.numPages && collected.length < 6000; p++) {
          if (cancelled) return;
          const page = await doc.getPage(p);
          const text = await extractCleanPdfPageText(page);
          collected.push(...text.split(/\s+/).filter(Boolean));
        }
        if (!cancelled) setPdfWords(collected);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [open, book, chapterWords.length]);

  const words = chapterWords.length > 0 ? chapterWords : pdfWords;

  useEffect(() => {
    if (open) {
      setWordIndex(0);
      setPlaying(false);
    } else {
      setPlaying(false);
    }
  }, [open, book?.id, startChapterIndex, startParagraphIndex]);

  useEffect(() => {
    if (!open || !playing || words.length === 0) return;
    const currentWord = words[wordIndex] || '';
    const baseMs = 60000 / wpm;
    const multiplier = /[.!?]["”’']?$/.test(currentWord)
      ? 2.1
      : /[,;:—–]$/.test(currentWord)
        ? 1.45
        : currentWord.length > 9
          ? 1.2
          : 1;

    const timer = window.setTimeout(() => {
      setWordIndex((prev) => {
        if (prev + 1 >= words.length) {
          setPlaying(false);
          return prev;
        }
        return prev + 1;
      });
    }, baseMs * multiplier);

    return () => window.clearTimeout(timer);
  }, [open, playing, wordIndex, wpm, words]);

  if (!open || !book) return null;

  const activeWord = words[wordIndex] || 'Ready';
  const orpIdx = activeWord.length <= 1 ? 0 : activeWord.length <= 5 ? 1 : Math.floor(activeWord.length * 0.32);
  const pre = activeWord.slice(0, orpIdx);
  const focal = activeWord.slice(orpIdx, orpIdx + 1);
  const post = activeWord.slice(orpIdx + 1);

  return (
    <div className="fixed inset-0 z-50 bg-[#0B0D12] text-[#F5F5F7] flex flex-col justify-between pt-safe pb-safe px-5">
      {/* Top Bar */}
      <div className="flex items-center justify-between pt-2">
        <GlassCircleButton readerMode readerDark onClick={onClose} aria-label="Close speed reader">
          <X size={20} weight="bold" />
        </GlassCircleButton>
        <div className="text-center px-3">
          <div className="text-[12px] font-semibold text-[#2AC3C7] flex items-center justify-center gap-1">
            <Lightning size={13} weight="fill" />
            HYPER-READ RSVP
          </div>
          <div className="text-[14px] font-semibold truncate max-w-[200px]">{book.title}</div>
        </div>
        <div className="w-11" />
      </div>

      {/* ORP Focal Stage */}
      <div className="flex flex-col items-center justify-center my-auto">
        <div className="w-full max-w-[380px] rounded-[28px] bg-white/[0.06] border border-white/15 py-14 px-6 relative">
          {/* Focal alignment reticles */}
          <div className="absolute left-1/2 top-4 bottom-4 w-[1px] -translate-x-1/2 bg-white/10 pointer-events-none" />
          <div className="flex items-center justify-center text-[36px] sm:text-[42px] font-semibold tracking-tight font-mono select-none">
            <span className="flex-1 text-right text-white/90">{pre}</span>
            <span className="text-[#FF4D4F] font-bold">{focal}</span>
            <span className="flex-1 text-left text-white/90">{post}</span>
          </div>
        </div>
        <div className="mt-4 text-[13px] text-white/55 tabular-nums">
          Word {wordIndex + 1} of {words.length.toLocaleString()} ·{' '}
          {Math.round(((wordIndex + 1) / Math.max(1, words.length)) * 100)}%
        </div>
      </div>

      {/* Controls */}
      <div className="max-w-[420px] w-full mx-auto space-y-5 pb-4">
        <input
          type="range"
          min={0}
          max={Math.max(0, words.length - 1)}
          value={wordIndex}
          onChange={(e) => setWordIndex(Number(e.target.value))}
          className="w-full accent-[#2AC3C7]"
        />

        <div className="flex items-center justify-between gap-4 bg-white/[0.07] rounded-2xl px-4 py-3 border border-white/10">
          <span className="text-[13px] font-semibold text-white/75">Speed</span>
          <input
            type="range"
            min={180}
            max={850}
            step={20}
            value={wpm}
            onChange={(e) => setWpm(Number(e.target.value))}
            className="flex-1 accent-[#2AC3C7]"
          />
          <span className="text-[14px] font-bold tabular-nums text-[#2AC3C7] w-[72px] text-right">
            {wpm} WPM
          </span>
        </div>

        <div className="flex items-center justify-center gap-5">
          <button
            type="button"
            onClick={() => setWordIndex((w) => Math.max(0, w - 15))}
            className="w-12 h-12 rounded-full bg-white/10 flex items-center justify-center glass-press cursor-pointer"
            aria-label="Rewind 15 words"
          >
            <ArrowCounterClockwise size={20} />
          </button>

          <button
            type="button"
            onClick={() => setPlaying((p) => !p)}
            className="w-16 h-16 rounded-full bg-[#2AC3C7] text-[#081214] flex items-center justify-center shadow-lg glass-press cursor-pointer"
            aria-label={playing ? 'Pause' : 'Play'}
          >
            {playing ? <Pause size={26} weight="fill" /> : <Play size={26} weight="fill" />}
          </button>

          <button
            type="button"
            onClick={() => setWpm((v) => (v >= 700 ? 250 : v + 100))}
            className="w-12 h-12 rounded-full bg-white/10 text-[12px] font-bold flex items-center justify-center glass-press cursor-pointer"
          >
            +100
          </button>
        </div>
      </div>
    </div>
  );
};
