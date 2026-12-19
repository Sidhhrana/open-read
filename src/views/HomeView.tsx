import React, { useMemo, useState } from 'react';
import {
  BookOpen,
  CheckCircle,
  Clock,
  DotsThree,
  Export,
  FilePdf,
  Flame,
  Lightning,
  Sparkle,
  Cards,
} from '@phosphor-icons/react';
import type { AppStats, Book, VocabItem } from '../types';
import { computeStreak, shiftDateKey } from '../lib/db';
import { GlassCircleButton } from '../components/LiquidGlass';
import { BookCover } from '../components/BookCover';

interface HomeViewProps {
  books: Book[];
  stats: AppStats;
  vocab: VocabItem[];
  onOpenBook: (book: Book) => void;
  onOpenSettings: () => void;
  onShareFinished: (book: Book) => void;
  onOpenSpeedReader: (book: Book) => void;
  onOpenVocab: () => void;
  onQuickImportPdf: () => void;
}

function formatTotalTime(seconds: number): string {
  const totalMins = Math.floor(seconds / 60);
  const h = Math.floor(totalMins / 60);
  const m = totalMins % 60;
  if (h === 0) return `${m}m`;
  return `${h}h ${m}m`;
}

function formatHoursMinutesVerbose(seconds: number): string {
  const totalMins = Math.round(seconds / 60);
  const h = Math.floor(totalMins / 60);
  const m = totalMins % 60;
  if (h === 0) return `${m} min`;
  if (m === 0) return `${h} hr`;
  return `${h} hr, ${m} min`;
}

