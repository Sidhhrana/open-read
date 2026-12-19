export type TabId = 'home' | 'library' | 'notes';

export type HighlightColor = 'yellow' | 'green' | 'cyan' | 'purple' | 'pink';

export type ReaderTheme = 'paper' | 'white' | 'sepia' | 'slate' | 'oled';

export type ReaderFont = 'newsreader' | 'literata' | 'sans' | 'dyslexic' | 'mono';

export type LibraryFilter = 'all' | 'reading' | 'finished' | 'unread';

export type LibrarySort = 'recent' | 'title' | 'author' | 'progress';

export interface Chapter {
  id: string;
  title: string;
  displayHeading: string;
  paragraphs: string[];
  pdfPageStart?: number;
}

export interface Book {
  id: string;
  title: string;
  author: string;
  coverColor: string;
  coverAccent: string;
  coverImage?: string; // optional data URL from EPUB / PDF page 1 / custom upload
  pdfThumbnail?: string; // preserved rendered Page 1 image so user can toggle Cloth vs PDF Cover
  sourceType?: 'builtin' | 'epub' | 'pdf' | 'text';
  pdfTotalPages?: number;
  currentPdfPage?: number;
  preferOriginalPdf?: boolean;
  pdfLayoutMode?: 'scroll' | 'page';
  totalWords: number;
  chapters: Chapter[];
  addedAt: number;
  lastOpenedAt: number;
  // Progress
  currentChapterIndex: number;
  currentParagraphIndex: number;
  progress: number; // 0 to 1
  finished: boolean;
  finishedAt?: number;
  collection?: string;
  isPreloaded?: boolean;
}

export interface Highlight {
  id: string;
  bookId: string;
  chapterIndex: number;
  paragraphIndex: number;
  startOffset: number;
  endOffset: number;
  text: string;
  note?: string;
  color: HighlightColor;
  pageLabel: string;
  pdfPage?: number;
  createdAt: number;
}

export interface Bookmark {
  id: string;
  bookId: string;
  chapterIndex: number;
  paragraphIndex: number;
  pdfPage?: number;
  pageLabel: string;
  snippet: string;
  createdAt: number;
}

export interface VocabItem {
  id: string;
  word: string;
  phonetic?: string;
  partOfSpeech?: string;
  definition: string;
  example?: string;
  bookId?: string;
  bookTitle?: string;
  mastery: number; // 0..3
  createdAt: number;
}

export interface DailyReadingLog {
  date: string; // YYYY-MM-DD
  seconds: number;
}

export interface AppStats {
  dailyGoalMinutes: number;
  totalSecondsRead: number;
  wordsPerMinute: number;
  streakOffsetDays: number;
  dailyLogs: Record<string, number>; // date -> seconds
  lastReadDate: string;
}

export type TtsEngine = 'kitten-nano' | 'kitten-mini' | 'device';
export type TtsModulation = 'expressive' | 'calm' | 'neutral';
export type TtsWarmth = 'deep' | 'natural' | 'bright';

export interface AudiobookSettings {
  engine: TtsEngine;
  voiceKey: string;
  rate: number;
  modulation: TtsModulation;
  dialogueShift: boolean;
  warmth: TtsWarmth;
}

export interface ReaderSettings {
  theme: ReaderTheme;
  font: ReaderFont;
  fontSize: number; // 15..28
  lineHeight: number; // 1.35..2.0
  margin: 'compact' | 'standard' | 'wide';
  mode: 'paginated' | 'scroll';
  bionicReading: boolean;
  bionicStrength: 1 | 2 | 3;
  focusBand: boolean;
  textAlign: 'left' | 'justify';
  keepScreenAwake?: boolean;
}

export interface AppSettings {
  appearance: 'light' | 'dark' | 'system';
  reader: ReaderSettings;
  audiobook?: AudiobookSettings;
}

export interface XRayData {
  characters: { name: string; count: number }[];
  keywords: { word: string; count: number }[];
  estimatedMinutes: number;
  avgSentenceLength: number;
  recapItems: { chapterTitle: string; opening: string }[];
}
