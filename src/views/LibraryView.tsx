import React, { useMemo, useState } from 'react';
import {
  ArrowsDownUp,
  BookOpen,
  Check,
  CheckCircle,
  Plus,
  Trash,
} from '@phosphor-icons/react';
import type { Book, LibraryFilter, LibrarySort } from '../types';
import { GlassCircleButton, GlassPill, GlassSheet } from '../components/LiquidGlass';
import { BookCover } from '../components/BookCover';
import { COVER_CHOICES } from '../components/ImportBookSheet';
import { pickCoverPalette } from '../lib/parsers';

interface LibraryViewProps {
  books: Book[];
  onOpenBook: (book: Book) => void;
  onOpenImport: () => void;
  onAddBook: (book: Book, pdfBlob?: Blob) => Promise<void>;
  onUpdateBook: (book: Book) => Promise<void>;
  onDeleteBook: (bookId: string) => Promise<void>;
}

export const LibraryView: React.FC<LibraryViewProps> = ({
  books,
  onOpenBook,
  onOpenImport,
  onAddBook,
  onUpdateBook,
  onDeleteBook,
}) => {
  const [filter, setFilter] = useState<LibraryFilter | 'pdfs'>('all');
  const [sortBy, setSortBy] = useState<LibrarySort>('recent');
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  const [showFilterSheet, setShowFilterSheet] = useState(false);
  const [showSortSheet, setShowSortSheet] = useState(false);
  const [activeBookMenu, setActiveBookMenu] = useState<Book | null>(null);

  const visibleBooks = useMemo(() => {
    let list = [...books];
    if (filter === 'reading') list = list.filter((b) => !b.finished && b.progress > 0);
    else if (filter === 'finished') list = list.filter((b) => b.finished);
    else if (filter === 'unread') list = list.filter((b) => !b.finished && b.progress === 0);
    else if (filter === 'pdfs') list = list.filter((b) => b.sourceType === 'pdf');

    list.sort((a, b) => {
      if (sortBy === 'title') return a.title.localeCompare(b.title);
      if (sortBy === 'author') return a.author.localeCompare(b.author);
      if (sortBy === 'progress') return b.progress - a.progress;
      return b.lastOpenedAt - a.lastOpenedAt;
    });
    return list;
  }, [books, filter, sortBy]);

  const toggleSelected = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleBatchMarkFinished = async () => {
    for (const id of selectedIds) {
      const b = books.find((bk) => bk.id === id);
      if (b) {
        await onUpdateBook({
          ...b,
          finished: true,
          progress: 1,
          finishedAt: Date.now(),
        });
      }
    }
    setSelectedIds(new Set());
    setSelectMode(false);
  };

  const handleBatchDelete = async () => {
    for (const id of selectedIds) {
      await onDeleteBook(id);
    }
    setSelectedIds(new Set());
    setSelectMode(false);
  };

  // Drag-and-drop direct PDF/EPUB import on Library
  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    const files = Array.from(e.dataTransfer.files || []);
    if (files.length === 0) return;
    const { importBookFile } = await import('../lib/parsers');
    for (const file of files) {
      const res = await importBookFile(file);
      await onAddBook(res.book, res.pdfBlob);
    }
  };

  return (
    <div
      className="min-h-full pb-[118px] pt-safe"
      onDragOver={(e) => e.preventDefault()}
      onDrop={handleDrop}
    >
      <div className="max-w-[460px] mx-auto px-4">
        {/* Top Floating Glass Controls */}
        <div className="flex items-center justify-between pt-2 pb-1">
          <GlassCircleButton
            aria-label="Filter collections"
            onClick={() => setShowFilterSheet(true)}
            className="text-[var(--accent-teal)]"
          >
            <BookOpen size={20} weight="regular" />
          </GlassCircleButton>

          <GlassPill className="px-1.5 py-1 gap-0.5">
            <button
              type="button"
              onClick={() => setShowSortSheet(true)}
              aria-label="Sort books"
              className="w-9 h-9 rounded-full flex items-center justify-center text-[var(--accent-teal)] glass-press cursor-pointer"
            >
              <ArrowsDownUp size={19} weight="regular" />
            </button>
            <button
              type="button"
              onClick={() => {
                setSelectMode((s) => !s);
                setSelectedIds(new Set());
              }}
              aria-label="Select multiple books"
              className={`w-9 h-9 rounded-full flex items-center justify-center glass-press cursor-pointer ${
                selectMode
                  ? 'bg-[var(--accent-teal)] text-white'
                  : 'text-[var(--accent-teal)]'
              }`}
            >
              <CheckCircle size={19} weight={selectMode ? 'fill' : 'regular'} />
            </button>
            <button
              type="button"
              onClick={onOpenImport}
              aria-label="Import PDF or add book"
              className="w-9 h-9 rounded-full flex items-center justify-center text-[var(--accent-teal)] glass-press cursor-pointer"
            >
              <Plus size={20} weight="bold" />
            </button>
          </GlassPill>
        </div>

        {/* Title & Active Filter Chip */}
        <div className="flex items-baseline justify-between mt-1 mb-4">
          <h1 className="text-[34px] font-bold tracking-[-0.028em] leading-[1.1]">
            Library
          </h1>
          {filter !== 'all' && (
            <button
              type="button"
              onClick={() => setFilter('all')}
              className="text-[12.5px] font-semibold px-2.5 py-1 rounded-full bg-[var(--accent-teal-soft)] text-[var(--accent-teal)] cursor-pointer"
            >
              {filter === 'reading'
                ? 'Reading'
                : filter === 'finished'
                  ? 'Finished'
                  : filter === 'pdfs'
                    ? 'PDFs'
                    : 'Unread'}{' '}
              ×
            </button>
          )}
        </div>

        {/* Batch Selection Strip */}
        {selectMode && (
          <div className="mb-4 p-2.5 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-hairline)] flex items-center justify-between shadow-sm">
            <span className="text-[13px] font-semibold px-2">
              {selectedIds.size} selected
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={selectedIds.size === 0}
                onClick={handleBatchMarkFinished}
                className="px-3 py-1.5 rounded-xl bg-[var(--accent-teal-soft)] text-[var(--accent-teal)] text-[12.5px] font-semibold disabled:opacity-40 cursor-pointer"
              >
                Mark Finished
              </button>
              <button
                type="button"
                disabled={selectedIds.size === 0}
                onClick={handleBatchDelete}
                className="px-3 py-1.5 rounded-xl bg-red-500/12 text-red-500 text-[12.5px] font-semibold disabled:opacity-40 cursor-pointer"
              >
                Delete
              </button>
            </div>
          </div>
        )}

        {/* 2-Column Book Grid */}
        {visibleBooks.length === 0 ? (
          <div className="bg-[var(--bg-card)] rounded-[24px] p-8 text-center border border-[var(--border-hairline)] mt-4">
            <BookOpen size={36} className="mx-auto text-[var(--text-tertiary)] mb-2" />
            <div className="text-[16px] font-semibold">No items in this view</div>
            <p className="text-[13px] text-[var(--text-secondary)] mt-1">
              Tap + above to load a PDF, EPUB, or text file from your iPhone.
            </p>
            <button
              type="button"
              onClick={onOpenImport}
              className="mt-4 px-5 py-2.5 rounded-full bg-[var(--accent-teal)] text-white text-[13.5px] font-semibold cursor-pointer"
            >
              + Import PDF or Book
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-x-4 gap-y-6">
            {visibleBooks.map((book) => {
              const isSelected = selectedIds.has(book.id);
              const pct = Math.round(book.progress * 100);
              const showProgressBar = !book.finished && book.progress > 0;
              return (
                <div key={book.id} className="flex flex-col">
                  <div className="relative">
                    <button
                      type="button"
                      onClick={() =>
                        selectMode ? toggleSelected(book.id) : onOpenBook(book)
                      }
                      onContextMenu={(e) => {
                        e.preventDefault();
                        setActiveBookMenu(book);
                      }}
                      className={`w-full block text-left glass-press cursor-pointer rounded-[8px] transition-all ${
                        isSelected ? 'ring-3 ring-[var(--accent-teal)] scale-[0.97]' : ''
                      }`}
                    >
                      <BookCover
                        book={book}
                        size="lg"
                        showFinishedBadge={!selectMode}
                      />
                    </button>

                    {selectMode ? (
                      <button
                        type="button"
                        onClick={() => toggleSelected(book.id)}
                        className={`absolute top-2 right-2 w-6 h-6 rounded-full flex items-center justify-center border-2 cursor-pointer ${
                          isSelected
                            ? 'bg-[var(--accent-teal)] border-white text-white'
                            : 'bg-black/35 border-white/80 text-transparent'
                        }`}
                      >
                        <Check size={13} weight="bold" />
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setActiveBookMenu(book);
                        }}
                        aria-label={`Options for ${book.title}`}
                        className="absolute top-2 right-2 w-7 h-7 rounded-full bg-black/35 backdrop-blur-md text-white/95 flex items-center justify-center transition-opacity cursor-pointer"
                      >
                        <span className="text-[11px] font-bold leading-none">•••</span>
                      </button>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => (selectMode ? toggleSelected(book.id) : onOpenBook(book))}
                    className="mt-2.5 text-left cursor-pointer"
                  >
                    <div className="text-[14.5px] font-semibold leading-[1.25] tracking-[-0.01em] line-clamp-2">
                      {book.title}
                    </div>
                    <div className="flex items-center justify-between gap-2 mt-0.5">
                      <span className="text-[12.5px] text-[var(--text-secondary)] truncate">
                        {book.author}
                      </span>
                      {showProgressBar && (
                        <span className="text-[11px] font-semibold text-[var(--accent-teal)] shrink-0 tabular-nums">
                          {book.sourceType === 'pdf' && book.pdfTotalPages
                            ? `p.${book.currentPdfPage || 1}/${book.pdfTotalPages}`
                            : `${pct}%`}
                        </span>
                      )}
                    </div>
                  </button>

                  {showProgressBar && (
                    <div className="mt-1.5 h-[3.5px] w-full rounded-full bg-black/8 dark:bg-white/10 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-[var(--accent-teal)]"
                        style={{ width: `${Math.max(4, pct)}%` }}
                      />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Filter Sheet */}
      <GlassSheet
        open={showFilterSheet}
        onClose={() => setShowFilterSheet(false)}
        title="Collections"
      >
        <div className="space-y-2">
          {(
            [
              { id: 'all', label: 'All Books', count: books.length },
              {
                id: 'pdfs',
                label: 'PDF Documents',
                count: books.filter((b) => b.sourceType === 'pdf').length,
              },
              {
                id: 'reading',
                label: 'Currently Reading',
                count: books.filter((b) => !b.finished && b.progress > 0).length,
              },
              {
                id: 'finished',
                label: 'Finished',
                count: books.filter((b) => b.finished).length,
              },
              {
                id: 'unread',
                label: 'Want to Read',
                count: books.filter((b) => !b.finished && b.progress === 0).length,
              },
            ] as const
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => {
                setFilter(opt.id);
                setShowFilterSheet(false);
              }}
              className={`w-full px-4 py-3 rounded-2xl flex items-center justify-between text-[15px] font-medium cursor-pointer ${
                filter === opt.id
                  ? 'bg-[var(--accent-teal-soft)] text-[var(--accent-teal)] font-semibold'
                  : 'bg-[var(--bg-card-muted)]'
              }`}
            >
              <span>{opt.label}</span>
              <span className="text-[13px] opacity-75">{opt.count}</span>
            </button>
          ))}
        </div>
      </GlassSheet>

      {/* Sort Sheet */}
      <GlassSheet
        open={showSortSheet}
        onClose={() => setShowSortSheet(false)}
        title="Sort Library"
      >
        <div className="space-y-2">
          {(
            [
              { id: 'recent', label: 'Recently Opened' },
              { id: 'title', label: 'Title (A–Z)' },
              { id: 'author', label: 'Author (A–Z)' },
              { id: 'progress', label: 'Reading Progress' },
            ] as const
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => {
                setSortBy(opt.id);
                setShowSortSheet(false);
              }}
              className={`w-full px-4 py-3 rounded-2xl flex items-center justify-between text-[15px] font-medium cursor-pointer ${
                sortBy === opt.id
                  ? 'bg-[var(--accent-teal-soft)] text-[var(--accent-teal)] font-semibold'
                  : 'bg-[var(--bg-card-muted)]'
              }`}
            >
              <span>{opt.label}</span>
              {sortBy === opt.id && <Check size={17} weight="bold" />}
            </button>
          ))}
        </div>
      </GlassSheet>

      {/* Book Context Options Sheet */}
      <GlassSheet
        open={Boolean(activeBookMenu)}
        onClose={() => setActiveBookMenu(null)}
        title={activeBookMenu?.title || ''}
      >
        {activeBookMenu && (
          <div className="space-y-3">
            <div className="text-[13px] text-[var(--text-secondary)]">
              {activeBookMenu.sourceType === 'pdf'
                ? `${activeBookMenu.author} · ${activeBookMenu.pdfTotalPages || 1} PDF ${
                    (activeBookMenu.pdfTotalPages || 1) === 1 ? 'page' : 'pages'
                  }`
                : `${activeBookMenu.author} · ${activeBookMenu.chapters.length} sections · ${activeBookMenu.totalWords.toLocaleString()} words`}
            </div>

            {activeBookMenu.pdfThumbnail && (
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={async () => {
                    const updated = {
                      ...activeBookMenu,
                      coverImage: activeBookMenu.pdfThumbnail,
                    };
                    await onUpdateBook(updated);
                    setActiveBookMenu(updated);
                  }}
                  className={`flex-1 py-2 rounded-xl text-[12.5px] font-semibold cursor-pointer ${
                    activeBookMenu.coverImage
                      ? 'bg-[var(--accent-teal)] text-white'
                      : 'bg-[var(--bg-card-muted)]'
                  }`}
                >
                  Use PDF Page 1 Cover
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    const updated = { ...activeBookMenu, coverImage: undefined };
                    await onUpdateBook(updated);
                    setActiveBookMenu(updated);
                  }}
                  className={`flex-1 py-2 rounded-xl text-[12.5px] font-semibold cursor-pointer ${
                    !activeBookMenu.coverImage
                      ? 'bg-[var(--accent-teal)] text-white'
                      : 'bg-[var(--bg-card-muted)]'
                  }`}
                >
                  Use Cloth Cover
                </button>
              </div>
            )}

            <div className="flex items-center gap-2 py-1">
              <span className="text-[13px] text-[var(--text-secondary)] mr-1">Cover Cloth:</span>
              {COVER_CHOICES.map((c) => (
                <button
                  key={c.label}
                  type="button"
                  onClick={async () => {
                    const updated = {
                      ...activeBookMenu,
                      coverImage: undefined,
                      coverColor: c.color,
                      coverAccent: c.accent,
                    };
                    await onUpdateBook(updated);
                    setActiveBookMenu(updated);
                  }}
                  className={`w-7 h-7 rounded-full cursor-pointer ${
                    !activeBookMenu.coverImage && activeBookMenu.coverColor === c.color
                      ? 'ring-2 ring-offset-2 ring-[var(--accent-teal)]'
                      : ''
                  }`}
                  style={{ backgroundColor: c.color }}
                />
              ))}
              <button
                type="button"
                onClick={async () => {
                  const p = pickCoverPalette(activeBookMenu.title + Date.now());
                  const updated = {
                    ...activeBookMenu,
                    coverImage: undefined,
                    coverColor: p.color,
                    coverAccent: p.accent,
                  };
                  await onUpdateBook(updated);
                  setActiveBookMenu(updated);
                }}
                className="text-[12px] font-semibold text-[var(--accent-teal)] ml-auto cursor-pointer"
              >
                Shuffle
              </button>
            </div>

            <button
              type="button"
              onClick={async () => {
                await onUpdateBook({
                  ...activeBookMenu,
                  finished: !activeBookMenu.finished,
                  progress: !activeBookMenu.finished ? 1 : activeBookMenu.progress,
                  finishedAt: !activeBookMenu.finished ? Date.now() : undefined,
                });
                setActiveBookMenu(null);
              }}
              className="w-full px-4 py-3 rounded-2xl bg-[var(--bg-card-muted)] font-semibold text-[15px] flex items-center justify-between cursor-pointer"
            >
              <span>
                {activeBookMenu.finished ? 'Mark as Currently Reading' : 'Mark as Finished'}
              </span>
              <CheckCircle size={18} className="text-[#28CD41]" weight="fill" />
            </button>

            <button
              type="button"
              onClick={async () => {
                await onDeleteBook(activeBookMenu.id);
                setActiveBookMenu(null);
              }}
              className="w-full px-4 py-3 rounded-2xl bg-red-500/12 text-red-500 font-semibold text-[15px] flex items-center justify-between cursor-pointer"
            >
              <span>Remove from Library</span>
              <Trash size={18} />
            </button>
          </div>
        )}
      </GlassSheet>
    </div>
  );
};