export const HomeView: React.FC<HomeViewProps> = ({
  books,
  stats,
  vocab,
  onOpenBook,
  onOpenSettings,
  onShareFinished,
  onOpenSpeedReader,
  onOpenVocab,
  onQuickImportPdf,
}) => {
  const [selectedBarIdx, setSelectedBarIdx] = useState<number | null>(null);

  const streak = useMemo(() => computeStreak(stats), [stats]);
  const finishedBooks = useMemo(
    () =>
      books
        .filter((b) => b.finished)
        .sort((a, b) => (b.finishedAt || b.lastOpenedAt) - (a.finishedAt || a.lastOpenedAt)),
    [books]
  );
  const lastFinished = finishedBooks[0] || null;

  const continueReading = useMemo(() => {
    const active = books
      .filter((b) => !b.finished)
      .sort((a, b) => b.lastOpenedAt - a.lastOpenedAt);
    return active.length > 0 ? active : books;
  }, [books]);

  const sevenDays = useMemo(() => {
    const letters = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
    const arr: { key: string; label: string; seconds: number; isToday: boolean }[] = [];
    for (let ago = 6; ago >= 0; ago--) {
      const d = new Date();
      d.setHours(12, 0, 0, 0);
      d.setDate(d.getDate() - ago);
      const key = shiftDateKey(ago);
      arr.push({
        key,
        label: letters[d.getDay()],
        seconds: stats.dailyLogs[key] || 0,
        isToday: ago === 0,
      });
    }
    return arr;
  }, [stats.dailyLogs]);

  const todaySeconds = sevenDays[sevenDays.length - 1]?.seconds || 0;
  const sevenDayTotal = sevenDays.reduce((s, d) => s + d.seconds, 0);
  const maxDaySeconds = Math.max(
    stats.dailyGoalMinutes * 60,
    ...sevenDays.map((d) => d.seconds),
    60
  );

  const leadBook =
    continueReading.find((b) => b.sourceType !== 'pdf') ||
    books.find((b) => b.sourceType !== 'pdf') ||
    continueReading[0] ||
    books[0];

  return (
    <div className="min-h-full pb-[118px] pt-safe">
      <div className="max-w-[460px] mx-auto px-4">
        {/* Top Floating Glass Bar */}
        <div className="flex items-center justify-end pt-2 pb-1">
          <GlassCircleButton
            aria-label="Reading settings and backup"
            onClick={onOpenSettings}
          >
            <DotsThree size={24} weight="bold" />
          </GlassCircleButton>
        </div>

        {/* Large iOS Header */}
        <h1 className="text-[34px] font-bold tracking-[-0.028em] leading-[1.1] mt-1 mb-4">
          Home
        </h1>

        {/* Reading Section */}
        <h2 className="text-[20px] font-bold tracking-[-0.015em] mb-2.5">Reading</h2>
        <div className="grid grid-cols-3 gap-2.5 mb-3.5">
          {/* Streak Card */}
          <button
            type="button"
            onClick={onOpenSettings}
            className="bg-[var(--bg-card)] rounded-[20px] px-3 py-3.5 text-left shadow-[0_1px_12px_rgba(0,0,0,0.03)] border border-[var(--border-hairline)] glass-press cursor-pointer"
          >
            <Flame size={20} weight="fill" className="text-[#F97316]" />
            <div className="text-[22px] font-bold tracking-tight tabular-nums mt-2 leading-none">
              {streak}
            </div>
            <div className="text-[11.5px] text-[var(--text-secondary)] mt-1 leading-tight">
              days in a row
            </div>
          </button>

          {/* Time Read Card */}
          <button
            type="button"
            onClick={onOpenSettings}
            className="bg-[var(--bg-card)] rounded-[20px] px-3 py-3.5 text-left shadow-[0_1px_12px_rgba(0,0,0,0.03)] border border-[var(--border-hairline)] glass-press cursor-pointer"
          >
            <Clock size={20} weight="fill" className="text-[#0A84FF]" />
            <div className="text-[18px] sm:text-[21px] font-bold tracking-[-0.03em] tabular-nums mt-2 leading-none whitespace-nowrap">
              {formatTotalTime(stats.totalSecondsRead)}
            </div>
            <div className="text-[11.5px] text-[var(--text-secondary)] mt-1 leading-tight">
              time read
            </div>
          </button>

          {/* Finished Card */}
          <button
            type="button"
            onClick={onOpenSettings}
            className="bg-[var(--bg-card)] rounded-[20px] px-3 py-3.5 text-left shadow-[0_1px_12px_rgba(0,0,0,0.03)] border border-[var(--border-hairline)] glass-press cursor-pointer"
          >
            <div className="w-5 h-5 rounded-full bg-[#28CD41] flex items-center justify-center text-white">
              <CheckCircle size={15} weight="fill" />
            </div>
            <div className="text-[22px] font-bold tracking-tight tabular-nums mt-2 leading-none">
              {finishedBooks.length}
            </div>
            <div className="text-[11.5px] text-[var(--text-secondary)] mt-1 leading-tight">
              finished
            </div>
          </button>
        </div>

        {/* Today Card */}
        <div className="bg-[var(--bg-card)] rounded-[22px] p-4 shadow-[0_1px_14px_rgba(0,0,0,0.035)] border border-[var(--border-hairline)] mb-3.5">
          <div className="flex items-center justify-between mb-2">
            <div className="flex items-center gap-1.5 text-[15px] font-semibold">
              <BookOpen size={17} weight="duotone" className="text-[var(--accent-teal)]" />
              <span>Today</span>
            </div>
            {selectedBarIdx !== null ? (
              <span className="text-[11.5px] font-medium px-2 py-0.5 rounded-full bg-[var(--accent-teal-soft)] text-[var(--accent-teal)]">
                {sevenDays[selectedBarIdx].label}:{' '}
                {formatHoursMinutesVerbose(sevenDays[selectedBarIdx].seconds)}
              </span>
            ) : (
              <span className="text-[11px] font-medium text-[var(--text-tertiary)]">
                Goal {stats.dailyGoalMinutes}m
              </span>
            )}
          </div>

          <div className="flex items-end justify-between gap-3">
            <div className="min-w-0">
              <div className="text-[26px] font-bold tracking-[-0.02em] leading-tight tabular-nums">
                {formatHoursMinutesVerbose(todaySeconds)}
              </div>
              <div className="text-[13px] text-[var(--text-secondary)] mt-0.5">
                read today
              </div>
              <div className="text-[11.5px] text-[var(--text-tertiary)] mt-3 tabular-nums">
                Last 7 days: {formatHoursMinutesVerbose(sevenDayTotal)}
              </div>
            </div>

            {/* 7-day vertical rounded bar chart */}
            <div className="flex items-end gap-[7px] h-[76px] pt-2 shrink-0">
              {sevenDays.map((day, idx) => {
                const barPx =
                  day.seconds === 0
                    ? 5
                    : Math.max(8, Math.round(Math.min(1, day.seconds / maxDaySeconds) * 52));
                const isHighlighted = day.isToday || selectedBarIdx === idx;
                return (
                  <button
                    key={day.key}
                    type="button"
                    onClick={() =>
                      setSelectedBarIdx((prev) => (prev === idx ? null : idx))
                    }
                    className="flex flex-col items-center gap-1.5 cursor-pointer group"
                    aria-label={`${day.label}: ${formatHoursMinutesVerbose(day.seconds)}`}
                  >
                    <div className="h-[52px] flex items-end">
                      <div
                        className={`w-[12px] rounded-full transition-all duration-300 ${
                          day.seconds === 0
                            ? 'bg-black/10 dark:bg-white/12'
                            : day.isToday
                              ? 'bg-[var(--accent-teal)]'
                              : isHighlighted
                                ? 'bg-[var(--accent-teal)]/80'
                                : 'bg-[#B3DCDF] dark:bg-[#1E4A4D]'
                        }`}
                        style={{ height: `${barPx}px` }}
                      />
                    </div>
                    <span
                      className={`text-[10px] font-medium leading-none ${
                        day.isToday
                          ? 'text-[var(--text-primary)] font-bold'
                          : 'text-[var(--text-tertiary)]'
                      }`}
                    >
                      {day.label}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Last Finished Card */}
        {lastFinished && (
          <div className="bg-[var(--bg-card)] rounded-[22px] p-3.5 shadow-[0_1px_14px_rgba(0,0,0,0.035)] border border-[var(--border-hairline)] mb-5 flex items-center gap-3.5">
            <button
              type="button"
              onClick={() => onOpenBook(lastFinished)}
              className="w-[54px] shrink-0 glass-press cursor-pointer"
            >
              <BookCover book={lastFinished} size="sm" />
            </button>

            <button
              type="button"
              onClick={() => onOpenBook(lastFinished)}
              className="flex-1 min-w-0 text-left cursor-pointer"
            >
              <div className="flex items-center gap-1 text-[#28CD41] text-[12.5px] font-semibold">
                <CheckCircle size={14} weight="fill" />
                <span>Last Finished</span>
              </div>
              <div className="text-[16px] font-bold leading-snug tracking-tight mt-0.5 line-clamp-2">
                {lastFinished.title}
              </div>
              <div className="text-[13px] text-[var(--text-secondary)] truncate mt-0.5">
                {lastFinished.author}
              </div>
            </button>

            <button
              type="button"
              onClick={() => onShareFinished(lastFinished)}
              aria-label="Share finished book card"
              className="w-10 h-10 rounded-full flex items-center justify-center text-[var(--accent-teal)] hover:bg-[var(--accent-teal-soft)] glass-press cursor-pointer shrink-0"
            >
              <Export size={20} weight="regular" />
            </button>
          </div>
        )}

        {/* Continue Reading Shelf */}
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-[20px] font-bold tracking-[-0.015em]">
            Continue Reading
          </h2>
          <button
            type="button"
            onClick={onQuickImportPdf}
            className="px-3 py-1 rounded-full liquid-glass text-[12px] font-semibold text-[var(--accent-teal)] flex items-center gap-1.5 glass-press cursor-pointer"
          >
            <FilePdf size={14} weight="fill" />
            Import PDF
          </button>
        </div>
        {continueReading.length === 0 ? (
          <div className="bg-[var(--bg-card)] rounded-[22px] p-6 border border-[var(--border-hairline)] text-center shadow-[0_1px_12px_rgba(0,0,0,0.03)]">
            <FilePdf size={30} weight="duotone" className="mx-auto text-[var(--accent-teal)] mb-2" />
            <div className="text-[15.5px] font-bold">Nothing on your shelf yet</div>
            <p className="text-[12.5px] text-[var(--text-secondary)] mt-1 max-w-[260px] mx-auto">
              Import a PDF, EPUB, or text file from your iPhone to start reading and tracking progress.
            </p>
            <button
              type="button"
              onClick={onQuickImportPdf}
              className="mt-3.5 px-5 py-2.5 rounded-full bg-[var(--accent-teal)] text-white text-[13.5px] font-semibold glass-press cursor-pointer"
            >
              + Load PDF or Book
            </button>
          </div>
        ) : (
          <div className="flex gap-3.5 overflow-x-auto no-scrollbar pb-2 -mx-4 px-4">
            {continueReading.map((book) => {
              const pct = Math.round(book.progress * 100);
              const subLabel =
                book.sourceType === 'pdf' && book.pdfTotalPages
                  ? `p. ${book.currentPdfPage || 1}/${book.pdfTotalPages}`
                  : `${pct}%`;
              return (
                <button
                  key={book.id}
                  type="button"
                  onClick={() => onOpenBook(book)}
                  className="w-[126px] shrink-0 text-left glass-press cursor-pointer group"
                >
                  <BookCover book={book} size="md" showFinishedBadge />
                  <div className="mt-2 flex items-center justify-between gap-1">
                    <div className="text-[13px] font-semibold leading-tight line-clamp-1">
                      {book.title}
                    </div>
                    <span className="text-[10.5px] font-semibold text-[var(--text-tertiary)] shrink-0 tabular-nums">
                      {subLabel}
                    </span>
                  </div>
                  <div className="mt-1 h-[3px] w-full rounded-full bg-black/8 dark:bg-white/10 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-[var(--accent-teal)]"
                      style={{ width: `${Math.max(4, pct)}%` }}
                    />
                  </div>
                </button>
              );
            })}
          </div>
        )}

        {/* Bonus Powerups Below the Fold */}
        <div className="mt-6">
          <div className="flex items-center gap-1.5 mb-2.5">
            <Sparkle size={16} weight="fill" className="text-[var(--accent-teal)]" />
            <h2 className="text-[17px] font-bold tracking-tight">Reading Lab</h2>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            {leadBook ? (
              <button
                type="button"
                onClick={() => onOpenSpeedReader(leadBook)}
                className="bg-[var(--bg-card)] rounded-[20px] p-3.5 text-left border border-[var(--border-hairline)] shadow-sm glass-press cursor-pointer"
              >
                <div className="w-8 h-8 rounded-full bg-[var(--accent-teal-soft)] text-[var(--accent-teal)] flex items-center justify-center mb-2">
                  <Lightning size={17} weight="fill" />
                </div>
                <div className="text-[14px] font-bold">Hyper-Read</div>
                <div className="text-[11.5px] text-[var(--text-secondary)] mt-0.5 line-clamp-1">
                  RSVP jet mode · {leadBook.title}
                </div>
              </button>
            ) : (
              <button
                type="button"
                onClick={onQuickImportPdf}
                className="bg-[var(--bg-card)] rounded-[20px] p-3.5 text-left border border-[var(--border-hairline)] shadow-sm glass-press cursor-pointer"
              >
                <div className="w-8 h-8 rounded-full bg-[var(--accent-teal-soft)] text-[var(--accent-teal)] flex items-center justify-center mb-2">
                  <FilePdf size={17} weight="fill" />
                </div>
                <div className="text-[14px] font-bold">Add Document</div>
                <div className="text-[11.5px] text-[var(--text-secondary)] mt-0.5">
                  PDF, EPUB, TXT or MD
                </div>
              </button>
            )}

            <button
              type="button"
              onClick={onOpenVocab}
              className="bg-[var(--bg-card)] rounded-[20px] p-3.5 text-left border border-[var(--border-hairline)] shadow-sm glass-press cursor-pointer"
            >
              <div className="w-8 h-8 rounded-full bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center mb-2">
                <Cards size={17} weight="fill" />
              </div>
              <div className="text-[14px] font-bold">Vocab Vault</div>
              <div className="text-[11.5px] text-[var(--text-secondary)] mt-0.5">
                {vocab.length} saved flashcards
              </div>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
