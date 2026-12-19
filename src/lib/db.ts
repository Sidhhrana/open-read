import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type {
  AppSettings,
  AppStats,
  Book,
  Bookmark,
  Highlight,
  VocabItem,
} from '../types';

interface OpenReadDB extends DBSchema {
  books: {
    key: string;
    value: Book;
  };
  highlights: {
    key: string;
    value: Highlight;
    indexes: { 'by-book': string };
  };
  bookmarks: {
    key: string;
    value: Bookmark;
    indexes: { 'by-book': string };
  };
  vocab: {
    key: string;
    value: VocabItem;
  };
  pdfBlobs: {
    key: string;
    value: { bookId: string; blob: Blob };
  };
  meta: {
    key: string;
    value: unknown;
  };
}

const DB_NAME = 'open-read-db';
const DB_VERSION = 2;

export const DEFAULT_SETTINGS: AppSettings = {
  appearance: 'light',
  reader: {
    theme: 'paper',
    font: 'newsreader',
    fontSize: 18,
    lineHeight: 1.62,
    margin: 'standard',
    mode: 'paginated',
    bionicReading: false,
    bionicStrength: 2,
    focusBand: false,
    textAlign: 'left',
    keepScreenAwake: false,
  },
  audiobook: {
    engine: 'kitten-nano',
    voiceKey: 'eleanor',
    rate: 1.0,
    modulation: 'expressive',
    dialogueShift: true,
    warmth: 'natural',
  },
};

export function toDateKey(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function shiftDateKey(daysAgo: number): string {
  const d = new Date();
  d.setHours(12, 0, 0, 0);
  d.setDate(d.getDate() - daysAgo);
  return toDateKey(d);
}

export function buildEmptyStats(): AppStats {
  return {
    dailyGoalMinutes: 30,
    totalSecondsRead: 0,
    wordsPerMinute: 235,
    streakOffsetDays: 0,
    dailyLogs: {},
    lastReadDate: toDateKey(),
  };
}

let dbPromise: Promise<IDBPDatabase<OpenReadDB>> | null = null;

export function getDB(): Promise<IDBPDatabase<OpenReadDB>> {
  if (!dbPromise) {
    dbPromise = openDB<OpenReadDB>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('books')) {
          db.createObjectStore('books', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('highlights')) {
          const hl = db.createObjectStore('highlights', { keyPath: 'id' });
          hl.createIndex('by-book', 'bookId');
        }
        if (!db.objectStoreNames.contains('bookmarks')) {
          const bm = db.createObjectStore('bookmarks', { keyPath: 'id' });
          bm.createIndex('by-book', 'bookId');
        }
        if (!db.objectStoreNames.contains('vocab')) {
          db.createObjectStore('vocab', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('pdfBlobs')) {
          db.createObjectStore('pdfBlobs', { keyPath: 'bookId' });
        }
        if (!db.objectStoreNames.contains('meta')) {
          db.createObjectStore('meta');
        }
      },
    });
  }
  return dbPromise;
}

const SEEDED_BOOK_IDS = new Set([
  'pride-and-prejudice',
  'alice-in-wonderland',
  'moby-dick',
  'frankenstein',
]);

const SEEDED_HIGHLIGHT_IDS = ['hl-seed-1', 'hl-seed-2', 'hl-seed-3', 'hl-seed-4'];
const SEEDED_VOCAB_IDS = ['vocab-1', 'vocab-2'];

/**
 * Ensures clean initial state (zero placeholder stats/books/notes) and strips any previously seeded demo items.
 */
export async function ensureSeeded(): Promise<void> {
  const db = await getDB();
  const cleanSlateDone = await db.get('meta', 'clean_slate_v1');

  if (!cleanSlateDone) {
    const existingBooks = await db.getAll('books');
    for (const b of existingBooks) {
      if (b.isPreloaded || SEEDED_BOOK_IDS.has(b.id)) {
        await db.delete('books', b.id);
      }
    }
    for (const hid of SEEDED_HIGHLIGHT_IDS) {
      await db.delete('highlights', hid);
    }
    for (const vid of SEEDED_VOCAB_IDS) {
      await db.delete('vocab', vid);
    }

    const oldSeeded = await db.get('meta', 'seeded_v1');
    if (oldSeeded) {
      await db.put('meta', buildEmptyStats(), 'stats');
    }

    await db.put('meta', true, 'clean_slate_v1');
  }

  const existingStats = await db.get('meta', 'stats');
  if (!existingStats) {
    await db.put('meta', buildEmptyStats(), 'stats');
  }
  const existingSettings = await db.get('meta', 'settings');
  if (!existingSettings) {
    await db.put('meta', DEFAULT_SETTINGS, 'settings');
  }
}

