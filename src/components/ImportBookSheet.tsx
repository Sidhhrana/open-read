import React, { useRef, useState } from 'react';
import {
  BookOpen,
  Check,
  FilePdf,
  FileText,
  UploadSimple,
} from '@phosphor-icons/react';
import type { Book } from '../types';
import { GlassSheet } from './LiquidGlass';
import { BookCover } from './BookCover';
import { importBookFile, parsePlainTextBook } from '../lib/parsers';

export const COVER_CHOICES = [
  { label: 'Forest', color: '#274736', accent: '#D7C28D' },
  { label: 'Burgundy', color: '#591D26', accent: '#DFC7B8' },
  { label: 'Navy', color: '#1A2E4C', accent: '#C7D2E0' },
  { label: 'Gold', color: '#D5AF43', accent: '#2A2414' },
  { label: 'Teal', color: '#145357', accent: '#D4EAEB' },
  { label: 'Slate', color: '#2C353D', accent: '#DCE2E8' },
];

interface ImportBookSheetProps {
  open: boolean;
  onClose: () => void;
  onAddBook: (book: Book, pdfBlob?: Blob) => Promise<void>;
  onOpenBook: (book: Book) => void;
}

export const ImportBookSheet: React.FC<ImportBookSheetProps> = ({
  open,
  onClose,
  onAddBook,
  onOpenBook,
}) => {
  const [addTab, setAddTab] = useState<'file' | 'paste'>('file');
  const [pasteTitle, setPasteTitle] = useState('');
  const [pasteAuthor, setPasteAuthor] = useState('');
  const [pasteBody, setPasteBody] = useState('');
  const [pastePalette, setPastePalette] = useState(COVER_CHOICES[0]);

  const [isDragging, setIsDragging] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importProgress, setImportProgress] = useState<{
    fileName: string;
    currentPage: number;
    totalPages: number;
    coverPreview?: string;
  } | null>(null);
  const [importError, setImportError] = useState<string | null>(null);

  // Post-parse aesthetic editor for a newly imported file
  const [draftResult, setDraftResult] = useState<{
    book: Book;
    pdfBlob?: Blob;
  } | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const resetAndClose = () => {
    setDraftResult(null);
    setImportProgress(null);
    setImportError(null);
    setImporting(false);
    onClose();
  };

  const processFiles = async (fileList: FileList | File[]) => {
    const files = Array.from(fileList);
    if (files.length === 0) return;
    setImportError(null);
    setImporting(true);

    try {
      if (files.length === 1) {
        const file = files[0];
        setImportProgress({ fileName: file.name, currentPage: 0, totalPages: 1 });
        const result = await importBookFile(file, (info) => {
          setImportProgress({ fileName: file.name, ...info });
        });
        setImportProgress(null);
        setDraftResult(result);
      } else {
        for (const file of files) {
          setImportProgress({ fileName: file.name, currentPage: 0, totalPages: 1 });
          const result = await importBookFile(file, (info) => {
            setImportProgress({ fileName: file.name, ...info });
          });
          await onAddBook(result.book, result.pdfBlob);
        }
        resetAndClose();
      }
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Failed to parse file.');
      setImportProgress(null);
    } finally {
      setImporting(false);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files?.length) {
      await processFiles(e.target.files);
      e.target.value = '';
    }
  };

  const handleCreatePasted = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pasteBody.trim()) {
      setImportError('Paste or write some book text first.');
      return;
    }
    const book = parsePlainTextBook(
      pasteBody,
      pasteTitle || 'Untitled Essay',
      pasteAuthor || 'Personal Note',
      { color: pastePalette.color, accent: pastePalette.accent }
    );
    setDraftResult({ book: { ...book, sourceType: 'text' } });
    setPasteTitle('');
    setPasteAuthor('');
    setPasteBody('');
    setImportError(null);
  };

  const handleConfirmDraft = async (openImmediately: boolean) => {
    if (!draftResult) return;
    await onAddBook(draftResult.book, draftResult.pdfBlob);
    const savedBook = draftResult.book;
    resetAndClose();
    if (openImmediately) {
      onOpenBook(savedBook);
    }
  };

  return (
    <GlassSheet
      open={open}
      onClose={resetAndClose}
      title={draftResult ? 'Customize Edition' : 'Import to Library'}
    >
      {draftResult ? (
        <div className="space-y-4">
          {/* Aesthetic Cover + Editable Info */}
          <div className="flex gap-4 items-center p-3.5 rounded-3xl bg-[var(--bg-card-muted)] border border-[var(--border-hairline)]">
            <div className="w-[86px] shrink-0">
              <BookCover book={draftResult.book} size="md" />
            </div>
            <div className="flex-1 min-w-0 space-y-2">
              <input
                type="text"
                value={draftResult.book.title}
                onChange={(e) =>
                  setDraftResult({
                    ...draftResult,
                    book: { ...draftResult.book, title: e.target.value },
                  })
                }
                placeholder="Book Title"
                className="w-full px-3 py-2 rounded-xl bg-[var(--bg-card)] border border-[var(--border-hairline)] text-[14.5px] font-bold outline-none focus:border-[var(--accent-teal)]"
              />
              <input
                type="text"
                value={draftResult.book.author}
                onChange={(e) =>
                  setDraftResult({
                    ...draftResult,
                    book: { ...draftResult.book, author: e.target.value },
                  })
                }
                placeholder="Author"
                className="w-full px-3 py-1.5 rounded-xl bg-[var(--bg-card)] border border-[var(--border-hairline)] text-[13px] outline-none focus:border-[var(--accent-teal)]"
              />
              <div className="text-[11.5px] text-[var(--text-tertiary)]">
                {draftResult.book.sourceType === 'pdf' && draftResult.book.pdfTotalPages
                  ? `${draftResult.book.pdfTotalPages} PDF pages · `
                  : ''}
                {draftResult.book.chapters.length} sections ·{' '}
                {draftResult.book.totalWords.toLocaleString()} words
              </div>
            </div>
          </div>

          {/* Cover Style Toggle (Real PDF Page 1 Cover vs Classic Cloth Cover) */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[12px] font-semibold uppercase tracking-wider text-[var(--text-tertiary)]">
                Cover Style
              </span>
              {draftResult.book.pdfThumbnail && (
                <div className="flex gap-1 p-0.5 rounded-xl bg-[var(--bg-card-muted)]">
                  <button
                    type="button"
                    onClick={() =>
                      setDraftResult({
                        ...draftResult,
                        book: {
                          ...draftResult.book,
                          coverImage: draftResult.book.pdfThumbnail,
                        },
                      })
                    }
                    className={`px-2.5 py-1 rounded-lg text-[11.5px] font-semibold cursor-pointer ${
                      draftResult.book.coverImage
                        ? 'bg-[var(--bg-card)] text-[var(--accent-teal)] shadow-xs'
                        : 'text-[var(--text-secondary)]'
                    }`}
                  >
                    Page 1 Art
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setDraftResult({
                        ...draftResult,
                        book: { ...draftResult.book, coverImage: undefined },
                      })
                    }
                    className={`px-2.5 py-1 rounded-lg text-[11.5px] font-semibold cursor-pointer ${
                      !draftResult.book.coverImage
                        ? 'bg-[var(--bg-card)] text-[var(--accent-teal)] shadow-xs'
                        : 'text-[var(--text-secondary)]'
                    }`}
                  >
                    Cloth Edition
                  </button>
                </div>
              )}
            </div>

            <div className="flex items-center gap-2.5 pt-1">
              {COVER_CHOICES.map((c) => (
                <button
                  key={c.label}
                  type="button"
                  aria-label={`Cloth ${c.label}`}
                  onClick={() =>
                    setDraftResult({
                      ...draftResult,
                      book: {
                        ...draftResult.book,
                        coverImage: undefined,
                        coverColor: c.color,
                        coverAccent: c.accent,
                      },
                    })
                  }
                  className={`w-8 h-8 rounded-full cursor-pointer transition-transform ${
                    !draftResult.book.coverImage && draftResult.book.coverColor === c.color
                      ? 'ring-2 ring-offset-2 ring-[var(--accent-teal)] scale-110'
                      : ''
                  }`}
                  style={{ backgroundColor: c.color }}
                />
              ))}
            </div>
          </div>

          {/* PDF Reader Mode Selector */}
          {draftResult.book.sourceType === 'pdf' && (
            <div className="p-3 rounded-2xl bg-[var(--bg-card-muted)] space-y-2">
              <div className="text-[12.5px] font-bold">Default PDF View Mode</div>
              <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[var(--bg-card)]">
                <button
                  type="button"
                  onClick={() =>
                    setDraftResult({
                      ...draftResult,
                      book: { ...draftResult.book, preferOriginalPdf: false },
                    })
                  }
                  className={`py-2 rounded-lg text-[12.5px] font-semibold cursor-pointer ${
                    !draftResult.book.preferOriginalPdf
                      ? 'bg-[var(--accent-teal)] text-white'
                      : 'text-[var(--text-secondary)]'
                  }`}
                >
                  Reflow & Highlight
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setDraftResult({
                      ...draftResult,
                      book: { ...draftResult.book, preferOriginalPdf: true },
                    })
                  }
                  className={`py-2 rounded-lg text-[12.5px] font-semibold cursor-pointer ${
                    draftResult.book.preferOriginalPdf
                      ? 'bg-[var(--accent-teal)] text-white'
                      : 'text-[var(--text-secondary)]'
                  }`}
                >
                  Original PDF Pages
                </button>
              </div>
              <div className="text-[11px] text-[var(--text-tertiary)]">
                You can switch between Reflow and Original PDF anytime inside the reader.
              </div>
            </div>
          )}

          <div className="flex flex-col gap-2 pt-1">
            <button
              type="button"
              onClick={() => handleConfirmDraft(true)}
              className="w-full py-3.5 rounded-2xl bg-[var(--accent-teal)] text-white font-bold text-[15px] flex items-center justify-center gap-2 glass-press cursor-pointer shadow-md"
            >
              <BookOpen size={18} weight="fill" />
              Save & Start Reading
            </button>
            <button
              type="button"
              onClick={() => handleConfirmDraft(false)}
              className="w-full py-2.5 rounded-2xl bg-[var(--bg-card-muted)] text-[var(--text-primary)] font-semibold text-[14px] flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Check size={16} weight="bold" />
              Add to Library Only
            </button>
          </div>
        </div>
      ) : (
        <>
          <div className="flex gap-1.5 p-1 rounded-2xl bg-[var(--bg-card-muted)] mb-4">
            {(
              [
                { id: 'file', label: 'PDF / EPUB / Files' },
                { id: 'paste', label: 'Paste Text' },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  setAddTab(t.id);
                  setImportError(null);
                }}
                className={`flex-1 py-2 rounded-xl text-[12.5px] font-semibold cursor-pointer transition-colors ${
                  addTab === t.id
                    ? 'bg-[var(--bg-card)] text-[var(--accent-teal)] shadow-sm'
                    : 'text-[var(--text-secondary)]'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {importError && (
            <div className="mb-3 p-3 rounded-xl bg-red-500/12 text-red-500 text-[13px] font-medium">
              {importError}
            </div>
          )}

          {addTab === 'file' && (
            <div className="space-y-3">
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept=".pdf,application/pdf,.epub,application/epub+zip,.txt,.md,.markdown"
                onChange={handleFileChange}
                className="hidden"
              />

              {importing && importProgress ? (
                <div className="p-5 rounded-3xl bg-[var(--bg-card-muted)] border border-[var(--border-hairline)] flex items-center gap-4">
                  <div className="w-[68px] aspect-[2/3] rounded-lg overflow-hidden bg-[var(--bg-card)] border border-[var(--border-hairline)] shrink-0 flex items-center justify-center shadow-md">
                    {importProgress.coverPreview ? (
                      <img
                        src={importProgress.coverPreview}
                        alt="PDF preview"
                        className="w-full h-full object-cover object-top"
                      />
                    ) : (
                      <FilePdf size={28} className="text-[var(--accent-teal)] animate-pulse" />
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-[14.5px] font-bold truncate">
                      {importProgress.fileName}
                    </div>
                    <div className="text-[12.5px] text-[var(--text-secondary)] mt-0.5 tabular-nums">
                      Processing page {Math.max(1, importProgress.currentPage)} of{' '}
                      {importProgress.totalPages}…
                    </div>
                    <div className="mt-2.5 h-2 w-full rounded-full bg-black/10 dark:bg-white/10 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-[var(--accent-teal)] transition-all duration-200"
                        style={{
                          width: `${Math.max(
                            8,
                            Math.round(
                              (importProgress.currentPage /
                                Math.max(1, importProgress.totalPages)) *
                                100
                            )
                          )}%`,
                        }}
                      />
                    </div>
                  </div>
                </div>
              ) : (
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setIsDragging(true);
                  }}
                  onDragLeave={() => setIsDragging(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setIsDragging(false);
                    if (e.dataTransfer.files?.length) {
                      processFiles(e.dataTransfer.files);
                    }
                  }}
                  onClick={() => fileInputRef.current?.click()}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') fileInputRef.current?.click();
                  }}
                  className={`w-full py-9 px-5 rounded-3xl border-2 border-dashed flex flex-col items-center justify-center gap-2.5 glass-press cursor-pointer transition-colors ${
                    isDragging
                      ? 'border-[var(--accent-teal)] bg-[var(--accent-teal-soft)]'
                      : 'border-[var(--accent-teal)]/45 bg-[var(--accent-teal-soft)]/45'
                  }`}
                >
                  <div className="w-14 h-14 rounded-2xl bg-[var(--accent-teal)] text-white flex items-center justify-center shadow-md">
                    <UploadSimple size={28} weight="bold" />
                  </div>
                  <div className="text-[16px] font-bold text-center">
                    Pick PDF or Book from iPhone Files
                  </div>
                  <div className="flex items-center gap-1.5">
                    {['PDF', 'EPUB', 'TXT', 'MD'].map((fmt) => (
                      <span
                        key={fmt}
                        className="px-2 py-0.5 rounded-md bg-[var(--bg-card)] text-[10.5px] font-bold text-[var(--accent-teal)] border border-[var(--border-hairline)]"
                      >
                        {fmt}
                      </span>
                    ))}
                  </div>
                  <p className="text-[12px] text-[var(--text-secondary)] text-center max-w-[280px] leading-relaxed">
                    Auto-renders Page 1 cover art, saves reading progress, highlights & bookmarks 100% offline in iPhone storage.
                  </p>
                </div>
              )}
            </div>
          )}

          {addTab === 'paste' && (
            <form onSubmit={handleCreatePasted} className="space-y-3">
              <input
                type="text"
                placeholder="Book or Article Title"
                value={pasteTitle}
                onChange={(e) => setPasteTitle(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-[var(--bg-card-muted)] border border-[var(--border-hairline)] text-[14.5px] outline-none focus:border-[var(--accent-teal)]"
              />
              <input
                type="text"
                placeholder="Author"
                value={pasteAuthor}
                onChange={(e) => setPasteAuthor(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-[var(--bg-card-muted)] border border-[var(--border-hairline)] text-[14.5px] outline-none focus:border-[var(--accent-teal)]"
              />
              <div className="flex items-center gap-2">
                <span className="text-[12.5px] text-[var(--text-secondary)]">Cover:</span>
                {COVER_CHOICES.map((c) => (
                  <button
                    key={c.label}
                    type="button"
                    onClick={() => setPastePalette(c)}
                    aria-label={c.label}
                    className={`w-6 h-6 rounded-full cursor-pointer ${
                      pastePalette.label === c.label
                        ? 'ring-2 ring-offset-2 ring-[var(--accent-teal)]'
                        : ''
                    }`}
                    style={{ backgroundColor: c.color }}
                  />
                ))}
              </div>
              <textarea
                rows={5}
                placeholder="Paste any essay, markdown chapter, or story here..."
                value={pasteBody}
                onChange={(e) => setPasteBody(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-[var(--bg-card-muted)] border border-[var(--border-hairline)] text-[14px] outline-none focus:border-[var(--accent-teal)]"
              />
              <button
                type="submit"
                className="w-full py-3 rounded-2xl bg-[var(--accent-teal)] text-white font-semibold text-[15px] flex items-center justify-center gap-2 glass-press cursor-pointer"
              >
                <FileText size={18} />
                Preview & Customize Cover
              </button>
            </form>
          )}
        </>
      )}
    </GlassSheet>
  );
};
