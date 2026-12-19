import React, { useEffect, useMemo, useRef, useState } from 'react';
import { MagnifyingGlass, Note, BookOpen, Cards, X } from '@phosphor-icons/react';
import type { Book, Highlight, VocabItem } from '../types';
import { BookCover } from './BookCover';

interface SearchOverlayProps {
  open: boolean;
  onClose: () => void;
  books: Book[];
  highlights: Highlight[];
  vocab: VocabItem[];
  onOpenBookAt: (book: Book, chapterIndex?: number, paragraphIndex?: number, pdfPage?: number) => void;
}

interface TextMatch {
  book: Book;
  chapterIndex: number;
  paragraphIndex: number;
  chapterTitle: string;
  snippet: string;
}

export const SearchOverlay: React.FC<SearchOverlayProps> = ({
  open,
  onClose,
  books,
  highlights,
  vocab,
  onOpenBookAt,
}) => {
  const [query, setQuery] = useState('');
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open) {
      setTimeout(() => inputRef.current?.focus(), 80);
    } else {
      setQuery('');
    }
  }, [open]);

  const bookMap = useMemo(() => {
    const m = new Map<string, Book>();
    books.forEach((b) => m.set(b.id, b));
    return m;
  }, [books]);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return null;

    const matchedBooks = books.filter(
      (b) => b.title.toLowerCase().includes(q) || b.author.toLowerCase().includes(q)
    );

    const matchedHighlights = highlights.filter(
      (h) =>
        h.text.toLowerCase().includes(q) ||
        (h.note && h.note.toLowerCase().includes(q))
    );

    const matchedVocab = vocab.filter(
      (v) =>
        v.word.toLowerCase().includes(q) || v.definition.toLowerCase().includes(q)
    );

    // Search full text across books (capped at 20 fast matches)
    const textMatches: TextMatch[] = [];
    if (q.length >= 3) {
      outer: for (const book of books) {
        for (let ci = 0; ci < book.chapters.length; ci++) {
          const ch = book.chapters[ci];
          for (let pi = 0; pi < ch.paragraphs.length; pi++) {
            const p = ch.paragraphs[pi];
            const idx = p.toLowerCase().indexOf(q);
            if (idx !== -1) {
              const start = Math.max(0, idx - 36);
              const end = Math.min(p.length, idx + q.length + 72);
              const snippet =
                (start > 0 ? '…' : '') +
                p.slice(start, end) +
                (end < p.length ? '…' : '');
              textMatches.push({
                book,
                chapterIndex: ci,
                paragraphIndex: pi,
                chapterTitle: ch.title,
                snippet,
              });
              if (textMatches.length >= 18) break outer;
            }
          }
        }
      }
    }

    return { matchedBooks, matchedHighlights, matchedVocab, textMatches };
  }, [query, books, highlights, vocab]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 bg-[var(--bg-canvas)]/92 backdrop-blur-2xl flex flex-col pt-safe pb-safe">
      <div className="max-w-[460px] w-full mx-auto px-4 pt-2 flex flex-col flex-1 min-h-0">
        {/* Search Input Pill */}
        <div className="flex items-center gap-2.5 mb-4">
          <div className="flex-1 liquid-glass rounded-full px-4 py-2.5 flex items-center gap-2.5">
            <MagnifyingGlass size={19} className="text-[var(--text-secondary)] shrink-0" />
            <input
              ref={inputRef}
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search books, quotes, notes, full text…"
              className="w-full bg-transparent text-[15.5px] outline-none placeholder:text-[var(--text-tertiary)]"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                className="text-[var(--text-tertiary)] cursor-pointer"
                aria-label="Clear query"
              >
                <X size={16} weight="bold" />
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-2 rounded-full liquid-glass text-[14px] font-semibold text-[var(--accent-teal)] glass-press cursor-pointer"
          >
            Cancel
          </button>
        </div>

        <div className="flex-1 overflow-y-auto no-scrollbar pb-8 space-y-5">
          {!results ? (
            <div className="space-y-4">
              {books.length === 0 ? (
                <div className="text-center py-12 text-[14px] text-[var(--text-secondary)]">
                  Your library is empty. Import a PDF, EPUB, or document to search across its full text and notes.
                </div>
              ) : (
                <>
                  <div className="text-[13px] font-semibold uppercase tracking-wider text-[var(--text-tertiary)]">
                    Quick Jump
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    {books.slice(0, 4).map((b) => (
                      <button
                        key={b.id}
                        type="button"
                        onClick={() => {
                          onClose();
                          onOpenBookAt(b);
                        }}
                        className="p-3 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-hairline)] flex items-center gap-2.5 text-left glass-press cursor-pointer"
                      >
                        <div className="w-9 shrink-0">
                          <BookCover book={b} size="xs" />
                        </div>
                        <div className="min-w-0">
                          <div className="text-[13.5px] font-bold truncate">{b.title}</div>
                          <div className="text-[11.5px] text-[var(--text-secondary)] truncate">
                            {b.author}
                          </div>
                        </div>
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>
          ) : (
            <>
              {results.matchedBooks.length > 0 && (
                <section>
                  <div className="text-[12px] font-bold uppercase tracking-wider text-[var(--text-tertiary)] mb-2">
                    Books
                  </div>
                  <div className="space-y-2">
                    {results.matchedBooks.map((b) => (
                      <button
                        key={b.id}
                        type="button"
                        onClick={() => {
                          onClose();
                          onOpenBookAt(b);
                        }}
                        className="w-full p-3 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-hairline)] flex items-center gap-3 text-left cursor-pointer"
                      >
                        <div className="w-9 shrink-0">
                          <BookCover book={b} size="xs" />
                        </div>
                        <div className="min-w-0">
                          <div className="text-[15px] font-bold truncate">{b.title}</div>
                          <div className="text-[12.5px] text-[var(--text-secondary)] truncate">
                            {b.author}
                          </div>
                        </div>
                      </button>
                    ))}
                  </div>
                </section>
              )}

              {results.matchedHighlights.length > 0 && (
                <section>
                  <div className="text-[12px] font-bold uppercase tracking-wider text-[var(--text-tertiary)] mb-2">
                    Notes & Highlights
                  </div>
                  <div className="space-y-2">
                    {results.matchedHighlights.map((h) => {
                      const bk = bookMap.get(h.bookId);
                      if (!bk) return null;
                      return (
                        <button
                          key={h.id}
                          type="button"
                          onClick={() => {
                            onClose();
                            onOpenBookAt(bk, h.chapterIndex, h.paragraphIndex, h.pdfPage);
                          }}
                          className="w-full p-3.5 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-hairline)] text-left cursor-pointer"
                        >
                          <div className="flex items-center gap-1.5 text-[12px] font-semibold text-[var(--accent-teal)] mb-1">
                            <Note size={14} />
                            <span>
                              {bk.title} · {h.pageLabel}
                            </span>
                          </div>
                          <div className="text-[14px] line-clamp-2">{h.text}</div>
                          {h.note && (
                            <div className="text-[12.5px] text-[var(--text-secondary)] mt-1">
                              Note: {h.note}
                            </div>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </section>
              )}

              {results.textMatches.length > 0 && (
                <section>
                  <div className="text-[12px] font-bold uppercase tracking-wider text-[var(--text-tertiary)] mb-2">
                    Inside Books ({results.textMatches.length})
                  </div>
                  <div className="space-y-2">
                    {results.textMatches.map((m, idx) => (
                      <button
                        key={`${m.book.id}-${m.chapterIndex}-${m.paragraphIndex}-${idx}`}
                        type="button"
                        onClick={() => {
                          onClose();
                          onOpenBookAt(m.book, m.chapterIndex, m.paragraphIndex);
                        }}
                        className="w-full p-3.5 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-hairline)] text-left cursor-pointer"
                      >
                        <div className="flex items-center gap-1.5 text-[12px] font-semibold text-[var(--accent-teal)] mb-1">
                          <BookOpen size={14} />
                          <span className="truncate">
                            {m.book.title} · {m.chapterTitle}
                          </span>
                        </div>
                        <p className="text-[13.5px] leading-relaxed text-[var(--text-primary)]">
                          {m.snippet}
                        </p>
                      </button>
                    ))}
                  </div>
                </section>
              )}

              {results.matchedVocab.length > 0 && (
                <section>
                  <div className="text-[12px] font-bold uppercase tracking-wider text-[var(--text-tertiary)] mb-2">
                    Vocabulary
                  </div>
                  <div className="space-y-2">
                    {results.matchedVocab.map((v) => (
                      <div
                        key={v.id}
                        className="p-3.5 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-hairline)]"
                      >
                        <div className="flex items-center gap-1.5 text-[14px] font-bold capitalize">
                          <Cards size={15} className="text-amber-500" />
                          <span>{v.word}</span>
                        </div>
                        <div className="text-[13px] text-[var(--text-secondary)] mt-0.5">
                          {v.definition}
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {results.matchedBooks.length === 0 &&
                results.matchedHighlights.length === 0 &&
                results.textMatches.length === 0 &&
                results.matchedVocab.length === 0 && (
                  <div className="text-center py-12 text-[var(--text-secondary)] text-[14px]">
                    No matches for “{query}”.
                  </div>
                )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