export async function getAllBooks(): Promise<Book[]> {
  const db = await getDB();
  return db.getAll('books');
}

export async function saveBook(book: Book): Promise<void> {
  const db = await getDB();
  await db.put('books', book);
}

export async function deleteBook(bookId: string): Promise<void> {
  const db = await getDB();
  await db.delete('books', bookId);
  await db.delete('pdfBlobs', bookId).catch(() => {});
  const hls = await db.getAllFromIndex('highlights', 'by-book', bookId);
  for (const h of hls) await db.delete('highlights', h.id);
  const bms = await db.getAllFromIndex('bookmarks', 'by-book', bookId);
  for (const b of bms) await db.delete('bookmarks', b.id);
}

export async function savePdfBlob(bookId: string, blob: Blob): Promise<void> {
  const db = await getDB();
  await db.put('pdfBlobs', { bookId, blob });
}

export async function getPdfBlob(bookId: string): Promise<Blob | null> {
  const db = await getDB();
  const row = await db.get('pdfBlobs', bookId);
  return row?.blob || null;
}

export async function getAllHighlights(): Promise<Highlight[]> {
  const db = await getDB();
  return db.getAll('highlights');
}

export async function saveHighlight(highlight: Highlight): Promise<void> {
  const db = await getDB();
  await db.put('highlights', highlight);
}

export async function deleteHighlight(id: string): Promise<void> {
  const db = await getDB();
  await db.delete('highlights', id);
}

export async function getAllBookmarks(): Promise<Bookmark[]> {
  const db = await getDB();
  return db.getAll('bookmarks');
}

export async function saveBookmark(bookmark: Bookmark): Promise<void> {
  const db = await getDB();
  await db.put('bookmarks', bookmark);
}

export async function deleteBookmark(id: string): Promise<void> {
  const db = await getDB();
  await db.delete('bookmarks', id);
}

export async function getAllVocab(): Promise<VocabItem[]> {
  const db = await getDB();
  return db.getAll('vocab');
}

export async function saveVocabItem(item: VocabItem): Promise<void> {
  const db = await getDB();
  await db.put('vocab', item);
}

export async function deleteVocabItem(id: string): Promise<void> {
  const db = await getDB();
  await db.delete('vocab', id);
}

export async function getStats(): Promise<AppStats> {
  const db = await getDB();
  const s = (await db.get('meta', 'stats')) as AppStats | undefined;
  return s || buildEmptyStats();
}

export async function saveStats(stats: AppStats): Promise<void> {
  const db = await getDB();
  await db.put('meta', stats, 'stats');
}

export async function getSettings(): Promise<AppSettings> {
  const db = await getDB();
  const s = (await db.get('meta', 'settings')) as Partial<AppSettings> | undefined;
  return {
    ...DEFAULT_SETTINGS,
    ...s,
    reader: {
      ...DEFAULT_SETTINGS.reader,
      ...(s?.reader || {}),
    },
    audiobook: {
      ...DEFAULT_SETTINGS.audiobook!,
      ...(s?.audiobook || {}),
    },
  };
}

export async function saveSettings(settings: AppSettings): Promise<void> {
  const db = await getDB();
  await db.put('meta', settings, 'settings');
}

export function computeStreak(stats: AppStats): number {
  let streak = 0;
  for (let i = 0; i < 365; i++) {
    const key = shiftDateKey(i);
    if ((stats.dailyLogs[key] || 0) >= 60) {
      streak++;
    } else if (i === 0) {
      continue;
    } else {
      break;
    }
  }
  return streak;
}

export async function exportFullBackup(): Promise<string> {
  const [books, highlights, bookmarks, vocab, stats, settings] = await Promise.all([
    getAllBooks(),
    getAllHighlights(),
    getAllBookmarks(),
    getAllVocab(),
    getStats(),
    getSettings(),
  ]);
  return JSON.stringify(
    {
      version: 1,
      exportedAt: new Date().toISOString(),
      books,
      highlights,
      bookmarks,
      vocab,
      stats,
      settings,
    },
    null,
    2
  );
}

export async function importFullBackup(jsonStr: string): Promise<void> {
  const data = JSON.parse(jsonStr);
  const db = await getDB();
  if (Array.isArray(data.books)) {
    for (const b of data.books) await db.put('books', b);
  }
  if (Array.isArray(data.highlights)) {
    for (const h of data.highlights) await db.put('highlights', h);
  }
  if (Array.isArray(data.bookmarks)) {
    for (const bm of data.bookmarks) await db.put('bookmarks', bm);
  }
  if (Array.isArray(data.vocab)) {
    for (const v of data.vocab) await db.put('vocab', v);
  }
  if (data.stats) await db.put('meta', data.stats, 'stats');
  if (data.settings) await db.put('meta', data.settings, 'settings');
}
