import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpenText,
  BookmarkSimple,
  CaretLeft,
  CaretRight,
  Copy,
  Export,
  FilePdf,
  Headphones,
  HighlighterCircle,
  ListBullets,
  MagnifyingGlass,
  MagnifyingGlassPlus,
  Note,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  SpeakerHigh,
  Sun,
  Trash,
  X,
} from '@phosphor-icons/react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import type {
  AudiobookSettings,
  Book,
  Bookmark,
  Highlight,
  HighlightColor,
  ReaderSettings,
  VocabItem,
} from '../types';
import { GlassCircleButton, GlassPill, GlassSheet } from '../components/LiquidGlass';
import { PdfDocumentViewer } from '../components/PdfDocumentViewer';
import {
  ReaderAppearanceSheet,
  ReaderAudioSheet,
  ReaderSearchSheet,
  ReaderTocXRaySheet,
} from '../components/ReaderSheets';
import { renderFormattedParagraph } from '../lib/bionic';
import { lookupWord, type WordLookupResult } from '../lib/dictionary';
import { ambience } from '../lib/ambience';
import { getPdfBlob } from '../lib/db';
import { extractCleanPdfPageText, loadPdfFromBlob } from '../lib/pdfRenderer';
import { splitParagraphSentences, type SentenceSpan } from '../lib/sentences';
import { useScreenWakeLock } from '../lib/wakeLock';
import { resolveVoiceForEngine } from '../lib/kittenVoices';
import {
  computeSentenceDelivery,
  encodeWavBlob,
  getCachedKittenModels,
  KITTEN_SAMPLE_RATE,
  kittenClient,
  processSpeechSamples,
  type LoadProgressEvent,
} from '../lib/kittenClient';

interface ReaderViewProps {
  book: Book;
  initialChapterIndex?: number;
  initialParagraphIndex?: number;
  initialPdfPage?: number;
  readerSettings: ReaderSettings;
  audiobookSettings: AudiobookSettings;
  wpm: number;
  highlights: Highlight[];
  bookmarks: Bookmark[];
  onClose: () => void;
  onUpdateBookProgress: (
    bookId: string,
    chapterIndex: number,
    paragraphIndex: number,
    progress: number,
    finished?: boolean,
    extra?: { currentPdfPage?: number; preferOriginalPdf?: boolean; pdfLayoutMode?: 'scroll' | 'page' }
  ) => void;
  onUpdateReaderSettings: (next: ReaderSettings) => void;
  onUpdateAudiobookSettings: (next: AudiobookSettings) => void;
  onAddHighlight: (h: Highlight) => Promise<void>;
  onDeleteHighlight: (id: string) => Promise<void>;
  onToggleBookmark: (bm: Bookmark | null, existingId?: string) => Promise<void>;
  onDeleteBookmark: (id: string) => Promise<void>;
  onShareQuote: (book: Book, highlight: Highlight) => void;
  onSaveVocab: (item: VocabItem) => Promise<void>;
  onOpenSpeedReader: (book: Book, chapterIndex: number, paragraphIndex: number) => void;
  onAddReadingSeconds: (seconds: number) => void;
}

const THEME_PALETTES = {
  paper: { bg: '#FBF7EA', fg: '#1D1B16', muted: '#70685A', isDark: false },
  white: { bg: '#FFFFFF', fg: '#151517', muted: '#6E6E73', isDark: false },
  sepia: { bg: '#EFE3CE', fg: '#2C2117', muted: '#7B6750', isDark: false },
  slate: { bg: '#1C1C1E', fg: '#EBEBF0', muted: '#9A9AA2', isDark: true },
  oled: { bg: '#000000', fg: '#DCDCE2', muted: '#8E8E93', isDark: true },
};

const FONT_FAMILIES = {
  newsreader: 'var(--font-book-serif)',
  literata: 'var(--font-book-literata)',
  sans: 'var(--font-book-sans)',
  dyslexic: 'var(--font-book-dyslexic)',
  mono: 'var(--font-book-mono)',
};

const HIGHLIGHT_DOTS: { color: HighlightColor; hex: string }[] = [
  { color: 'yellow', hex: '#FACC15' },
  { color: 'green', hex: '#22C55E' },
  { color: 'cyan', hex: '#38BDF8' },
  { color: 'purple', hex: '#A855F7' },
  { color: 'pink', hex: '#FB7185' },
];

interface SelectionDraft {
  chapterIndex: number;
  paragraphIndex: number;
  pdfPage?: number;
  startOffset: number;
  endOffset: number;
  text: string;
}

function getParagraphOffset(paraEl: HTMLElement, targetNode: Node, targetOffset: number): number {
  const walker = document.createTreeWalker(paraEl, NodeFilter.SHOW_TEXT);
  let total = 0;
  let node: Node | null;
  while ((node = walker.nextNode())) {
    if (node === targetNode) {
      return total + targetOffset;
    }
    total += node.textContent?.length || 0;
  }
  return total;
}

interface SpeakingCursor {
  ci: number;
  pi: number;
  si: number;
  pdfPage?: number;
  sentence: SentenceSpan;
}

