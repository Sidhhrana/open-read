import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  CaretDown,
  Check,
  Export,
  Funnel,
  Note,
  Trash,
  Cards,
  Sparkle,
} from '@phosphor-icons/react';
import type { Book, Highlight, HighlightColor, VocabItem } from '../types';
import { GlassPill, GlassSheet } from '../components/LiquidGlass';
import { BookCover } from '../components/BookCover';

interface NotesViewProps {
  books: Book[];
  highlights: Highlight[];
  vocab: VocabItem[];
  initialMode?: 'highlights' | 'vocab';
  onJumpToHighlight: (book: Book, highlight: Highlight) => void;
  onSaveHighlight: (h: Highlight) => Promise<void>;
  onDeleteHighlight: (id: string) => Promise<void>;
  onShareHighlight: (book: Book, highlight: Highlight) => void;
  onSaveVocab: (item: VocabItem) => Promise<void>;
  onDeleteVocab: (id: string) => Promise<void>;
}

const COLOR_BAR_MAP: Record<HighlightColor, string> = {
  yellow: '#FACC15',
  green: '#22C55E',
  cyan: '#38BDF8',
  purple: '#A855F7',
  pink: '#FB7185',
};

const COLOR_LIST: { id: HighlightColor; label: string }[] = [
  { id: 'yellow', label: 'Yellow' },
  { id: 'green', label: 'Green' },
  { id: 'cyan', label: 'Cyan' },
  { id: 'purple', label: 'Purple' },
  { id: 'pink', label: 'Pink' },
];

