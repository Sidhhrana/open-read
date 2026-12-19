import { useCallback, useEffect, useState } from 'react';
import type {
  AppSettings,
  AppStats,
  AudiobookSettings,
  Book,
  Bookmark,
  Highlight,
  ReaderSettings,
  TabId,
  VocabItem,
} from './types';
import {
  DEFAULT_SETTINGS,
  deleteBook,
  deleteBookmark,
  deleteHighlight,
  deleteVocabItem,
  ensureSeeded,
  getAllBookmarks,
  getAllBooks,
  getAllHighlights,
  getAllVocab,
  getSettings,
  getStats,
  saveBook,
  saveBookmark,
  saveHighlight,
  savePdfBlob,
  saveSettings,
  saveStats,
  saveVocabItem,
  toDateKey,
} from './lib/db';
import { BottomGlassTabBar } from './components/LiquidGlass';
import { HomeView } from './views/HomeView';
import { LibraryView } from './views/LibraryView';
import { NotesView } from './views/NotesView';
import { ReaderView } from './views/ReaderView';
import { SearchOverlay } from './components/SearchOverlay';
import { SettingsModal } from './components/SettingsModal';
import { ShareCardModal } from './components/ShareCardModal';
import { SpeedReaderModal } from './components/SpeedReaderModal';
import { ImportBookSheet } from './components/ImportBookSheet';

const READER_THEME_HEX = {
  paper: '#FBF7EA',
  white: '#FFFFFF',
  sepia: '#EFE3CE',
  slate: '#1C1C1E',
  oled: '#000000',
};