export const ReaderView: React.FC<ReaderViewProps> = ({
  book,
  initialChapterIndex,
  initialParagraphIndex,
  initialPdfPage,
  readerSettings,
  audiobookSettings,
  wpm,
  highlights,
  bookmarks,
  onClose,
  onUpdateBookProgress,
  onUpdateReaderSettings,
  onUpdateAudiobookSettings,
  onAddHighlight,
  onDeleteHighlight,
  onToggleBookmark,
  onDeleteBookmark,
  onShareQuote,
  onSaveVocab,
  onOpenSpeedReader,
  onAddReadingSeconds,
}) => {
  const isPdfBook = book.sourceType === 'pdf';
  const wakeLock = useScreenWakeLock(Boolean(readerSettings.keepScreenAwake));
  const [chapterIndex, setChapterIndex] = useState(
    Math.min(book.chapters.length - 1, initialChapterIndex ?? book.currentChapterIndex ?? 0)
  );
  const [localPage, setLocalPage] = useState(0);
  const [chapterTotalPages, setChapterTotalPages] = useState(1);
  const [jumpTarget, setJumpTarget] = useState<number | 'last' | null>(
    initialParagraphIndex ?? book.currentParagraphIndex ?? 0
  );

  // Native PDF viewer state (PDFs always display natively without reflow)
  const [pdfDoc, setPdfDoc] = useState<PDFDocumentProxy | null>(null);
  const [pdfLoadError, setPdfLoadError] = useState<string | null>(null);
  const pdfOriginalMode = isPdfBook;
  const startingPdfPage = Math.max(1, initialPdfPage ?? book.currentPdfPage ?? 1);
  const [pdfPage, setPdfPage] = useState(startingPdfPage);
  const [pdfLayoutMode, setPdfLayoutMode] = useState<'scroll' | 'page'>(
    book.pdfLayoutMode || 'scroll'
  );
  const [pdfZoom, setPdfZoom] = useState<number>(1);
  const jumpSeqRef = useRef(1);
  const [pdfJumpRequest, setPdfJumpRequest] = useState<{ page: number; seq: number } | null>({
    page: startingPdfPage,
    seq: 1,
  });

  const jumpToPdfPage = useCallback(
    (target: number) => {
      const maxPdf = Math.max(1, pdfDoc?.numPages || book.pdfTotalPages || 1);
      const safe = Math.max(1, Math.min(maxPdf, target));
      hasInteractedRef.current = true;
      setPdfPage(safe);
      jumpSeqRef.current += 1;
      setPdfJumpRequest({ page: safe, seq: jumpSeqRef.current });
    },
    [pdfDoc, book.pdfTotalPages]
  );

  // Chrome & Modals
  const [chromeVisible, setChromeVisible] = useState(true);
  const [footerStatMode, setFooterStatMode] = useState<'pages' | 'chTime' | 'bookTime'>('pages');
  const [showAppearance, setShowAppearance] = useState(false);
  const [showToc, setShowToc] = useState(false);
  const [showSearch, setShowSearch] = useState(false);
  const [showAudio, setShowAudio] = useState(false);
  const [showQuickNote, setShowQuickNote] = useState(false);

  // Highlighting, Notes & Dictionary
  const [selectionDraft, setSelectionDraft] = useState<SelectionDraft | null>(null);
  const [editingHighlight, setEditingHighlight] = useState<Highlight | null>(null);
  const [noteComposerFor, setNoteComposerFor] = useState<Highlight | null>(null);
  const [noteText, setNoteText] = useState('');
  const [quickNoteText, setQuickNoteText] = useState('');
  const [focusedParaIndex, setFocusedParaIndex] = useState<number | null>(null);

  const [dictLoading, setDictLoading] = useState(false);
  const [dictResult, setDictResult] = useState<WordLookupResult | null>(null);
  const [vocabSavedMsg, setVocabSavedMsg] = useState(false);

  // Scrubber & Swipe
  const [viewportWidth, setViewportWidth] = useState(390);
  const [dragDeltaX, setDragDeltaX] = useState(0);
  const [isSwiping, setIsSwiping] = useState(false);
  const [scrubRatio, setScrubRatio] = useState<number | null>(null);

  // TTS Audiobook Narrator (KittenTTS 2 Nano/Mini + Device fallback + live sentence highlight)
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isSynthesizing, setIsSynthesizing] = useState(false);
  const [speakingLoc, setSpeakingLoc] = useState<SpeakingCursor | null>(null);
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [selectedVoiceUri, setSelectedVoiceUri] = useState('');
  const [sleepMinutesLeft, setSleepMinutesLeft] = useState<number | null>(null);
  const [cachedModels, setCachedModels] = useState<Record<'kitten-nano' | 'kitten-mini', boolean>>({
    'kitten-nano': false,
    'kitten-mini': false,
  });
  const [loadProgress, setLoadProgress] = useState<LoadProgressEvent | null>(null);
  const [ttsError, setTtsError] = useState<string | null>(null);
  const [previewingVoiceKey, setPreviewingVoiceKey] = useState<string | null>(null);
  const [exportProgress, setExportProgress] = useState<{ current: number; total: number } | null>(null);

  const ttsRunIdRef = useRef(0);
  const pausedLocRef = useRef<Omit<SpeakingCursor, 'sentence'> | null>(null);
  const pdfSentencesCacheRef = useRef<Map<number, SentenceSpan[]>>(new Map());
  const audiobookRef = useRef(audiobookSettings);
  audiobookRef.current = audiobookSettings;

  const viewportRef = useRef<HTMLDivElement | null>(null);
  const columnsRef = useRef<HTMLDivElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const scrubberRef = useRef<HTMLDivElement | null>(null);
  const touchStartRef = useRef<{ x: number; y: number; time: number } | null>(null);
  const lastActivityRef = useRef<number>(Date.now());
  const ttsActiveRef = useRef(false);
  const hasMeasuredRef = useRef(false);
  const hasInteractedRef = useRef(false);
  const scrollParaRef = useRef<number>(initialParagraphIndex ?? book.currentParagraphIndex ?? 0);

  const palette = THEME_PALETTES[readerSettings.theme];
  const chapter = book.chapters[chapterIndex] || book.chapters[0];
  const marginPx =
    readerSettings.margin === 'compact' ? 18 : readerSettings.margin === 'wide' ? 34 : 25;

  // Load raw PDF blob if this is an imported PDF
  useEffect(() => {
    let active = true;
    if (!isPdfBook) return;
    setPdfDoc(null);
    setPdfLoadError(null);
    getPdfBlob(book.id)
      .then((blob) => {
        if (!active) return null;
        if (!blob) {
          setPdfLoadError('This PDF file is not cached in local browser storage. Re-import the PDF to view it.');
          return null;
        }
        return loadPdfFromBlob(blob);
      })
      .then((doc) => {
        if (doc && active) {
          setPdfDoc(doc);
          jumpSeqRef.current += 1;
          setPdfJumpRequest({
            page: Math.max(1, Math.min(doc.numPages, initialPdfPage ?? book.currentPdfPage ?? 1)),
            seq: jumpSeqRef.current,
          });
        }
      })
      .catch(() => {
        if (active) setPdfLoadError('Could not open this PDF document.');
      });
    return () => {
      active = false;
    };
  }, [book.id, isPdfBook]);

  const chapterWordCounts = useMemo(
    () =>
      book.chapters.map((ch) =>
        Math.max(
          40,
          ch.paragraphs.reduce((acc, p) => acc + p.split(/\s+/).filter(Boolean).length, 0)
        )
      ),
    [book.chapters]
  );

  const baseWordsPerPage = useMemo(() => {
    const scale = Math.pow(18 / readerSettings.fontSize, 1.35) * (1.62 / readerSettings.lineHeight);
    return Math.max(120, Math.round(354 * scale));
  }, [readerSettings.fontSize, readerSettings.lineHeight]);

  const estimatedChapterPages = useMemo(() => {
    return chapterWordCounts.map((words, idx) => {
      if (idx === chapterIndex && readerSettings.mode === 'paginated') {
        return Math.max(1, chapterTotalPages);
      }
      return Math.max(1, Math.round(words / baseWordsPerPage));
    });
  }, [chapterWordCounts, chapterIndex, chapterTotalPages, baseWordsPerPage, readerSettings.mode]);

  const totalBookPages = useMemo(() => {
    if (pdfOriginalMode && (pdfDoc || book.pdfTotalPages)) {
      return pdfDoc?.numPages || book.pdfTotalPages || 1;
    }
    return estimatedChapterPages.reduce((a, b) => a + b, 0);
  }, [pdfOriginalMode, pdfDoc, book.pdfTotalPages, estimatedChapterPages]);

  const pagesBeforeChapter = useMemo(
    () => estimatedChapterPages.slice(0, chapterIndex).reduce((a, b) => a + b, 0),
    [estimatedChapterPages, chapterIndex]
  );

  const globalPage = pdfOriginalMode
    ? pdfPage
    : Math.min(totalBookPages, pagesBeforeChapter + localPage + 1);
  const bookPercent = Math.min(100, Math.round((globalPage / Math.max(1, totalBookPages)) * 100));
  const pagesLeftInChapter = pdfOriginalMode
    ? Math.max(0, totalBookPages - pdfPage)
    : Math.max(0, chapterTotalPages - 1 - localPage);
  const currentPageLabel = `Page ${globalPage}`;

  const bookHighlights = useMemo(
    () => highlights.filter((h) => h.bookId === book.id),
    [highlights, book.id]
  );

  const chapterHighlightsByPara = useMemo(() => {
    const map = new Map<number, Highlight[]>();
    bookHighlights
      .filter((h) => h.chapterIndex === chapterIndex)
      .forEach((h) => {
        const list = map.get(h.paragraphIndex) || [];
        list.push(h);
        map.set(h.paragraphIndex, list);
      });
    return map;
  }, [bookHighlights, chapterIndex]);

  const bookBookmarks = useMemo(
    () => bookmarks.filter((b) => b.bookId === book.id),
    [bookmarks, book.id]
  );

  // Measure viewport width dynamically
  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const measure = () => {
      const w = el.clientWidth;
      if (w > 0) setViewportWidth(w);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Re-measure CSS column count & apply jumpTarget
  useEffect(() => {
    if (pdfOriginalMode || readerSettings.mode !== 'paginated') return;
    const colEl = columnsRef.current;
    if (!colEl || viewportWidth <= 0) return;

    const raf = requestAnimationFrame(() => {
      const sw = colEl.scrollWidth;
      const pages = Math.max(1, Math.round(sw / viewportWidth));
      setChapterTotalPages(pages);

      if (jumpTarget === 'last') {
        setLocalPage(Math.max(0, pages - 1));
        setJumpTarget(null);
      } else if (typeof jumpTarget === 'number') {
        const pEl = colEl.querySelector(`[data-para-index="${jumpTarget}"]`) as HTMLElement | null;
        if (pEl) {
          const baseRect = colEl.getBoundingClientRect();
          const pRect = pEl.getBoundingClientRect();
          const rawLeft = pRect.left - baseRect.left;
          const targetP = Math.max(0, Math.min(pages - 1, Math.floor(rawLeft / viewportWidth)));
          setLocalPage(targetP);
        } else {
          setLocalPage((lp) => Math.min(lp, pages - 1));
        }
        setJumpTarget(null);
      } else {
        setLocalPage((lp) => Math.min(lp, pages - 1));
      }
      hasMeasuredRef.current = true;
    });

    return () => cancelAnimationFrame(raf);
  }, [
    pdfOriginalMode,
    chapterIndex,
    viewportWidth,
    readerSettings.fontSize,
    readerSettings.lineHeight,
    readerSettings.font,
    readerSettings.margin,
    readerSettings.mode,
    readerSettings.bionicReading,
    jumpTarget,
  ]);

  // Restore scroll position when opening in scroll mode
  useEffect(() => {
    if (pdfOriginalMode || readerSettings.mode !== 'scroll') return;
    const container = scrollRef.current;
    if (!container) return;
    if (typeof jumpTarget === 'number') {
      const raf = requestAnimationFrame(() => {
        const el = container.querySelector(`[data-para-index="${jumpTarget}"]`) as HTMLElement | null;
        if (el) {
          container.scrollTo({ top: Math.max(0, el.offsetTop - 18) });
          scrollParaRef.current = jumpTarget;
        }
        setJumpTarget(null);
        hasMeasuredRef.current = true;
      });
      return () => cancelAnimationFrame(raf);
    }
    hasMeasuredRef.current = true;
  }, [pdfOriginalMode, readerSettings.mode, chapterIndex, jumpTarget]);

  // Estimate currently visible paragraph from real DOM layout
  const estimateCurrentParagraph = useCallback((): number => {
    if (!chapter) return 0;
    if (readerSettings.mode === 'scroll') {
      return Math.min(chapter.paragraphs.length - 1, Math.max(0, scrollParaRef.current));
    }
    const colEl = columnsRef.current;
    if (colEl && viewportWidth > 0) {
      const baseRect = colEl.getBoundingClientRect();
      const pageStartLeft = localPage * viewportWidth - 20;
      const nodes = colEl.querySelectorAll<HTMLElement>('[data-para-index]');
      for (const el of nodes) {
        const relLeft = el.getBoundingClientRect().left - baseRect.left;
        if (relLeft >= pageStartLeft) {
          return Number(el.dataset.paraIndex) || 0;
        }
      }
    }
    const ratio = localPage / Math.max(1, chapterTotalPages);
    return Math.min(
      chapter.paragraphs.length - 1,
      Math.max(0, Math.floor(ratio * chapter.paragraphs.length))
    );
  }, [chapter, readerSettings.mode, localPage, viewportWidth, chapterTotalPages]);

  const flushProgress = useCallback(() => {
    if (pdfOriginalMode) {
      const total = Math.max(1, pdfDoc?.numPages || book.pdfTotalPages || 1);
      const prog = Math.min(1, pdfPage / total);
      const isFinished = total > 1 && hasInteractedRef.current && pdfPage >= total;
      onUpdateBookProgress(book.id, 0, 0, prog, isFinished || book.finished, {
        currentPdfPage: pdfPage,
        preferOriginalPdf: true,
        pdfLayoutMode,
      });
      return;
    }

    if (!hasMeasuredRef.current || jumpTarget !== null) return;
    const para = estimateCurrentParagraph();
    const prog = Math.min(1, globalPage / Math.max(1, totalBookPages));
    const canFinish = (book.chapters.length > 1 || chapterTotalPages > 1) && hasInteractedRef.current;
    const finished =
      canFinish &&
      chapterIndex === book.chapters.length - 1 &&
      localPage >= chapterTotalPages - 1;

    onUpdateBookProgress(book.id, chapterIndex, para, prog, finished || book.finished, {
      preferOriginalPdf: false,
    });
  }, [
    pdfOriginalMode,
    pdfDoc,
    book.pdfTotalPages,
    book.id,
    book.finished,
    book.chapters.length,
    pdfPage,
    pdfLayoutMode,
    chapterIndex,
    jumpTarget,
    estimateCurrentParagraph,
    globalPage,
    totalBookPages,
    chapterTotalPages,
    localPage,
    onUpdateBookProgress,
  ]);

  // Save reading progress persistently whenever page/chapter/PDF page settles
  useEffect(() => {
    flushProgress();
  }, [flushProgress]);

  // Flush progress cleanly when app goes background or iOS Safari closes tab
  useEffect(() => {
    const handleHide = () => flushProgress();
    window.addEventListener('pagehide', handleHide);
    document.addEventListener('visibilitychange', handleHide);
    return () => {
      window.removeEventListener('pagehide', handleHide);
      document.removeEventListener('visibilitychange', handleHide);
    };
  }, [flushProgress]);

  // Active reading session timer (ticks every 15s while visible and active)
  useEffect(() => {
    const bump = () => {
      lastActivityRef.current = Date.now();
    };
    window.addEventListener('pointerdown', bump);
    window.addEventListener('keydown', bump);

    const interval = window.setInterval(() => {
      if (
        document.visibilityState === 'visible' &&
        (Date.now() - lastActivityRef.current < 90_000 || ttsActiveRef.current)
      ) {
        onAddReadingSeconds(15);
      }
    }, 15_000);

    return () => {
      window.removeEventListener('pointerdown', bump);
      window.removeEventListener('keydown', bump);
      clearInterval(interval);
    };
  }, [onAddReadingSeconds]);

  // Load device TTS voices, KittenTTS cache status & progress listener; clean stop on unmount
  useEffect(() => {
    getCachedKittenModels().then(setCachedModels).catch(() => {});
    const unsubProgress = kittenClient.onLoadProgress((ev) => {
      setLoadProgress(ev);
      if (ev.progress >= 1) {
        getCachedKittenModels().then(setCachedModels).catch(() => {});
      }
    });

    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      const loadVoices = () => {
        const list = window.speechSynthesis.getVoices();
        const eng = list.filter((v) => v.lang.startsWith('en'));
        const chosen = eng.length > 0 ? eng : list;
        setVoices(chosen);
        if (!selectedVoiceUri && chosen[0]) {
          const preferred =
            chosen.find((v) => /samantha|daniel|ava|allison|natural|enhanced/i.test(v.name)) ||
            chosen[0];
          setSelectedVoiceUri(preferred.voiceURI);
        }
      };
      loadVoices();
      window.speechSynthesis.onvoiceschanged = loadVoices;
    }

    return () => {
      unsubProgress();
      ttsRunIdRef.current += 1;
      ttsActiveRef.current = false;
      kittenClient.stopPlayback();
      window.speechSynthesis?.cancel();
      ambience.stopAll();
    };
  }, []);

  // Sleep timer countdown
  useEffect(() => {
    if (sleepMinutesLeft === null) return;
    if (sleepMinutesLeft <= 0) {
      ttsRunIdRef.current += 1;
      ttsActiveRef.current = false;
      kittenClient.stopPlayback();
      window.speechSynthesis?.cancel();
      setIsSpeaking(false);
      setIsSynthesizing(false);
      setSpeakingLoc(null);
      ambience.stopAll();
      setSleepMinutesLeft(null);
      return;
    }
    const timer = window.setTimeout(() => {
      setSleepMinutesLeft((m) => (m === null ? null : m - 1));
    }, 60_000);
    return () => window.clearTimeout(timer);
  }, [sleepMinutesLeft]);

  // Keep iOS Control Center / Lock Screen MediaSession active for continuous playback
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    const ms = navigator.mediaSession;
    if (!isSpeaking && !speakingLoc) {
      ms.playbackState = 'none';
      return;
    }
    const activeVoiceName =
      audiobookSettings.engine === 'device'
        ? 'Device Voice'
        : resolveVoiceForEngine(audiobookSettings.voiceKey, audiobookSettings.engine).name;
    try {
      ms.metadata = new MediaMetadata({
        title: book.title,
        artist: `${activeVoiceName} · Open Read`,
        album: book.author,
      });
    } catch {
      // ignore MediaMetadata errors in unsupported webviews
    }
    ms.playbackState = isSpeaking ? 'playing' : 'paused';
  }, [isSpeaking, speakingLoc, audiobookSettings.engine, audiobookSettings.voiceKey, book.title, book.author]);

  // Navigation helpers
  const goToPage = useCallback(
    (nextLocalPage: number) => {
      lastActivityRef.current = Date.now();
      hasInteractedRef.current = true;
      setSelectionDraft(null);

      if (pdfOriginalMode) {
        const maxPdf = Math.max(1, pdfDoc?.numPages || book.pdfTotalPages || 1);
        setPdfPage((prev) => {
          const delta = nextLocalPage - localPage;
          const step = delta !== 0 ? delta : 1;
          return Math.max(1, Math.min(maxPdf, prev + step));
        });
        return;
      }

      if (nextLocalPage < 0) {
        if (chapterIndex > 0) {
          setJumpTarget('last');
          setChapterIndex((c) => c - 1);
        }
        return;
      }
      if (nextLocalPage >= chapterTotalPages) {
        if (chapterIndex < book.chapters.length - 1) {
          setJumpTarget(0);
          setLocalPage(0);
          setChapterIndex((c) => c + 1);
        }
        return;
      }
      setLocalPage(nextLocalPage);
    },
    [pdfOriginalMode, pdfDoc, book.pdfTotalPages, localPage, chapterIndex, chapterTotalPages, book.chapters.length]
  );

  // Keyboard navigation
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (showAppearance || showToc || showSearch || showAudio || showQuickNote || noteComposerFor) {
        return;
      }
      if (e.key === 'ArrowRight' || (e.key === ' ' && (!pdfOriginalMode || pdfLayoutMode === 'page'))) {
        e.preventDefault();
        if (pdfOriginalMode) {
          jumpToPdfPage(pdfPage + 1);
        } else {
          goToPage(localPage + 1);
        }
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        if (pdfOriginalMode) {
          jumpToPdfPage(pdfPage - 1);
        } else {
          goToPage(localPage - 1);
        }
      } else if (e.key === 'Escape') {
        flushProgress();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [
    localPage,
    goToPage,
    onClose,
    flushProgress,
    pdfOriginalMode,
    pdfLayoutMode,
    pdfPage,
    jumpToPdfPage,
    showAppearance,
    showToc,
    showSearch,
    showAudio,
    showQuickNote,
    noteComposerFor,
  ]);

  // Text selection detection for highlighting, copy & dictionary (works for both PDF TextLayer & EPUB/TXT)
  const inspectSelection = useCallback(() => {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || !sel.rangeCount) return;
    const text = sel.toString().trim();
    if (text.length < 2) return;

    const range = sel.getRangeAt(0);
    if (pdfOriginalMode) {
      let pdfNode: Node | null = range.startContainer;
      while (pdfNode && !(pdfNode instanceof HTMLElement && pdfNode.dataset.pdfPage !== undefined)) {
        pdfNode = pdfNode.parentNode;
      }
      if (!pdfNode || !(pdfNode instanceof HTMLElement)) return;
      const selectedPdfPage = Number(pdfNode.dataset.pdfPage) || pdfPage;
      setSelectionDraft({
        chapterIndex: 0,
        paragraphIndex: 0,
        pdfPage: selectedPdfPage,
        startOffset: 0,
        endOffset: text.length,
        text,
      });
      return;
    }

    let node: Node | null = range.startContainer;
    while (node && !(node instanceof HTMLElement && node.dataset.paraIndex !== undefined)) {
      node = node.parentNode;
    }
    if (!node || !(node instanceof HTMLElement)) return;

    const paraIndex = Number(node.dataset.paraIndex);
    const startOffset = getParagraphOffset(node, range.startContainer, range.startOffset);
    const endOffset = getParagraphOffset(node, range.endContainer, range.endOffset);

    if (endOffset > startOffset) {
      setSelectionDraft({
        chapterIndex,
        paragraphIndex: paraIndex,
        startOffset,
        endOffset,
        text: chapter.paragraphs[paraIndex]?.slice(startOffset, endOffset) || text,
      });
    }
  }, [pdfOriginalMode, pdfPage, chapterIndex, chapter]);

  useEffect(() => {
    const handler = () => setTimeout(inspectSelection, 60);
    document.addEventListener('selectionchange', handler);
    return () => document.removeEventListener('selectionchange', handler);
  }, [inspectSelection]);

  // Scroll-mode visible paragraph tracking
  const handleScrollContainer = () => {
    const container = scrollRef.current;
    if (!container) return;
    hasInteractedRef.current = true;
    const topThreshold = container.scrollTop + 36;
    const paras = container.querySelectorAll<HTMLElement>('[data-para-index]');
    for (const el of paras) {
      if (el.offsetTop + el.offsetHeight >= topThreshold) {
        const pi = Number(el.dataset.paraIndex) || 0;
        if (pi !== scrollParaRef.current) {
          scrollParaRef.current = pi;
          const prog = Math.min(
            1,
            (pagesBeforeChapter +
              Math.max(0, (pi / Math.max(1, chapter.paragraphs.length)) * estimatedChapterPages[chapterIndex])) /
              Math.max(1, totalBookPages)
          );
          onUpdateBookProgress(book.id, chapterIndex, pi, prog, book.finished, {
            preferOriginalPdf: false,
          });
        }
        break;
      }
    }
  };

  // Audiobook Playback (KittenTTS 2 Nano/Mini with lookahead prefetch + Device fallback)
  const stopAudiobook = useCallback((clearResumeCursor = false) => {
    ttsRunIdRef.current += 1;
    ttsActiveRef.current = false;
    kittenClient.stopPlayback();
    window.speechSynthesis?.cancel();
    setIsSpeaking(false);
    setIsSynthesizing(false);
    if (clearResumeCursor) {
      pausedLocRef.current = null;
      setSpeakingLoc(null);
    }
  }, []);

  const getSentencesForUnit = useCallback(
    async (ci: number, pi: number, targetPdfPage?: number): Promise<SentenceSpan[]> => {
      if (pdfOriginalMode) {
        if (!pdfDoc || !targetPdfPage) return [];
        const cached = pdfSentencesCacheRef.current.get(targetPdfPage);
        if (cached) return cached;
        const page = await pdfDoc.getPage(targetPdfPage);
        const txt = await extractCleanPdfPageText(page);
        const spans = splitParagraphSentences(txt);
        pdfSentencesCacheRef.current.set(targetPdfPage, spans);
        return spans;
      }
      const para = book.chapters[ci]?.paragraphs[pi] || '';
      return splitParagraphSentences(para);
    },
    [pdfOriginalMode, pdfDoc, book.chapters]
  );

  const resolveAdjacentCursor = useCallback(
    async (
      cur: { ci: number; pi: number; si: number; pdfPage?: number },
      dir: 1 | -1
    ): Promise<{ ci: number; pi: number; si: number; pdfPage?: number; sentence: SentenceSpan; unitChanged: boolean } | null> => {
      if (pdfOriginalMode) {
        if (!pdfDoc) return null;
        let p = cur.pdfPage || 1;
        let si = cur.si + dir;
        while (p >= 1 && p <= pdfDoc.numPages) {
          const list = await getSentencesForUnit(0, 0, p);
          if (dir === 1) {
            const idx = p === (cur.pdfPage || 1) ? si : 0;
            if (idx >= 0 && idx < list.length) {
              return { ci: 0, pi: 0, si: idx, pdfPage: p, sentence: list[idx], unitChanged: p !== (cur.pdfPage || 1) };
            }
            p += 1;
          } else {
            const idx = p === (cur.pdfPage || 1) ? si : list.length - 1;
            if (idx >= 0 && idx < list.length) {
              return { ci: 0, pi: 0, si: idx, pdfPage: p, sentence: list[idx], unitChanged: p !== (cur.pdfPage || 1) };
            }
            p -= 1;
          }
        }
        return null;
      }

      let ci = cur.ci;
      let pi = cur.pi;
      let si = cur.si + dir;
      while (ci >= 0 && ci < book.chapters.length) {
        const ch = book.chapters[ci];
        while (pi >= 0 && pi < ch.paragraphs.length) {
          const list = splitParagraphSentences(ch.paragraphs[pi]);
          const idx = ci === cur.ci && pi === cur.pi ? si : dir === 1 ? 0 : list.length - 1;
          if (idx >= 0 && idx < list.length) {
            return { ci, pi, si: idx, sentence: list[idx], unitChanged: ci !== cur.ci || pi !== cur.pi };
          }
          pi += dir;
        }
        ci += dir;
        if (ci >= 0 && ci < book.chapters.length) {
          pi = dir === 1 ? 0 : Math.max(0, book.chapters[ci].paragraphs.length - 1);
        }
      }
      return null;
    },
    [pdfOriginalMode, pdfDoc, book.chapters, getSentencesForUnit]
  );

  const startAudiobookFrom = useCallback(
    async (startLoc: { ci: number; pi: number; si: number; pdfPage?: number }) => {
      const runId = ++ttsRunIdRef.current;
      kittenClient.stopPlayback();
      const synth = typeof window !== 'undefined' ? window.speechSynthesis : undefined;
      const hadSpeech = Boolean(synth && (synth.speaking || synth.pending || synth.paused));
      if (hadSpeech) {
        synth?.cancel();
      }
      setTtsError(null);

      const ab = audiobookRef.current;
      if (ab.engine !== 'device') {
        kittenClient.unlockAudio();
      }

      ttsActiveRef.current = true;
      setIsSpeaking(true);

      if (hadSpeech && ab.engine === 'device') {
        await new Promise((r) => window.setTimeout(r, 40));
        if (ttsRunIdRef.current !== runId) return;
      }

      let cursor: { ci: number; pi: number; si: number; pdfPage?: number; sentence: SentenceSpan; unitChanged: boolean } | null = null;
      const initialList = await getSentencesForUnit(startLoc.ci, startLoc.pi, startLoc.pdfPage);
      if (ttsRunIdRef.current !== runId) return;

      if (initialList.length > 0) {
        const safeSi = Math.max(0, Math.min(initialList.length - 1, startLoc.si));
        cursor = {
          ci: startLoc.ci,
          pi: startLoc.pi,
          si: safeSi,
          pdfPage: startLoc.pdfPage,
          sentence: initialList[safeSi],
          unitChanged: false,
        };
      } else {
        cursor = await resolveAdjacentCursor(
          { ci: startLoc.ci, pi: startLoc.pi, si: -1, pdfPage: startLoc.pdfPage },
          1
        );
      }

      while (cursor && ttsRunIdRef.current === runId) {
        const curAb = audiobookRef.current;
        const activeCursor = cursor;
        pausedLocRef.current = {
          ci: activeCursor.ci,
          pi: activeCursor.pi,
          si: activeCursor.si,
          pdfPage: activeCursor.pdfPage,
        };

        setSpeakingLoc({
          ci: activeCursor.ci,
          pi: activeCursor.pi,
          si: activeCursor.si,
          pdfPage: activeCursor.pdfPage,
          sentence: activeCursor.sentence,
        });

        if (pdfOriginalMode && activeCursor.pdfPage) {
          if (activeCursor.pdfPage !== pdfPage) {
            jumpToPdfPage(activeCursor.pdfPage);
          }
        } else {
          if (activeCursor.ci !== chapterIndex) {
            setChapterIndex(activeCursor.ci);
            setJumpTarget(activeCursor.pi);
          }
        }

        if (curAb.engine === 'device') {
          if (!('speechSynthesis' in window)) {
            setTtsError('Device speech synthesis is not supported in this browser.');
            break;
          }
          await new Promise<void>((resolve) => {
            const utter = new SpeechSynthesisUtterance(activeCursor.sentence.text);
            utter.rate = curAb.rate;
            utter.volume = 1;
            const v = voices.find((vo) => vo.voiceURI === selectedVoiceUri);
            if (v) utter.voice = v;
            utter.onend = () => resolve();
            utter.onerror = () => resolve();
            if (window.speechSynthesis.paused) {
              window.speechSynthesis.resume();
            }
            window.speechSynthesis.speak(utter);
          });
          if (ttsRunIdRef.current !== runId) return;
        } else {
          const modelId = curAb.engine;
          const voice = resolveVoiceForEngine(curAb.voiceKey, modelId);
          const delivery = computeSentenceDelivery(activeCursor.sentence, curAb);

          setIsSynthesizing(true);
          let samples: Float32Array;
          try {
            samples = await kittenClient.synthesize({
              modelId,
              text: activeCursor.sentence.text,
              voiceKey: voice.key,
              speed: delivery.speed,
              blendVoiceKey: delivery.blendVoiceKey,
              blendAlpha: delivery.blendAlpha,
            });
          } catch (err) {
            if (ttsRunIdRef.current !== runId) return;
            setIsSynthesizing(false);
            setTtsError(
              err instanceof Error
                ? `${err.message}. You can switch to Device Voice if offline.`
                : 'Failed to synthesize speech.'
            );
            break;
          }
          if (ttsRunIdRef.current !== runId) return;
          setIsSynthesizing(false);

          // Prefetch next 2 sentences in background for zero-stutter audiobook playback
          resolveAdjacentCursor(activeCursor, 1).then(async (next1) => {
            if (!next1 || ttsRunIdRef.current !== runId) return;
            const latestAb = audiobookRef.current;
            if (latestAb.engine === 'device') return;
            const nv = resolveVoiceForEngine(latestAb.voiceKey, latestAb.engine);
            const nd1 = computeSentenceDelivery(next1.sentence, latestAb);
            kittenClient.prefetch({
              modelId: latestAb.engine,
              text: next1.sentence.text,
              voiceKey: nv.key,
              speed: nd1.speed,
              blendVoiceKey: nd1.blendVoiceKey,
              blendAlpha: nd1.blendAlpha,
            });
            const next2 = await resolveAdjacentCursor(next1, 1);
            if (!next2 || ttsRunIdRef.current !== runId) return;
            const nd2 = computeSentenceDelivery(next2.sentence, latestAb);
            kittenClient.prefetch({
              modelId: latestAb.engine,
              text: next2.sentence.text,
              voiceKey: nv.key,
              speed: nd2.speed,
              blendVoiceKey: nd2.blendVoiceKey,
              blendAlpha: nd2.blendAlpha,
            });
          });

          try {
            await kittenClient.playSamples(samples, curAb.warmth);
          } catch (playErr) {
            if (ttsRunIdRef.current !== runId) return;
            setTtsError(
              playErr instanceof Error
                ? playErr.message
                : 'Audio playback was blocked — tap Play again.'
            );
            break;
          }
          if (ttsRunIdRef.current !== runId) return;

          const nextCandidate = await resolveAdjacentCursor(activeCursor, 1);
          if (ttsRunIdRef.current !== runId) return;
          if (nextCandidate) {
            const extraGap = nextCandidate.unitChanged ? 220 : 0;
            await new Promise((r) => window.setTimeout(r, delivery.pauseMs + extraGap));
          }
          if (ttsRunIdRef.current !== runId) return;
          cursor = nextCandidate;
          continue;
        }

        cursor = await resolveAdjacentCursor(activeCursor, 1);
      }

      if (ttsRunIdRef.current === runId) {
        ttsActiveRef.current = false;
        setIsSpeaking(false);
        setIsSynthesizing(false);
        setSpeakingLoc(null);
        pausedLocRef.current = null;
      }
    },
    [
      getSentencesForUnit,
      resolveAdjacentCursor,
      pdfOriginalMode,
      pdfPage,
      jumpToPdfPage,
      chapterIndex,
      voices,
      selectedVoiceUri,
    ]
  );

  const toggleSpeak = useCallback(() => {
    if (isSpeaking || isSynthesizing) {
      stopAudiobook(false);
      return;
    }
    if (audiobookRef.current.engine !== 'device') {
      kittenClient.unlockAudio();
    }
    if (pausedLocRef.current) {
      const p = pausedLocRef.current;
      if (pdfOriginalMode ? p.pdfPage === pdfPage : p.ci === chapterIndex) {
        startAudiobookFrom(p);
        return;
      }
    }
    if (pdfOriginalMode) {
      startAudiobookFrom({ ci: 0, pi: 0, si: 0, pdfPage });
    } else {
      startAudiobookFrom({ ci: chapterIndex, pi: estimateCurrentParagraph(), si: 0 });
    }
  }, [
    isSpeaking,
    isSynthesizing,
    stopAudiobook,
    pdfOriginalMode,
    pdfPage,
    chapterIndex,
    estimateCurrentParagraph,
    startAudiobookFrom,
  ]);

  const handleStepSentence = useCallback(
    async (dir: -1 | 1) => {
      if (audiobookRef.current.engine !== 'device') {
        kittenClient.unlockAudio();
      }
      const base =
        speakingLoc ||
        pausedLocRef.current ||
        (pdfOriginalMode
          ? { ci: 0, pi: 0, si: 0, pdfPage }
          : { ci: chapterIndex, pi: estimateCurrentParagraph(), si: 0 });
      const target = await resolveAdjacentCursor(base, dir);
      if (target) {
        startAudiobookFrom({
          ci: target.ci,
          pi: target.pi,
          si: target.si,
          pdfPage: target.pdfPage,
        });
      }
    },
    [
      speakingLoc,
      pdfOriginalMode,
      pdfPage,
      chapterIndex,
      estimateCurrentParagraph,
      resolveAdjacentCursor,
      startAudiobookFrom,
    ]
  );

  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    const ms = navigator.mediaSession;
    const safeSet = (action: MediaSessionAction, handler: (() => void) | null) => {
      try {
        ms.setActionHandler(action, handler);
      } catch {
        // unsupported action in this browser
      }
    };
    safeSet('play', () => toggleSpeak());
    safeSet('pause', () => stopAudiobook(false));
    safeSet('previoustrack', () => void handleStepSentence(-1));
    safeSet('nexttrack', () => void handleStepSentence(1));
    return () => {
      safeSet('play', null);
      safeSet('pause', null);
      safeSet('previoustrack', null);
      safeSet('nexttrack', null);
    };
  }, [toggleSpeak, stopAudiobook, handleStepSentence]);

  const handlePreviewVoice = useCallback(
    async (voiceKey: string) => {
      kittenClient.unlockAudio();
      stopAudiobook(false);

      const ab = audiobookRef.current;
      const modelId = ab.engine === 'device' ? 'kitten-nano' : ab.engine;
      const voice = resolveVoiceForEngine(voiceKey, modelId);

      const nextAb = { ...ab, voiceKey: voice.key };
      audiobookRef.current = nextAb;
      onUpdateAudiobookSettings(nextAb);

      setPreviewingVoiceKey(voice.key);
      setTtsError(null);

      try {
        const samples = await kittenClient.synthesize({
          modelId,
          text: `Hello, I'm ${voice.name}. Let's turn the next page together.`,
          voiceKey: voice.key,
          speed: nextAb.rate,
        });
        await kittenClient.playSamples(samples, nextAb.warmth);
      } catch (err) {
        setTtsError(err instanceof Error ? err.message : 'Preview failed.');
      } finally {
        setPreviewingVoiceKey((cur) => (cur === voice.key ? null : cur));
      }
    },
    [stopAudiobook, onUpdateAudiobookSettings]
  );

  const handleExportAudiobookWav = useCallback(async () => {
    const ab = audiobookRef.current;
    if (ab.engine === 'device') return;
    const modelId = ab.engine;
    const voice = resolveVoiceForEngine(ab.voiceKey, modelId);

    let allSentences: SentenceSpan[] = [];
    if (pdfOriginalMode && pdfDoc) {
      allSentences = await getSentencesForUnit(0, 0, pdfPage);
    } else {
      const ch = book.chapters[chapterIndex];
      if (ch) {
        for (const para of ch.paragraphs) {
          allSentences.push(...splitParagraphSentences(para));
        }
      }
    }
    if (allSentences.length === 0) return;

    setTtsError(null);
    setExportProgress({ current: 0, total: allSentences.length });

    try {
      const segments: Float32Array[] = [];
      let totalSamples = 0;

      for (let i = 0; i < allSentences.length; i++) {
        setExportProgress({ current: i + 1, total: allSentences.length });
        const sent = allSentences[i];
        const delivery = computeSentenceDelivery(sent, ab);
        const wav = await kittenClient.synthesize({
          modelId,
          text: sent.text,
          voiceKey: voice.key,
          speed: delivery.speed,
          blendVoiceKey: delivery.blendVoiceKey,
          blendAlpha: delivery.blendAlpha,
        });
        if (wav.length > 0) {
          segments.push(wav);
          totalSamples += wav.length;
          if (i < allSentences.length - 1) {
            const gapLen = Math.round((delivery.pauseMs / 1000) * KITTEN_SAMPLE_RATE);
            const gap = new Float32Array(gapLen);
            segments.push(gap);
            totalSamples += gapLen;
          }
        }
      }

      const combined = new Float32Array(totalSamples);
      let pos = 0;
      for (const seg of segments) {
        combined.set(seg, pos);
        pos += seg.length;
      }

      const processed = processSpeechSamples(combined, ab.warmth);
      const blob = encodeWavBlob(processed, KITTEN_SAMPLE_RATE);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const slug = book.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 32) || 'audiobook';
      a.href = url;
      a.download = pdfOriginalMode
        ? `${slug}-page-${pdfPage}-${voice.key}.wav`
        : `${slug}-ch${chapterIndex + 1}-${voice.key}.wav`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    } catch (err) {
      setTtsError(err instanceof Error ? err.message : 'Audiobook export failed.');
    } finally {
      setExportProgress(null);
    }
  }, [pdfOriginalMode, pdfDoc, pdfPage, book.chapters, book.title, chapterIndex, getSentencesForUnit]);

  // Keep active sentence visible (smooth scroll or auto page turn) as audiobook reads
  useEffect(() => {
    if (!speakingLoc || pdfOriginalMode) return;
    const raf = requestAnimationFrame(() => {
      if (readerSettings.mode === 'scroll') {
        const container = scrollRef.current;
        const activeEl = container?.querySelector('[data-tts-active="true"]') as HTMLElement | null;
        if (activeEl) {
          activeEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      } else {
        const colEl = columnsRef.current;
        const activeEl = colEl?.querySelector('[data-tts-active="true"]') as HTMLElement | null;
        if (colEl && activeEl && viewportWidth > 0) {
          const baseRect = colEl.getBoundingClientRect();
          const aRect = activeEl.getBoundingClientRect();
          const relLeft = aRect.left - baseRect.left;
          const targetPage = Math.max(0, Math.min(chapterTotalPages - 1, Math.floor(relLeft / viewportWidth)));
          if (targetPage !== localPage) {
            setLocalPage(targetPage);
          }
        }
      }
    });
    return () => cancelAnimationFrame(raf);
  }, [speakingLoc, pdfOriginalMode, readerSettings.mode, viewportWidth, chapterTotalPages, localPage]);

  // Create Highlight
  const handleCreateHighlight = async (color: HighlightColor, withNote = false) => {
    if (!selectionDraft) return;
    const hl: Highlight = {
      id: `hl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      bookId: book.id,
      chapterIndex: selectionDraft.chapterIndex,
      paragraphIndex: selectionDraft.paragraphIndex,
      startOffset: selectionDraft.startOffset,
      endOffset: selectionDraft.endOffset,
      text: selectionDraft.text,
      color,
      pageLabel: selectionDraft.pdfPage ? `Page ${selectionDraft.pdfPage}` : currentPageLabel,
      pdfPage: selectionDraft.pdfPage,
      createdAt: Date.now(),
    };
    await onAddHighlight(hl);
    window.getSelection()?.removeAllRanges();
    setSelectionDraft(null);
    if (withNote) {
      setNoteComposerFor(hl);
      setNoteText('');
    }
  };

  const handleLookupWord = async () => {
    if (!selectionDraft) return;
    const firstWord = selectionDraft.text.split(/\s+/)[0] || selectionDraft.text;
    setDictLoading(true);
    setVocabSavedMsg(false);
    setDictResult({ word: firstWord, definition: 'Looking up…' });
    const res = await lookupWord(firstWord);
    setDictResult(res);
    setDictLoading(false);
  };

  // Bookmark for current page/paragraph
  const currentBookmark = useMemo(() => {
    if (pdfOriginalMode) {
      return bookBookmarks.find((b) => b.pdfPage === pdfPage);
    }
    const para = estimateCurrentParagraph();
    return bookBookmarks.find(
      (b) => !b.pdfPage && b.chapterIndex === chapterIndex && Math.abs(b.paragraphIndex - para) <= 2
    );
  }, [pdfOriginalMode, pdfPage, bookBookmarks, chapterIndex, estimateCurrentParagraph]);

  const handleBookmarkClick = async () => {
    if (currentBookmark) {
      await onToggleBookmark(null, currentBookmark.id);
    } else if (pdfOriginalMode) {
      await onToggleBookmark({
        id: `bm-${Date.now()}`,
        bookId: book.id,
        chapterIndex: 0,
        paragraphIndex: 0,
        pdfPage,
        pageLabel: `Page ${pdfPage}`,
        snippet: `${book.title} — PDF Page ${pdfPage}`,
        createdAt: Date.now(),
      });
    } else {
      const para = estimateCurrentParagraph();
      const snippet = chapter.paragraphs[para] || chapter.title;
      await onToggleBookmark({
        id: `bm-${Date.now()}`,
        bookId: book.id,
        chapterIndex,
        paragraphIndex: para,
        pageLabel: currentPageLabel,
        snippet: snippet.slice(0, 110) + (snippet.length > 110 ? '…' : ''),
        createdAt: Date.now(),
      });
    }
  };

  // Swipe gestures on viewport
  const onTouchStart = (e: React.TouchEvent) => {
    if ((!pdfOriginalMode && readerSettings.mode !== 'paginated') || e.touches.length !== 1) return;
    if (pdfOriginalMode && pdfZoom > 1) return; // Allow panning when zoomed in PDF
    touchStartRef.current = {
      x: e.touches[0].clientX,
      y: e.touches[0].clientY,
      time: Date.now(),
    };
    setIsSwiping(false);
  };

  const onTouchMove = (e: React.TouchEvent) => {
    if (!touchStartRef.current) return;
    if (pdfOriginalMode && pdfZoom > 1) return;
    const sel = window.getSelection();
    if (sel && !sel.isCollapsed) return;

    const dx = e.touches[0].clientX - touchStartRef.current.x;
    const dy = e.touches[0].clientY - touchStartRef.current.y;
    if (!isSwiping && Math.abs(dx) > 14 && Math.abs(dx) > Math.abs(dy) * 1.25) {
      setIsSwiping(true);
    }
    if (isSwiping) setDragDeltaX(dx);
  };

  const onTouchEnd = () => {
    if (isSwiping) {
      if (pdfOriginalMode) {
        hasInteractedRef.current = true;
        const maxPdf = Math.max(1, pdfDoc?.numPages || book.pdfTotalPages || 1);
        if (dragDeltaX < -55) setPdfPage((p) => Math.min(maxPdf, p + 1));
        else if (dragDeltaX > 55) setPdfPage((p) => Math.max(1, p - 1));
      } else {
        if (dragDeltaX < -55) goToPage(localPage + 1);
        else if (dragDeltaX > 55) goToPage(localPage - 1);
      }
    }
    setDragDeltaX(0);
    setIsSwiping(false);
    touchStartRef.current = null;
  };

  // Tap margins to turn page, tap center to toggle HUD
  const handleViewportClick = (e: React.MouseEvent) => {
    const sel = window.getSelection();
    if (sel && !sel.isCollapsed) return;
    if (selectionDraft) {
      setSelectionDraft(null);
      return;
    }
    if (editingHighlight) {
      setEditingHighlight(null);
      return;
    }
    if (!pdfOriginalMode && readerSettings.mode !== 'paginated') {
      setChromeVisible((v) => !v);
      return;
    }

    const rect = viewportRef.current?.getBoundingClientRect();
    if (!rect) return;
    const relX = (e.clientX - rect.left) / rect.width;
    if (relX < 0.22) {
      if (pdfOriginalMode) {
        hasInteractedRef.current = true;
        setPdfPage((p) => Math.max(1, p - 1));
      } else {
        goToPage(localPage - 1);
      }
    } else if (relX > 0.78) {
      if (pdfOriginalMode) {
        hasInteractedRef.current = true;
        const maxPdf = Math.max(1, pdfDoc?.numPages || book.pdfTotalPages || 1);
        setPdfPage((p) => Math.min(maxPdf, p + 1));
      } else {
        goToPage(localPage + 1);
      }
    } else {
      setChromeVisible((v) => !v);
    }
  };

  // Page Scrubber pointer drag
  const updateScrubFromClientX = (clientX: number, commit: boolean) => {
    const el = scrubberRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    setScrubRatio(ratio);

    if (commit) {
      hasInteractedRef.current = true;
      const targetPage = Math.max(1, Math.round(ratio * totalBookPages));
      if (pdfOriginalMode) {
        jumpToPdfPage(targetPage);
        setScrubRatio(null);
        return;
      }

      let acc = 0;
      for (let ci = 0; ci < estimatedChapterPages.length; ci++) {
        const chPages = estimatedChapterPages[ci];
        if (targetPage <= acc + chPages || ci === estimatedChapterPages.length - 1) {
          const offsetInCh = Math.max(0, targetPage - acc - 1);
          const paraRatio = offsetInCh / Math.max(1, chPages);
          const targetPara = Math.floor(paraRatio * book.chapters[ci].paragraphs.length);
          setChapterIndex(ci);
          setJumpTarget(targetPara);
          break;
        }
        acc += chPages;
      }
      setScrubRatio(null);
    }
  };

  const remainingWordsBook = Math.max(
    0,
    Math.round(book.totalWords * (1 - globalPage / Math.max(1, totalBookPages)))
  );
  const minsLeftBook = Math.max(1, Math.round(remainingWordsBook / Math.max(120, wpm)));
  const chWords = chapterWordCounts[chapterIndex] || 500;
  const minsLeftChapter = Math.max(
    1,
    Math.round((chWords * ((pagesLeftInChapter + 1) / Math.max(1, chapterTotalPages))) / Math.max(120, wpm))
  );

  const footerSubtext = pdfOriginalMode
    ? footerStatMode === 'pages'
      ? pagesLeftInChapter === 0
        ? 'Last page of PDF'
        : `${pagesLeftInChapter} ${pagesLeftInChapter === 1 ? 'page' : 'pages'} left`
      : `~${Math.max(1, Math.round(pagesLeftInChapter * 1.8))} min left in PDF`
    : footerStatMode === 'pages'
      ? pagesLeftInChapter === 0
        ? 'Last page of chapter'
        : `${pagesLeftInChapter} ${pagesLeftInChapter === 1 ? 'page' : 'pages'} left in chapter`
      : footerStatMode === 'chTime'
        ? `~${minsLeftChapter} min left in chapter`
        : `~${Math.floor(minsLeftBook / 60)}h ${minsLeftBook % 60}m left in book`;

  const scrubDisplayRatio =
    scrubRatio !== null ? scrubRatio : Math.min(1, globalPage / Math.max(1, totalBookPages));
  const scrubPreviewPage = Math.max(1, Math.round(scrubDisplayRatio * totalBookPages));

  const renderChapterBody = () => (
    <>
      <div
        className="text-center font-bold tracking-tight pt-3 pb-5"
        style={{
          paddingLeft: `${marginPx}px`,
          paddingRight: `${marginPx}px`,
          fontFamily: FONT_FAMILIES[readerSettings.font],
          fontSize: `${Math.round(readerSettings.fontSize * 1.45)}px`,
          color: palette.fg,
        }}
      >
        {chapter.displayHeading}
      </div>

      {chapter.paragraphs.map((para, pi) => {
        const paraHls = chapterHighlightsByPara.get(pi) || [];
        const activeSentenceRange =
          speakingLoc &&
          !speakingLoc.pdfPage &&
          speakingLoc.ci === chapterIndex &&
          speakingLoc.pi === pi
            ? { start: speakingLoc.sentence.start, end: speakingLoc.sentence.end }
            : null;
        const isDimmed =
          readerSettings.focusBand && focusedParaIndex !== null && focusedParaIndex !== pi;

        return (
          <p
            key={`${chapter.id}-p-${pi}`}
            data-para-index={pi}
            onClick={(e) => {
              if (readerSettings.focusBand) {
                e.stopPropagation();
                setFocusedParaIndex((prev) => (prev === pi ? null : pi));
              }
            }}
            className="mb-3.5 transition-opacity duration-200"
            style={{
              paddingLeft: `${marginPx}px`,
              paddingRight: `${marginPx}px`,
              fontFamily: FONT_FAMILIES[readerSettings.font],
              fontSize: `${readerSettings.fontSize}px`,
              lineHeight: readerSettings.lineHeight,
              textAlign: readerSettings.textAlign,
              color: palette.fg,
              opacity: isDimmed ? 0.3 : 1,
            }}
          >
            {renderFormattedParagraph(
              para,
              paraHls,
              readerSettings.bionicReading,
              readerSettings.bionicStrength,
              (hl) => setEditingHighlight(hl),
              activeSentenceRange
            )}
          </p>
        );
      })}
    </>
  );

  return (
    <div
      className="fixed inset-0 z-40 flex flex-col overflow-hidden transition-colors duration-300"
      style={{ backgroundColor: palette.bg, color: palette.fg }}
    >
      {/* Top Floating Liquid Glass Header */}
      <header
        className={`pt-safe px-4 pb-2 flex items-center justify-between gap-2 z-20 transition-all duration-200 ${
          chromeVisible ? 'opacity-100 translate-y-0' : 'opacity-0 -translate-y-4 pointer-events-none'
        }`}
      >
        <div className="flex items-center gap-2 shrink-0">
          <GlassCircleButton
            size="sm"
            readerMode
            readerDark={palette.isDark}
            onClick={() => {
              flushProgress();
              onClose();
            }}
            aria-label="Close reader"
          >
            <X size={18} weight="bold" />
          </GlassCircleButton>
          <GlassCircleButton
            size="sm"
            readerMode
            readerDark={palette.isDark}
            onClick={() => setShowToc(true)}
            aria-label="Table of contents and X-Ray"
          >
            <ListBullets size={19} weight="bold" />
          </GlassCircleButton>
        </div>

        {/* Center Title */}
        <div className="flex flex-col items-center min-w-0 px-1">
          <div className="text-[14.5px] font-semibold tracking-tight truncate max-w-[155px]">
            {book.title}
          </div>
          {(pdfOriginalMode || wakeLock.active) && (
            <div className="mt-0.5 text-[10.5px] font-semibold opacity-65 flex items-center gap-1.5">
              {pdfOriginalMode && (
                <span className="flex items-center gap-1">
                  <FilePdf size={11} weight="fill" className="text-[var(--accent-teal)]" />
                  <span>PDF{pdfZoom > 1 ? ` · ${Math.round(pdfZoom * 100)}%` : ''}</span>
                </span>
              )}
              {wakeLock.active && (
                <span className="flex items-center gap-0.5 text-[var(--accent-teal)]">
                  <Sun size={10} weight="fill" />
                  <span>Awake</span>
                </span>
              )}
            </div>
          )}
        </div>

        <GlassPill
          readerMode
          readerDark={palette.isDark}
          className="px-1 py-0.5 gap-0.5 shrink-0"
        >
          <button
            type="button"
            onClick={() => setShowSearch(true)}
            aria-label={pdfOriginalMode ? 'Search inside PDF' : 'Search inside book'}
            className="w-9 h-9 rounded-full flex items-center justify-center glass-press cursor-pointer"
          >
            <MagnifyingGlass size={18} weight="regular" />
          </button>
          {pdfOriginalMode && (
            <button
              type="button"
              onClick={() =>
                setPdfZoom((z) => (z < 1.2 ? 1.35 : z < 1.6 ? 1.75 : 1))
              }
              aria-label="Zoom PDF page"
              className={`w-9 h-9 rounded-full flex items-center justify-center glass-press cursor-pointer ${
                pdfZoom > 1 ? 'text-[var(--accent-teal)]' : ''
              }`}
            >
              <MagnifyingGlassPlus size={18} weight={pdfZoom > 1 ? 'fill' : 'regular'} />
            </button>
          )}
          <button
            type="button"
            onClick={handleBookmarkClick}
            aria-label="Bookmark this page"
            className="w-9 h-9 rounded-full flex items-center justify-center glass-press cursor-pointer"
          >
            <BookmarkSimple
              size={19}
              weight={currentBookmark ? 'fill' : 'regular'}
              className={currentBookmark ? 'text-[var(--accent-teal)]' : ''}
            />
          </button>
        </GlassPill>
      </header>

      {/* Main Book Reading Canvas */}
      <main
        ref={viewportRef}
        onClick={pdfOriginalMode ? undefined : handleViewportClick}
        onTouchStart={pdfOriginalMode ? undefined : onTouchStart}
        onTouchMove={pdfOriginalMode ? undefined : onTouchMove}
        onTouchEnd={pdfOriginalMode ? undefined : onTouchEnd}
        className={`flex-1 min-h-0 w-full mx-auto relative overflow-hidden ${
          pdfOriginalMode ? 'max-w-[960px]' : 'max-w-[680px]'
        }`}
      >
        {pdfOriginalMode ? (
          pdfDoc ? (
            <PdfDocumentViewer
              pdfDoc={pdfDoc}
              currentPage={pdfPage}
              layoutMode={pdfLayoutMode}
              zoom={pdfZoom}
              jumpRequest={pdfJumpRequest}
              activeSentenceHighlight={
                speakingLoc?.pdfPage
                  ? { pageNumber: speakingLoc.pdfPage, text: speakingLoc.sentence.text }
                  : null
              }
              onPageChange={(p) => {
                hasInteractedRef.current = true;
                setPdfPage(p);
              }}
              onToggleChrome={() => {
                if (selectionDraft) {
                  setSelectionDraft(null);
                  return;
                }
                setChromeVisible((v) => !v);
              }}
            />
          ) : pdfLoadError ? (
            <div className="h-full w-full flex flex-col items-center justify-center p-6 text-center gap-3">
              <FilePdf size={34} weight="duotone" className="text-[var(--accent-teal)]" />
              <div className="text-[14.5px] font-medium max-w-[280px] opacity-80">
                {pdfLoadError}
              </div>
            </div>
          ) : (
            <div className="h-full w-full flex items-center justify-center text-[14px] text-[var(--text-secondary)]">
              Opening PDF…
            </div>
          )
        ) : readerSettings.mode === 'paginated' ? (
          <div
            ref={columnsRef}
            className="h-full select-text"
            style={{
              columnWidth: `${Math.max(260, viewportWidth)}px`,
              columnGap: '0px',
              columnFill: 'auto',
              transform: `translate3d(${-localPage * viewportWidth + dragDeltaX}px, 0, 0)`,
              transition: isSwiping ? 'none' : 'transform 260ms cubic-bezier(0.22, 1, 0.36, 1)',
            }}
          >
            {renderChapterBody()}
          </div>
        ) : (
          <div
            ref={scrollRef}
            onScroll={handleScrollContainer}
            className="h-full overflow-y-auto no-scrollbar pb-36 select-text"
          >
            {renderChapterBody()}
            <div className="flex items-center justify-between px-6 py-8">
              <button
                type="button"
                disabled={chapterIndex === 0}
                onClick={() => {
                  hasInteractedRef.current = true;
                  setChapterIndex((c) => Math.max(0, c - 1));
                  scrollRef.current?.scrollTo({ top: 0 });
                }}
                className="px-4 py-2 rounded-full liquid-glass-reader text-[13.5px] font-semibold flex items-center gap-1 disabled:opacity-30 cursor-pointer"
              >
                <CaretLeft size={15} weight="bold" />
                Prev Chapter
              </button>
              <button
                type="button"
                disabled={chapterIndex >= book.chapters.length - 1}
                onClick={() => {
                  hasInteractedRef.current = true;
                  setChapterIndex((c) => Math.min(book.chapters.length - 1, c + 1));
                  scrollRef.current?.scrollTo({ top: 0 });
                }}
                className="px-4 py-2 rounded-full liquid-glass-reader text-[13.5px] font-semibold flex items-center gap-1 disabled:opacity-30 cursor-pointer"
              >
                Next Chapter
                <CaretRight size={15} weight="bold" />
              </button>
            </div>
          </div>
        )}
      </main>

      {/* Selection Floating Highlight & Dictionary Pill */}
      {selectionDraft && (
        <div className="fixed inset-x-0 bottom-[132px] z-30 flex justify-center px-4 pointer-events-none">
          <div className="pointer-events-auto liquid-glass-strong rounded-full px-3 py-2 flex items-center gap-2 shadow-2xl">
            {HIGHLIGHT_DOTS.map((d) => (
              <button
                key={d.color}
                type="button"
                aria-label={`Highlight ${d.color}`}
                onClick={() => handleCreateHighlight(d.color, false)}
                className="w-7 h-7 rounded-full border border-black/15 glass-press cursor-pointer"
                style={{ backgroundColor: d.hex }}
              />
            ))}
            <div className="w-[1px] h-5 bg-[var(--border-hairline)] mx-0.5" />
            <button
              type="button"
              onClick={() => handleCreateHighlight('yellow', true)}
              className="px-2.5 py-1 rounded-full text-[12.5px] font-semibold text-[var(--text-primary)] hover:bg-black/5 cursor-pointer flex items-center gap-1"
            >
              <Note size={15} />
              Note
            </button>
            <button
              type="button"
              onClick={handleLookupWord}
              className="px-2.5 py-1 rounded-full text-[12.5px] font-semibold text-[var(--accent-teal)] hover:bg-[var(--accent-teal-soft)] cursor-pointer flex items-center gap-1"
            >
              <BookOpenText size={15} />
              Define
            </button>
            {pdfOriginalMode && (
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(selectionDraft.text).catch(() => {});
                  window.getSelection()?.removeAllRanges();
                  setSelectionDraft(null);
                }}
                aria-label="Copy selection"
                className="p-1.5 rounded-full text-[var(--text-primary)] cursor-pointer"
              >
                <Copy size={16} />
              </button>
            )}
            <button
              type="button"
              onClick={async () => {
                const txt = selectionDraft.text;
                if (audiobookSettings.engine !== 'device' && cachedModels[audiobookSettings.engine]) {
                  kittenClient.unlockAudio();
                  const voice = resolveVoiceForEngine(audiobookSettings.voiceKey, audiobookSettings.engine);
                  try {
                    const samples = await kittenClient.synthesize({
                      modelId: audiobookSettings.engine,
                      text: txt,
                      voiceKey: voice.key,
                      speed: audiobookSettings.rate,
                    });
                    await kittenClient.playSamples(samples, audiobookSettings.warmth);
                    return;
                  } catch {
                    // fallback to device speech below
                  }
                }
                if ('speechSynthesis' in window) {
                  window.speechSynthesis.cancel();
                  const u = new SpeechSynthesisUtterance(txt);
                  u.rate = audiobookSettings.rate;
                  window.speechSynthesis.speak(u);
                }
              }}
              aria-label="Speak selection"
              className="p-1.5 rounded-full text-[var(--text-primary)] cursor-pointer"
            >
              <SpeakerHigh size={16} />
            </button>
          </div>
        </div>
      )}

      {/* Existing Highlight Quick Edit Popover */}
      {editingHighlight && !selectionDraft && !pdfOriginalMode && (
        <div className="fixed inset-x-0 bottom-[132px] z-30 flex justify-center px-4 pointer-events-none">
          <div className="pointer-events-auto liquid-glass-strong rounded-full px-3.5 py-2 flex items-center gap-2.5 shadow-2xl">
            <button
              type="button"
              onClick={() => {
                setNoteComposerFor(editingHighlight);
                setNoteText(editingHighlight.note || '');
                setEditingHighlight(null);
              }}
              className="text-[12.5px] font-semibold text-[var(--accent-teal)] flex items-center gap-1 cursor-pointer"
            >
              <Note size={15} />
              {editingHighlight.note ? 'Edit Note' : 'Add Note'}
            </button>
            <button
              type="button"
              onClick={() => {
                onShareQuote(book, editingHighlight);
                setEditingHighlight(null);
              }}
              className="text-[12.5px] font-semibold flex items-center gap-1 cursor-pointer"
            >
              <Export size={15} />
              Share
            </button>
            <button
              type="button"
              onClick={async () => {
                await onDeleteHighlight(editingHighlight.id);
                setEditingHighlight(null);
              }}
              className="text-[12.5px] font-semibold text-red-500 flex items-center gap-1 cursor-pointer"
            >
              <Trash size={15} />
              Remove
            </button>
          </div>
        </div>
      )}

      {/* Floating Liquid Glass Audiobook Mini-Player */}
      {(isSpeaking || isSynthesizing || speakingLoc) && !showAudio && !selectionDraft && !editingHighlight && (
        <div className="px-4 pb-2 z-20">
          <div
            className={`max-w-[460px] mx-auto rounded-full px-3 py-1.5 flex items-center gap-2.5 shadow-lg ${
              palette.isDark ? 'liquid-glass-reader-dark' : 'liquid-glass-reader'
            }`}
          >
            <button
              type="button"
              onClick={() => setShowAudio(true)}
              className="flex items-center gap-2 flex-1 min-w-0 text-left cursor-pointer"
            >
              <span className="w-7 h-7 rounded-full bg-[var(--accent-teal)] text-white flex items-center justify-center shrink-0">
                {isSpeaking ? (
                  <span className="flex items-end gap-[2px] h-3">
                    <span className="w-[2px] h-full rounded-full bg-white eq-bar-1 origin-bottom" />
                    <span className="w-[2px] h-full rounded-full bg-white eq-bar-2 origin-bottom" />
                    <span className="w-[2px] h-full rounded-full bg-white eq-bar-3 origin-bottom" />
                  </span>
                ) : (
                  <Headphones size={14} weight="fill" />
                )}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[11px] font-bold text-[var(--accent-teal)] leading-tight truncate">
                  {audiobookSettings.engine === 'device'
                    ? 'Device Voice'
                    : resolveVoiceForEngine(audiobookSettings.voiceKey, audiobookSettings.engine).name}
                  {isSynthesizing ? ' · Generating…' : ''}
                </span>
                <span className="block text-[11.5px] opacity-75 truncate leading-tight">
                  {speakingLoc?.sentence.text || 'Preparing audiobook…'}
                </span>
              </span>
            </button>

            <div className="flex items-center gap-0.5 shrink-0">
              <button
                type="button"
                onClick={() => handleStepSentence(-1)}
                aria-label="Previous sentence"
                className="w-8 h-8 rounded-full flex items-center justify-center glass-press cursor-pointer"
              >
                <SkipBack size={15} weight="fill" />
              </button>
              <button
                type="button"
                onClick={toggleSpeak}
                aria-label={isSpeaking ? 'Pause audiobook' : 'Resume audiobook'}
                className="w-8 h-8 rounded-full bg-[var(--accent-teal)] text-white flex items-center justify-center glass-press cursor-pointer"
              >
                {isSpeaking ? <Pause size={15} weight="fill" /> : <Play size={15} weight="fill" />}
              </button>
              <button
                type="button"
                onClick={() => handleStepSentence(1)}
                aria-label="Next sentence"
                className="w-8 h-8 rounded-full flex items-center justify-center glass-press cursor-pointer"
              >
                <SkipForward size={15} weight="fill" />
              </button>
              <button
                type="button"
                onClick={() => stopAudiobook(true)}
                aria-label="Stop audiobook"
                className="w-7 h-7 rounded-full flex items-center justify-center opacity-60 hover:opacity-100 cursor-pointer"
              >
                <X size={14} weight="bold" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Bottom Floating Liquid Glass Scrubber + Toolbar */}
      <footer
        className={`pb-safe px-4 pt-1 z-20 transition-all duration-200 ${
          chromeVisible ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-6 pointer-events-none'
        }`}
      >
        <div className="max-w-[460px] mx-auto space-y-2.5 relative">
          {scrubRatio !== null && (
            <div className="absolute -top-12 left-1/2 -translate-x-1/2 px-4 py-1.5 rounded-full liquid-glass-strong text-[12.5px] font-semibold whitespace-nowrap shadow-lg">
              Page {scrubPreviewPage} of {totalBookPages} · {Math.round(scrubRatio * 100)}%
            </div>
          )}

          {/* Tick-Mark Page Scrubber Capsule */}
          <div
            ref={scrubberRef}
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              updateScrubFromClientX(e.clientX, false);
            }}
            onPointerMove={(e) => {
              if (e.buttons > 0 || e.pressure > 0) {
                updateScrubFromClientX(e.clientX, false);
              }
            }}
            onPointerUp={(e) => updateScrubFromClientX(e.clientX, true)}
            className={`h-[38px] rounded-full px-4 flex items-center justify-between relative cursor-ew-resize select-none touch-none ${
              palette.isDark ? 'liquid-glass-reader-dark' : 'liquid-glass-reader'
            }`}
            role="slider"
            aria-label="Book page scrubber"
            aria-valuemin={1}
            aria-valuemax={totalBookPages}
            aria-valuenow={globalPage}
          >
            {Array.from({ length: 42 }).map((_, i) => (
              <span
                key={i}
                className={`w-[1.5px] rounded-full ${
                  i % 7 === 0 ? 'h-3.5 opacity-45' : 'h-2 opacity-22'
                }`}
                style={{ backgroundColor: palette.fg }}
              />
            ))}

            <div
              className={`absolute top-1 bottom-1 w-10 -ml-5 rounded-full shadow-md border flex items-center justify-center pointer-events-none ${
                palette.isDark ? 'bg-white/25 border-white/40' : 'bg-white/85 border-white'
              }`}
              style={{
                left: `calc(18px + (100% - 36px) * ${scrubDisplayRatio})`,
              }}
            >
              <div className="w-[2px] h-3.5 rounded-full bg-[var(--accent-teal)]" />
            </div>
          </div>

          {/* Bottom Action Row */}
          <div className="flex items-center justify-between gap-2">
            <GlassPill readerMode readerDark={palette.isDark} className="px-1 py-0.5 shrink-0">
              <button
                type="button"
                onClick={() => setShowAppearance(true)}
                aria-label="Appearance and reading tools"
                className="px-3 h-10 rounded-full text-[15px] font-semibold tracking-tight glass-press cursor-pointer"
              >
                AA
              </button>
              <div className="w-[0.5px] h-5 bg-current opacity-15" />
              <button
                type="button"
                onClick={() => setShowAudio(true)}
                aria-label="Read aloud and soundscapes"
                className={`px-3 h-10 rounded-full flex items-center justify-center glass-press cursor-pointer ${
                  isSpeaking ? 'text-[var(--accent-teal)]' : ''
                }`}
              >
                <SpeakerHigh size={19} weight={isSpeaking ? 'fill' : 'regular'} />
              </button>
            </GlassPill>

            <button
              type="button"
              onClick={() =>
                setFooterStatMode((m) =>
                  m === 'pages' ? 'chTime' : m === 'chTime' ? 'bookTime' : 'pages'
                )
              }
              className={`px-4 py-1.5 rounded-full flex flex-col items-center justify-center min-w-0 glass-press cursor-pointer ${
                palette.isDark ? 'liquid-glass-reader-dark' : 'liquid-glass-reader'
              }`}
            >
              <span className="text-[12px] font-semibold leading-tight tabular-nums whitespace-nowrap">
                Page {globalPage} of {totalBookPages} ({bookPercent}%)
              </span>
              <span
                className="text-[10.5px] leading-tight whitespace-nowrap mt-0.5"
                style={{ color: palette.muted }}
              >
                {footerSubtext}
              </span>
            </button>

            <GlassCircleButton
              size="md"
              readerMode
              readerDark={palette.isDark}
              onClick={() => setShowQuickNote(true)}
              aria-label="Quick page note"
            >
              <Note size={19} weight="regular" />
            </GlassCircleButton>
          </div>
        </div>
      </footer>

      {/* Reader Sheets */}
      <ReaderAppearanceSheet
        open={showAppearance}
        onClose={() => setShowAppearance(false)}
        readerSettings={readerSettings}
        onChange={onUpdateReaderSettings}
        onOpenSpeedReader={() =>
          onOpenSpeedReader(book, chapterIndex, estimateCurrentParagraph())
        }
        isPdf={pdfOriginalMode}
        pdfLayoutMode={pdfLayoutMode}
        pdfZoom={pdfZoom}
        onChangePdfLayout={(mode) => setPdfLayoutMode(mode)}
        onChangePdfZoom={(z) => setPdfZoom(z)}
      />

      <ReaderTocXRaySheet
        open={showToc}
        onClose={() => setShowToc(false)}
        book={book}
        currentChapterIndex={chapterIndex}
        currentPdfPage={pdfOriginalMode ? pdfPage : undefined}
        bookmarks={bookBookmarks}
        highlights={bookHighlights}
        wpm={wpm}
        onJumpTo={(ci, pi = 0, targetPdfPage) => {
          hasInteractedRef.current = true;
          if (pdfOriginalMode) {
            const targetChapter = book.chapters[ci];
            jumpToPdfPage(targetPdfPage || targetChapter?.pdfPageStart || 1);
            return;
          }
          setChapterIndex(ci);
          setJumpTarget(pi);
        }}
        onDeleteBookmark={onDeleteBookmark}
      />

      <ReaderAudioSheet
        open={showAudio}
        onClose={() => setShowAudio(false)}
        isPdf={pdfOriginalMode}
        isSpeaking={isSpeaking}
        isSynthesizing={isSynthesizing}
        currentSentenceText={speakingLoc?.sentence.text}
        audiobookSettings={audiobookSettings}
        onChangeAudiobookSettings={(nextAb) => {
          audiobookRef.current = nextAb;
          setTtsError(null);
          onUpdateAudiobookSettings(nextAb);
          if (isSpeaking && speakingLoc) {
            startAudiobookFrom({
              ci: speakingLoc.ci,
              pi: speakingLoc.pi,
              si: speakingLoc.si,
              pdfPage: speakingLoc.pdfPage,
            });
          }
        }}
        cachedModels={cachedModels}
        loadProgress={loadProgress}
        ttsError={ttsError}
        voices={voices}
        selectedVoiceUri={selectedVoiceUri}
        sleepMinutesLeft={sleepMinutesLeft}
        keepScreenAwake={Boolean(readerSettings.keepScreenAwake)}
        onToggleKeepScreenAwake={() =>
          onUpdateReaderSettings({
            ...readerSettings,
            keepScreenAwake: !readerSettings.keepScreenAwake,
          })
        }
        onToggleSpeak={toggleSpeak}
        onStepSentence={handleStepSentence}
        onPreviewVoice={handlePreviewVoice}
        previewingVoiceKey={previewingVoiceKey}
        onChangeDeviceVoice={(uri) => {
          setSelectedVoiceUri(uri);
          if (isSpeaking && speakingLoc) {
            startAudiobookFrom({
              ci: speakingLoc.ci,
              pi: speakingLoc.pi,
              si: speakingLoc.si,
              pdfPage: speakingLoc.pdfPage,
            });
          }
        }}
        onSetSleepTimer={setSleepMinutesLeft}
        onExportAudiobookWav={handleExportAudiobookWav}
        exportProgress={exportProgress}
      />

      <ReaderSearchSheet
        open={showSearch}
        onClose={() => setShowSearch(false)}
        book={book}
        pdfDoc={pdfDoc}
        onJumpTo={(ci, pi, targetPdfPage) => {
          hasInteractedRef.current = true;
          if (pdfOriginalMode) {
            jumpToPdfPage(targetPdfPage || 1);
            return;
          }
          setChapterIndex(ci);
          setJumpTarget(pi);
        }}
      />

      {/* Note Composer Sheet */}
      <GlassSheet
        open={Boolean(noteComposerFor)}
        onClose={() => setNoteComposerFor(null)}
        title="Add Margin Note"
      >
        {noteComposerFor && (
          <div className="space-y-3">
            <div className="p-3 rounded-2xl bg-[var(--bg-card-muted)] text-[13.5px] line-clamp-3">
              “{noteComposerFor.text}”
            </div>
            <textarea
              rows={4}
              autoFocus
              placeholder="Write your thoughts on this passage..."
              value={noteText}
              onChange={(e) => setNoteText(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-2xl bg-[var(--bg-card-muted)] border border-[var(--border-hairline)] text-[14.5px] outline-none focus:border-[var(--accent-teal)]"
            />
            <button
              type="button"
              onClick={async () => {
                await onAddHighlight({
                  ...noteComposerFor,
                  note: noteText.trim() || undefined,
                });
                setNoteComposerFor(null);
              }}
              className="w-full py-3 rounded-2xl bg-[var(--accent-teal)] text-white font-semibold cursor-pointer"
            >
              Save Note
            </button>
          </div>
        )}
      </GlassSheet>

      {/* Quick Page Note Sheet */}
      <GlassSheet
        open={showQuickNote}
        onClose={() => setShowQuickNote(false)}
        title={`Quick Note · ${currentPageLabel}`}
      >
        <div className="space-y-3">
          <div className="text-[12.5px] text-[var(--text-secondary)] flex items-center gap-1.5">
            <HighlighterCircle size={16} className="text-[var(--accent-teal)]" />
            <span>
              {pdfOriginalMode
                ? `Attaches a note to PDF ${currentPageLabel}`
                : `Attaches a quote & note for the current passage (${chapter.title})`}
            </span>
          </div>
          <textarea
            rows={4}
            placeholder="Jot down a reaction, idea, or summary for this page..."
            value={quickNoteText}
            onChange={(e) => setQuickNoteText(e.target.value)}
            className="w-full px-3.5 py-2.5 rounded-2xl bg-[var(--bg-card-muted)] border border-[var(--border-hairline)] text-[14.5px] outline-none focus:border-[var(--accent-teal)]"
          />
          <button
            type="button"
            onClick={async () => {
              const pi = pdfOriginalMode ? 0 : estimateCurrentParagraph();
              const para = pdfOriginalMode
                ? `${book.title} — ${currentPageLabel}`
                : chapter.paragraphs[pi] || chapter.title;
              const excerpt = para.slice(0, Math.min(para.length, 130));
              await onAddHighlight({
                id: `hl-${Date.now()}`,
                bookId: book.id,
                chapterIndex: pdfOriginalMode ? 0 : chapterIndex,
                paragraphIndex: pi,
                startOffset: 0,
                endOffset: excerpt.length,
                text: excerpt,
                note: quickNoteText.trim() || undefined,
                color: 'yellow',
                pageLabel: currentPageLabel,
                pdfPage: pdfOriginalMode ? pdfPage : undefined,
                createdAt: Date.now(),
              });
              setQuickNoteText('');
              setShowQuickNote(false);
            }}
            className="w-full py-3 rounded-2xl bg-[var(--accent-teal)] text-white font-semibold cursor-pointer"
          >
            Save to Notes
          </button>
        </div>
      </GlassSheet>

      {/* Dictionary Lookup Sheet */}
      <GlassSheet
        open={Boolean(dictResult)}
        onClose={() => setDictResult(null)}
        title="Dictionary & Vocabulary"
      >
        {dictResult && (
          <div className="space-y-3">
            <div>
              <div className="text-[24px] font-bold capitalize tracking-tight">
                {dictResult.word}
              </div>
              <div className="text-[13px] text-[var(--text-secondary)]">
                {dictResult.phonetic} {dictResult.partOfSpeech ? `· ${dictResult.partOfSpeech}` : ''}
              </div>
            </div>
            <p className="text-[15px] leading-relaxed">
              {dictLoading ? 'Searching dictionary…' : dictResult.definition}
            </p>
            {dictResult.example && (
              <p className="text-[13.5px] italic text-[var(--text-secondary)]">
                “{dictResult.example}”
              </p>
            )}
            <button
              type="button"
              disabled={vocabSavedMsg}
              onClick={async () => {
                await onSaveVocab({
                  id: `vocab-${Date.now()}`,
                  word: dictResult.word,
                  phonetic: dictResult.phonetic,
                  partOfSpeech: dictResult.partOfSpeech,
                  definition: dictResult.definition,
                  example: dictResult.example,
                  bookId: book.id,
                  bookTitle: book.title,
                  mastery: 0,
                  createdAt: Date.now(),
                });
                setVocabSavedMsg(true);
              }}
              className="w-full py-3 rounded-2xl bg-[var(--accent-teal)] text-white font-semibold cursor-pointer disabled:opacity-75"
            >
              {vocabSavedMsg ? '✓ Saved to Vocab Vault' : 'Save to Vocab Flashcards'}
            </button>
          </div>
        )}
      </GlassSheet>
    </div>
  );
};