function formatDate(ts: number): string {
  return new Date(ts).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export const NotesView: React.FC<NotesViewProps> = ({
  books,
  highlights,
  vocab,
  initialMode = 'highlights',
  onJumpToHighlight,
  onSaveHighlight,
  onDeleteHighlight,
  onShareHighlight,
  onSaveVocab,
  onDeleteVocab,
}) => {
  const [subMode, setSubMode] = useState<'highlights' | 'vocab'>(initialMode);
  const [colorFilter, setColorFilter] = useState<HighlightColor | 'all'>('all');
  const [notesOnly, setNotesOnly] = useState(false);
  const [collapsedBookIds, setCollapsedBookIds] = useState<Set<string>>(new Set());

  const [showFilterSheet, setShowFilterSheet] = useState(false);
  const [showExportToast, setShowExportToast] = useState<string | null>(null);
  const [editingHl, setEditingHl] = useState<Highlight | null>(null);
  const [editNoteDraft, setEditNoteDraft] = useState('');
  const [editColorDraft, setEditColorDraft] = useState<HighlightColor>('yellow');
  const [flippedVocabId, setFlippedVocabId] = useState<string | null>(null);

  const bookMap = useMemo(() => {
    const m = new Map<string, Book>();
    books.forEach((b) => m.set(b.id, b));
    return m;
  }, [books]);

  const grouped = useMemo(() => {
    const filtered = highlights.filter((h) => {
      if (colorFilter !== 'all' && h.color !== colorFilter) return false;
      if (notesOnly && !h.note?.trim()) return false;
      return true;
    });

    const groups = new Map<string, Highlight[]>();
    filtered.forEach((h) => {
      const list = groups.get(h.bookId) || [];
      list.push(h);
      groups.set(h.bookId, list);
    });

    return [...groups.entries()]
      .map(([bookId, items]) => ({
        book: bookMap.get(bookId),
        items: items.sort((a, b) => a.chapterIndex - b.chapterIndex || a.paragraphIndex - b.paragraphIndex),
      }))
      .filter((g): g is { book: Book; items: Highlight[] } => Boolean(g.book));
  }, [highlights, bookMap, colorFilter, notesOnly]);

  const toggleCollapse = (bookId: string) => {
    setCollapsedBookIds((prev) => {
      const next = new Set(prev);
      if (next.has(bookId)) next.delete(bookId);
      else next.add(bookId);
      return next;
    });
  };

  const handleExportMarkdown = async () => {
    const lines: string[] = ['# Open Read — Notes & Highlights\n'];
    grouped.forEach(({ book, items }) => {
      lines.push(`## ${book.title} — *${book.author}*\n`);
      items.forEach((h) => {
        lines.push(`> ${h.text}`);
        if (h.note) lines.push(`- **Note:** ${h.note}`);
        lines.push(`- *${h.pageLabel} · ${formatDate(h.createdAt)}*\n`);
      });
    });
    const md = lines.join('\n');
    try {
      if (navigator.share) {
        await navigator.share({ title: 'Open Read Notes', text: md });
        setShowExportToast('Shared Markdown!');
      } else {
        await navigator.clipboard.writeText(md);
        setShowExportToast('Copied Markdown to clipboard!');
      }
    } catch {
      const blob = new Blob([md], { type: 'text/markdown' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'open-read-notes.md';
      a.click();
      setShowExportToast('Downloaded open-read-notes.md');
    }
    setTimeout(() => setShowExportToast(null), 2600);
  };

  const openEditor = (h: Highlight) => {
    setEditingHl(h);
    setEditNoteDraft(h.note || '');
    setEditColorDraft(h.color);
  };

  return (
    <div className="min-h-full pb-[118px] pt-safe">
      <div className="max-w-[460px] mx-auto px-4">
        {/* Top Floating Glass Action Pill */}
        <div className="flex items-center justify-between pt-2 pb-1">
          <div className="flex items-center gap-1.5">
            {subMode === 'vocab' && (
              <button
                type="button"
                onClick={() => setSubMode('highlights')}
                className="px-3 py-1.5 rounded-full liquid-glass text-[12.5px] font-semibold text-[var(--accent-teal)] cursor-pointer"
              >
                ← Highlights
              </button>
            )}
          </div>

          <GlassPill className="px-1.5 py-1 gap-0.5">
            <button
              type="button"
              onClick={() => setShowFilterSheet(true)}
              aria-label="Filter highlights or switch to vocabulary"
              className="w-9 h-9 rounded-full flex items-center justify-center text-[var(--accent-teal)] glass-press cursor-pointer"
            >
              <Funnel size={19} weight={colorFilter !== 'all' || notesOnly ? 'fill' : 'regular'} />
            </button>
            <button
              type="button"
              onClick={handleExportMarkdown}
              aria-label="Export all notes as Markdown"
              className="w-9 h-9 rounded-full flex items-center justify-center text-[var(--accent-teal)] glass-press cursor-pointer"
            >
              <Export size={19} weight="regular" />
            </button>
          </GlassPill>
        </div>

        {/* Title */}
        <div className="flex items-baseline justify-between mt-1 mb-4">
          <h1 className="text-[34px] font-bold tracking-[-0.028em] leading-[1.1]">
            {subMode === 'vocab' ? 'Vocab Vault' : 'Notes'}
          </h1>
          <button
            type="button"
            onClick={() => setSubMode((m) => (m === 'highlights' ? 'vocab' : 'highlights'))}
            className="text-[12.5px] font-semibold text-[var(--accent-teal)] flex items-center gap-1 cursor-pointer"
          >
            <Cards size={15} weight="duotone" />
            {subMode === 'highlights' ? `Vocab (${vocab.length})` : `Notes (${highlights.length})`}
          </button>
        </div>

        {showExportToast && (
          <div className="mb-3 px-4 py-2.5 rounded-2xl bg-[var(--accent-teal)] text-white text-[13px] font-semibold flex items-center gap-2 shadow-md">
            <Check size={16} weight="bold" />
            {showExportToast}
          </div>
        )}

        {subMode === 'vocab' ? (
          <div className="space-y-3">
            {vocab.length === 0 ? (
              <div className="bg-[var(--bg-card)] rounded-[22px] p-8 text-center border border-[var(--border-hairline)]">
                <Sparkle size={32} className="mx-auto text-[var(--accent-teal)] mb-2" />
                <div className="font-bold text-[16px]">No saved vocabulary yet</div>
                <p className="text-[13px] text-[var(--text-secondary)] mt-1">
                  Select any word while reading and tap “Define” to save flashcards here.
                </p>
              </div>
            ) : (
              vocab.map((item) => {
                const flipped = flippedVocabId === item.id;
                return (
                  <div
                    key={item.id}
                    onClick={() => setFlippedVocabId(flipped ? null : item.id)}
                    className="bg-[var(--bg-card)] rounded-[22px] p-4 border border-[var(--border-hairline)] shadow-[0_1px_12px_rgba(0,0,0,0.03)] cursor-pointer transition-all"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-[20px] font-bold tracking-tight capitalize">
                          {item.word}
                        </div>
                        <div className="text-[12.5px] text-[var(--text-secondary)]">
                          {item.phonetic} {item.partOfSpeech ? `· ${item.partOfSpeech}` : ''}
                        </div>
                      </div>
                      <span className="text-[11px] font-semibold px-2.5 py-1 rounded-full bg-[var(--accent-teal-soft)] text-[var(--accent-teal)]">
                        {flipped ? 'Tap to hide' : 'Tap to reveal'}
                      </span>
                    </div>

                    {flipped && (
                      <div className="mt-3 pt-3 border-t border-[var(--border-hairline)] space-y-2">
                        <p className="text-[14.5px] leading-relaxed">{item.definition}</p>
                        {item.example && (
                          <p className="text-[13px] italic text-[var(--text-secondary)]">
                            “{item.example}”
                          </p>
                        )}
                        <div className="flex items-center justify-between pt-1">
                          <span className="text-[11.5px] text-[var(--text-tertiary)]">
                            {item.bookTitle || 'Open Read'}
                          </span>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onSaveVocab({ ...item, mastery: Math.min(3, item.mastery + 1) });
                              }}
                              className="px-2.5 py-1 rounded-full bg-[#28CD41]/15 text-[#22a836] text-[12px] font-semibold cursor-pointer"
                            >
                              Mastered ({item.mastery}/3)
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onDeleteVocab(item.id);
                              }}
                              aria-label="Delete word"
                              className="p-1.5 text-red-500 cursor-pointer"
                            >
                              <Trash size={15} />
                            </button>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        ) : grouped.length === 0 ? (
          <div className="bg-[var(--bg-card)] rounded-[22px] p-8 text-center border border-[var(--border-hairline)]">
            <Note size={34} className="mx-auto text-[var(--text-tertiary)] mb-2" />
            <div className="font-bold text-[16px]">
              {highlights.length === 0 ? 'No notes yet' : 'No highlights match'}
            </div>
            <p className="text-[13px] text-[var(--text-secondary)] mt-1">
              Select text inside any book or PDF to highlight passages and add margin notes.
            </p>
          </div>
        ) : (
          <div className="space-y-5">
            {grouped.map(({ book, items }) => {
              const isCollapsed = collapsedBookIds.has(book.id);
              return (
                <section key={book.id}>
                  {/* Book Header Row */}
                  <button
                    type="button"
                    onClick={() => toggleCollapse(book.id)}
                    className="w-full flex items-center justify-between gap-3 mb-2.5 text-left cursor-pointer"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-[26px] shrink-0">
                        <BookCover book={book} size="xs" />
                      </div>
                      <div className="min-w-0">
                        <div className="text-[15.5px] font-bold tracking-tight truncate">
                          {book.title}
                        </div>
                        <div className="text-[12.5px] text-[var(--text-secondary)] truncate">
                          {book.author}
                        </div>
                      </div>
                    </div>
                    <CaretDown
                      size={16}
                      weight="bold"
                      className={`text-[var(--accent-teal)] shrink-0 transition-transform duration-200 ${
                        isCollapsed ? '-rotate-90' : ''
                      }`}
                    />
                  </button>

                  {/* Grouped Highlights Card */}
                  {!isCollapsed && (
                    <div className="bg-[var(--bg-card)] rounded-[20px] shadow-[0_1px_12px_rgba(0,0,0,0.03)] border border-[var(--border-hairline)] divide-y divide-[var(--border-hairline)] overflow-hidden">
                      {items.map((hl) => (
                        <button
                          key={hl.id}
                          type="button"
                          onClick={() => openEditor(hl)}
                          className="w-full text-left p-4 flex gap-3 hover:bg-black/[0.015] dark:hover:bg-white/[0.02] transition-colors cursor-pointer"
                        >
                          <div
                            className="w-[3.5px] rounded-full shrink-0 self-stretch"
                            style={{ backgroundColor: COLOR_BAR_MAP[hl.color] }}
                          />
                          <div className="flex-1 min-w-0">
                            <p className="text-[15px] leading-[1.42] font-normal text-[var(--text-primary)]">
                              {hl.text}
                            </p>

                            {hl.note && (
                              <div className="mt-2.5 flex items-start gap-2">
                                <Note
                                  size={16}
                                  weight="regular"
                                  className="text-[var(--text-secondary)] shrink-0 mt-0.5"
                                />
                                <p className="text-[13.5px] leading-[1.35] text-[var(--text-secondary)]">
                                  {hl.note}
                                </p>
                              </div>
                            )}

                            <div className="mt-2 text-[11.5px] text-[var(--text-tertiary)]">
                              {hl.pageLabel} · {formatDate(hl.createdAt)}
                            </div>
                          </div>
                        </button>
                      ))}
                    </div>
                  )}
                </section>
              );
            })}
          </div>
        )}
      </div>

      {/* Filter Sheet */}
      <GlassSheet
        open={showFilterSheet}
        onClose={() => setShowFilterSheet(false)}
        title="Filter Notes"
      >
        <div className="space-y-4">
          <div>
            <div className="text-[12.5px] font-semibold uppercase tracking-wider text-[var(--text-tertiary)] mb-2">
              Highlight Color
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setColorFilter('all')}
                className={`px-3.5 py-1.5 rounded-full text-[13px] font-semibold cursor-pointer ${
                  colorFilter === 'all'
                    ? 'bg-[var(--accent-teal)] text-white'
                    : 'bg-[var(--bg-card-muted)]'
                }`}
              >
                All
              </button>
              {COLOR_LIST.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setColorFilter(c.id)}
                  className={`px-3.5 py-1.5 rounded-full text-[13px] font-semibold flex items-center gap-1.5 cursor-pointer ${
                    colorFilter === c.id
                      ? 'bg-[var(--accent-teal)] text-white'
                      : 'bg-[var(--bg-card-muted)]'
                  }`}
                >
                  <span
                    className="w-3 h-3 rounded-full"
                    style={{ backgroundColor: COLOR_BAR_MAP[c.id] }}
                  />
                  {c.label}
                </button>
              ))}
            </div>
          </div>

          <button
            type="button"
            onClick={() => setNotesOnly((v) => !v)}
            className="w-full px-4 py-3 rounded-2xl bg-[var(--bg-card-muted)] flex items-center justify-between font-medium text-[15px] cursor-pointer"
          >
            <span>Only highlights with written notes</span>
            <span
              className={`w-6 h-6 rounded-full flex items-center justify-center ${
                notesOnly ? 'bg-[var(--accent-teal)] text-white' : 'bg-black/10 dark:bg-white/10'
              }`}
            >
              {notesOnly && <Check size={14} weight="bold" />}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setShowFilterSheet(false)}
            className="w-full py-3 rounded-2xl bg-[var(--accent-teal)] text-white font-semibold cursor-pointer"
          >
            Done
          </button>
        </div>
      </GlassSheet>

      {/* Edit / Inspect Highlight Sheet */}
      <GlassSheet
        open={Boolean(editingHl)}
        onClose={() => setEditingHl(null)}
        title="Highlight & Note"
      >
        {editingHl && (
          <div className="space-y-4">
            <div className="p-3.5 rounded-2xl bg-[var(--bg-card-muted)] flex gap-3">
              <div
                className="w-1 rounded-full shrink-0"
                style={{ backgroundColor: COLOR_BAR_MAP[editColorDraft] }}
              />
              <p className="text-[14.5px] leading-relaxed">{editingHl.text}</p>
            </div>

            <div className="flex items-center gap-2.5">
              {COLOR_LIST.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  aria-label={`Color ${c.label}`}
                  onClick={() => setEditColorDraft(c.id)}
                  className={`w-8 h-8 rounded-full cursor-pointer transition-transform ${
                    editColorDraft === c.id ? 'scale-110 ring-2 ring-offset-2 ring-[var(--accent-teal)]' : ''
                  }`}
                  style={{ backgroundColor: COLOR_BAR_MAP[c.id] }}
                />
              ))}
            </div>

            <textarea
              rows={3}
              placeholder="Write a personal note or reflection..."
              value={editNoteDraft}
              onChange={(e) => setEditNoteDraft(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-2xl bg-[var(--bg-card-muted)] border border-[var(--border-hairline)] text-[14.5px] outline-none focus:border-[var(--accent-teal)]"
            />

            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => {
                  const bk = bookMap.get(editingHl.bookId);
                  if (bk) {
                    setEditingHl(null);
                    onJumpToHighlight(bk, editingHl);
                  }
                }}
                className="py-3 rounded-2xl bg-[var(--bg-card-muted)] font-semibold text-[14px] flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <ArrowRight size={16} />
                Jump to Page
              </button>
              <button
                type="button"
                onClick={() => {
                  const bk = bookMap.get(editingHl.bookId);
                  if (bk) {
                    const updated = {
                      ...editingHl,
                      color: editColorDraft,
                      note: editNoteDraft.trim() || undefined,
                    };
                    setEditingHl(null);
                    onShareHighlight(bk, updated);
                  }
                }}
                className="py-3 rounded-2xl bg-[var(--bg-card-muted)] font-semibold text-[14px] flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Export size={16} />
                Share Quote
              </button>
            </div>

            <div className="flex gap-2.5">
              <button
                type="button"
                onClick={async () => {
                  await onDeleteHighlight(editingHl.id);
                  setEditingHl(null);
                }}
                className="px-4 py-3 rounded-2xl bg-red-500/12 text-red-500 font-semibold text-[14px] cursor-pointer"
              >
                Delete
              </button>
              <button
                type="button"
                onClick={async () => {
                  await onSaveHighlight({
                    ...editingHl,
                    color: editColorDraft,
                    note: editNoteDraft.trim() || undefined,
                  });
                  setEditingHl(null);
                }}
                className="flex-1 py-3 rounded-2xl bg-[var(--accent-teal)] text-white font-semibold text-[15px] cursor-pointer"
              >
                Save Changes
              </button>
            </div>
          </div>
        )}
      </GlassSheet>
    </div>
  );
};