export function App() {
  const [ready, setReady] = useState(false);
  const [activeTab, setActiveTab] = useState<TabId>('home');
  const [notesSubMode, setNotesSubMode] = useState<'highlights' | 'vocab'>('highlights');

  const [books, setBooks] = useState<Book[]>([]);
  const [highlights, setHighlights] = useState<Highlight[]>([]);
  const [bookmarks, setBookmarks] = useState<Bookmark[]>([]);
  const [vocab, setVocab] = useState<VocabItem[]>([]);
  const [stats, setStats] = useState<AppStats | null>(null);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);

  // Active overlays & reader
  const [readerState, setReaderState] = useState<{
    bookId: string;
    chapterIndex?: number;
    paragraphIndex?: number;
    pdfPage?: number;
  } | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [shareState, setShareState] = useState<{
    book: Book;
    highlight?: Highlight;
    mode: 'quote' | 'finished';
  } | null>(null);
  const [speedState, setSpeedState] = useState<{
    book: Book;
    chapterIndex: number;
    paragraphIndex: number;
  } | null>(null);

  const loadAll = useCallback(async () => {
    await ensureSeeded();
    const [bks, hls, bms, vcs, st, cfg] = await Promise.all([
      getAllBooks(),
      getAllHighlights(),
      getAllBookmarks(),
      getAllVocab(),
      getStats(),
      getSettings(),
    ]);
    setBooks(bks);
    setHighlights(hls);
    setBookmarks(bms);
    setVocab(vcs);
    setStats(st);
    setSettings(cfg);
    setReady(true);
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  // Support PWA OS File Handler launchQueue (opening PDFs/EPUBs directly with Open Read)
  useEffect(() => {
    const win = window as unknown as {
      launchQueue?: {
        setConsumer: (cb: (params: { files: { getFile: () => Promise<File> }[] }) => void) => void;
      };
    };
    if (!win.launchQueue) return;
    win.launchQueue.setConsumer(async (launchParams) => {
      if (!launchParams.files?.length) return;
      const { importBookFile } = await import('./lib/parsers');
      for (const handle of launchParams.files) {
        try {
          const file = await handle.getFile();
          const { book, pdfBlob } = await importBookFile(file);
          await saveBook(book);
          if (pdfBlob) await savePdfBlob(book.id, pdfBlob);
          setBooks((prev) => [book, ...prev]);
          setReaderState({ bookId: book.id, chapterIndex: 0, paragraphIndex: 0 });
        } catch {
          // ignore invalid launched file
        }
      }
    });
  }, []);

  // Sync dark mode class and Safari PWA theme-color dynamically
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      const useDark =
        settings.appearance === 'dark' ||
        (settings.appearance === 'system' && mq.matches);
      document.documentElement.classList.toggle('dark', useDark);

      const meta = document.querySelector('meta[name="theme-color"]');
      if (meta) {
        if (readerState) {
          meta.setAttribute('content', READER_THEME_HEX[settings.reader.theme]);
        } else {
          meta.setAttribute('content', useDark ? '#000000' : '#F2F2F7');
        }
      }
    };
    apply();
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [settings.appearance, settings.reader.theme, readerState]);

  const activeReaderBook = readerState
    ? books.find((b) => b.id === readerState.bookId) || null
    : null;

  const openBook = useCallback(
    async (book: Book, chapterIndex?: number, paragraphIndex?: number, pdfPage?: number) => {
      const updated: Book = { ...book, lastOpenedAt: Date.now() };
      setBooks((prev) => prev.map((b) => (b.id === book.id ? updated : b)));
      saveBook(updated).catch(() => {});
      setReaderState({
        bookId: book.id,
        chapterIndex: chapterIndex ?? book.currentChapterIndex,
        paragraphIndex: paragraphIndex ?? book.currentParagraphIndex,
        pdfPage: pdfPage ?? book.currentPdfPage,
      });
    },
    []
  );

  const handleUpdateBookProgress = useCallback(
    (
      bookId: string,
      chapterIndex: number,
      paragraphIndex: number,
      progress: number,
      finished?: boolean,
      extra?: { currentPdfPage?: number; preferOriginalPdf?: boolean; pdfLayoutMode?: 'scroll' | 'page' }
    ) => {
      setBooks((prev) => {
        let changed: Book | null = null;
        const next = prev.map((b) => {
          if (b.id !== bookId) return b;
          const isNowFinished = Boolean(finished || b.finished);
          changed = {
            ...b,
            currentChapterIndex: chapterIndex,
            currentParagraphIndex: paragraphIndex,
            progress: isNowFinished ? 1 : progress,
            finished: isNowFinished,
            finishedAt: isNowFinished && !b.finished ? Date.now() : b.finishedAt,
            lastOpenedAt: Date.now(),
            currentPdfPage: extra?.currentPdfPage ?? b.currentPdfPage,
            preferOriginalPdf: extra?.preferOriginalPdf ?? b.preferOriginalPdf,
            pdfLayoutMode: extra?.pdfLayoutMode ?? b.pdfLayoutMode,
          };
          return changed;
        });
        if (changed) saveBook(changed).catch(() => {});
        return next;
      });
    },
    []
  );

  const handleAddBook = useCallback(async (book: Book, pdfBlob?: Blob) => {
    await saveBook(book);
    if (pdfBlob) {
      await savePdfBlob(book.id, pdfBlob);
    }
    setBooks((prev) => [book, ...prev]);
  }, []);

  const handleUpdateBook = useCallback(async (book: Book) => {
    await saveBook(book);
    setBooks((prev) => prev.map((b) => (b.id === book.id ? book : b)));
  }, []);

  const handleDeleteBook = useCallback(async (bookId: string) => {
    await deleteBook(bookId);
    setBooks((prev) => prev.filter((b) => b.id !== bookId));
    setHighlights((prev) => prev.filter((h) => h.bookId !== bookId));
    setBookmarks((prev) => prev.filter((b) => b.bookId !== bookId));
  }, []);

  const handleSaveHighlight = useCallback(async (h: Highlight) => {
    await saveHighlight(h);
    setHighlights((prev) => {
      const exists = prev.some((item) => item.id === h.id);
      return exists ? prev.map((item) => (item.id === h.id ? h : item)) : [h, ...prev];
    });
  }, []);

  const handleDeleteHighlight = useCallback(async (id: string) => {
    await deleteHighlight(id);
    setHighlights((prev) => prev.filter((h) => h.id !== id));
  }, []);

  const handleToggleBookmark = useCallback(
    async (bm: Bookmark | null, existingId?: string) => {
      if (existingId) {
        await deleteBookmark(existingId);
        setBookmarks((prev) => prev.filter((b) => b.id !== existingId));
      } else if (bm) {
        await saveBookmark(bm);
        setBookmarks((prev) => [bm, ...prev]);
      }
    },
    []
  );

  const handleDeleteBookmark = useCallback(async (id: string) => {
    await deleteBookmark(id);
    setBookmarks((prev) => prev.filter((b) => b.id !== id));
  }, []);

  const handleSaveVocab = useCallback(async (item: VocabItem) => {
    await saveVocabItem(item);
    setVocab((prev) => {
      const exists = prev.some((v) => v.id === item.id);
      return exists ? prev.map((v) => (v.id === item.id ? item : v)) : [item, ...prev];
    });
  }, []);

  const handleDeleteVocab = useCallback(async (id: string) => {
    await deleteVocabItem(id);
    setVocab((prev) => prev.filter((v) => v.id !== id));
  }, []);

  const handleUpdateSettings = useCallback(async (next: AppSettings) => {
    setSettings(next);
    await saveSettings(next);
  }, []);

  const handleUpdateReaderSettings = useCallback((nextReader: ReaderSettings) => {
    setSettings((prev) => {
      const next = { ...prev, reader: nextReader };
      saveSettings(next).catch(() => {});
      return next;
    });
  }, []);

  const handleUpdateAudiobookSettings = useCallback((nextAb: AudiobookSettings) => {
    setSettings((prev) => {
      const next = { ...prev, audiobook: nextAb };
      saveSettings(next).catch(() => {});
      return next;
    });
  }, []);

  const handleUpdateStats = useCallback(async (next: AppStats) => {
    setStats(next);
    await saveStats(next);
  }, []);

  const handleAddReadingSeconds = useCallback((seconds: number) => {
    setStats((prev) => {
      if (!prev) return prev;
      const todayKey = toDateKey();
      const next: AppStats = {
        ...prev,
        totalSecondsRead: prev.totalSecondsRead + seconds,
        lastReadDate: todayKey,
        dailyLogs: {
          ...prev.dailyLogs,
          [todayKey]: (prev.dailyLogs[todayKey] || 0) + seconds,
        },
      };
      saveStats(next).catch(() => {});
      return next;
    });
  }, []);

  if (!ready || !stats) {
    return (
      <div className="min-h-[100dvh] flex flex-col items-center justify-center bg-[var(--bg-canvas)] text-[var(--text-primary)] gap-3">
        <div className="w-16 h-16 rounded-[18px] bg-[#0D8B8E] flex items-center justify-center shadow-lg">
          <div className="w-9 h-7 rounded-[3px] bg-[#FBF7EA] flex gap-0.5 p-1">
            <div className="flex-1 bg-[#FFE652] rounded-[1px]" />
            <div className="flex-1 bg-[#E5DFCE] rounded-[1px]" />
          </div>
        </div>
        <div className="text-[17px] font-bold tracking-tight">Open Read</div>
      </div>
    );
  }

  return (
    <div className="min-h-[100dvh] bg-[var(--bg-canvas)] text-[var(--text-primary)] relative">
      {/* Main Tab Views */}
      {activeTab === 'home' && (
        <HomeView
          books={books}
          stats={stats}
          vocab={vocab}
          onOpenBook={(b) => openBook(b)}
          onOpenSettings={() => setSettingsOpen(true)}
          onShareFinished={(b) => setShareState({ book: b, mode: 'finished' })}
          onOpenSpeedReader={(b) =>
            setSpeedState({
              book: b,
              chapterIndex: b.currentChapterIndex,
              paragraphIndex: b.currentParagraphIndex,
            })
          }
          onOpenVocab={() => {
            setNotesSubMode('vocab');
            setActiveTab('notes');
          }}
          onQuickImportPdf={() => setImportOpen(true)}
        />
      )}

      {activeTab === 'library' && (
        <LibraryView
          books={books}
          onOpenBook={(b) => openBook(b)}
          onOpenImport={() => setImportOpen(true)}
          onAddBook={handleAddBook}
          onUpdateBook={handleUpdateBook}
          onDeleteBook={handleDeleteBook}
        />
      )}

      {activeTab === 'notes' && (
        <NotesView
          key={notesSubMode}
          books={books}
          highlights={highlights}
          vocab={vocab}
          initialMode={notesSubMode}
          onJumpToHighlight={(b, hl) => openBook(b, hl.chapterIndex, hl.paragraphIndex, hl.pdfPage)}
          onSaveHighlight={handleSaveHighlight}
          onDeleteHighlight={handleDeleteHighlight}
          onShareHighlight={(b, hl) =>
            setShareState({ book: b, highlight: hl, mode: 'quote' })
          }
          onSaveVocab={handleSaveVocab}
          onDeleteVocab={handleDeleteVocab}
        />
      )}

      {/* Persistent iOS 26 Floating Liquid Glass Bottom Bar */}
      {!activeReaderBook && (
        <BottomGlassTabBar
          activeTab={activeTab}
          onSelectTab={(t) => {
            if (t === 'notes') setNotesSubMode('highlights');
            setActiveTab(t);
          }}
          onOpenSearch={() => setSearchOpen(true)}
        />
      )}

      {/* Fullscreen Reader */}
      {activeReaderBook && (
        <ReaderView
          book={activeReaderBook}
          initialChapterIndex={readerState?.chapterIndex}
          initialParagraphIndex={readerState?.paragraphIndex}
          initialPdfPage={readerState?.pdfPage}
          readerSettings={settings.reader}
          audiobookSettings={settings.audiobook || DEFAULT_SETTINGS.audiobook!}
          wpm={stats.wordsPerMinute}
          highlights={highlights}
          bookmarks={bookmarks}
          onClose={() => setReaderState(null)}
          onUpdateBookProgress={handleUpdateBookProgress}
          onUpdateReaderSettings={handleUpdateReaderSettings}
          onUpdateAudiobookSettings={handleUpdateAudiobookSettings}
          onAddHighlight={handleSaveHighlight}
          onDeleteHighlight={handleDeleteHighlight}
          onToggleBookmark={handleToggleBookmark}
          onDeleteBookmark={handleDeleteBookmark}
          onShareQuote={(bk, hl) =>
            setShareState({ book: bk, highlight: hl, mode: 'quote' })
          }
          onSaveVocab={handleSaveVocab}
          onOpenSpeedReader={(bk, ci, pi) =>
            setSpeedState({ book: bk, chapterIndex: ci, paragraphIndex: pi })
          }
          onAddReadingSeconds={handleAddReadingSeconds}
        />
      )}

      {/* Aesthetic Import Studio Sheet (PDF / EPUB / TXT) */}
      <ImportBookSheet
        open={importOpen}
        onClose={() => setImportOpen(false)}
        onAddBook={handleAddBook}
        onOpenBook={(b) => openBook(b)}
      />

      {/* Overlays */}
      <SearchOverlay
        open={searchOpen}
        onClose={() => setSearchOpen(false)}
        books={books}
        highlights={highlights}
        vocab={vocab}
        onOpenBookAt={(bk, ci, pi, pdfPage) => openBook(bk, ci, pi, pdfPage)}
      />

      <SettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        settings={settings}
        stats={stats}
        onUpdateSettings={handleUpdateSettings}
        onUpdateStats={handleUpdateStats}
        onReloadData={loadAll}
      />

      <ShareCardModal
        open={Boolean(shareState)}
        onClose={() => setShareState(null)}
        book={shareState?.book || null}
        highlight={shareState?.highlight}
        mode={shareState?.mode || 'quote'}
      />

      <SpeedReaderModal
        open={Boolean(speedState)}
        onClose={() => setSpeedState(null)}
        book={speedState?.book || null}
        startChapterIndex={speedState?.chapterIndex}
        startParagraphIndex={speedState?.paragraphIndex}
      />
    </div>
  );
}

export default App;
