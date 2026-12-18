import type { Book, Chapter, XRayData } from '../types';

const COVER_PALETTES: { color: string; accent: string }[] = [
  { color: '#274736', accent: '#D7C28D' }, // Forest Green
  { color: '#591D26', accent: '#DFC7B8' }, // Burgundy
  { color: '#1A2E4C', accent: '#C7D2E0' }, // Deep Navy
  { color: '#D5AF43', accent: '#2A2414' }, // Mustard Gold
  { color: '#2C353D', accent: '#DCE2E8' }, // Slate Charcoal
  { color: '#4A2545', accent: '#E8D5E5' }, // Plum
  { color: '#8C3B2B', accent: '#F2DFD3' }, // Terracotta
  { color: '#145357', accent: '#D4EAEB' }, // Deep Teal
];

export function pickCoverPalette(seed: string): { color: string; accent: string } {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) | 0;
  }
  return COVER_PALETTES[Math.abs(hash) % COVER_PALETTES.length];
}

function countWordsInChapters(chapters: Chapter[]): number {
  return chapters.reduce(
    (sum, ch) => sum + ch.paragraphs.reduce((ps, p) => ps + p.split(/\s+/).filter(Boolean).length, 0),
    0
  );
}

/**
 * Splits plain text / markdown into structured chapters & clean paragraphs.
 */
export function parsePlainTextBook(
  rawText: string,
  title: string,
  author: string,
  palette?: { color: string; accent: string }
): Book {
  const normalized = rawText.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
  const headingRegex = /^(?:#{1,3}\s+.+|(?:CHAPTER|Chapter|PART|Part|LETTER|Letter|SECTION|Section)\s+(?:[IVXLCDM]+|\d+)(?:[^\n]*))$/gm;
  const matches = [...normalized.matchAll(headingRegex)];

  const chapters: Chapter[] = [];

  if (matches.length >= 2) {
    // Handle optional preface before first heading
    const pre = normalized.slice(0, matches[0].index).trim();
    if (pre.length > 180) {
      const preParas = pre
        .split(/\n\s*\n/)
        .map((p) => p.replace(/\s+/g, ' ').trim())
        .filter(Boolean);
      if (preParas.length) {
        chapters.push({
          id: 'ch-0',
          title: 'Introduction',
          displayHeading: 'Introduction',
          paragraphs: preParas,
        });
      }
    }

    for (let i = 0; i < matches.length; i++) {
      const start = (matches[i].index || 0) + matches[i][0].length;
      const end = i + 1 < matches.length ? matches[i + 1].index || normalized.length : normalized.length;
      const heading = matches[i][0].replace(/^#+\s*/, '').trim();
      const body = normalized.slice(start, end).trim();
      const paragraphs = body
        .split(/\n\s*\n/)
        .map((p) => p.replace(/\s+/g, ' ').trim())
        .filter(Boolean);
      if (paragraphs.length > 0) {
        chapters.push({
          id: `ch-${chapters.length + 1}`,
          title: heading,
          displayHeading: heading,
          paragraphs,
        });
      }
    }
  } else {
    const allParas = normalized
      .split(/\n\s*\n/)
      .map((p) => p.replace(/^#+\s*/, '').replace(/\s+/g, ' ').trim())
      .filter(Boolean);

    // Group into ~20 paragraphs per section for smooth navigation
    const chunkSize = 24;
    if (allParas.length <= chunkSize) {
      chapters.push({
        id: 'ch-1',
        title: title,
        displayHeading: title,
        paragraphs: allParas.length ? allParas : ['(Empty document)'],
      });
    } else {
      for (let i = 0; i < allParas.length; i += chunkSize) {
        const partNum = Math.floor(i / chunkSize) + 1;
        chapters.push({
          id: `ch-${partNum}`,
          title: `Section ${partNum}`,
          displayHeading: `Part ${partNum}`,
          paragraphs: allParas.slice(i, i + chunkSize),
        });
      }
    }
  }

  const chosen = palette || pickCoverPalette(title);
  const now = Date.now();
  return {
    id: `book-${now}-${Math.random().toString(36).slice(2, 7)}`,
    title: title.trim() || 'Untitled Book',
    author: author.trim() || 'Unknown Author',
    coverColor: chosen.color,
    coverAccent: chosen.accent,
    totalWords: countWordsInChapters(chapters),
    chapters,
    addedAt: now,
    lastOpenedAt: now,
    currentChapterIndex: 0,
    currentParagraphIndex: 0,
    progress: 0,
    finished: false,
    collection: 'Imported',
  };
}

/**
 * Parses a standard .epub file completely inside the browser using JSZip.
 */
export async function parseEpubFile(file: File): Promise<Book> {
  const { default: JSZip } = await import('jszip');
  const buffer = await file.arrayBuffer();
  const zip = await JSZip.loadAsync(buffer);
  const parser = new DOMParser();

  const containerXml = await zip.file('META-INF/container.xml')?.async('string');
  if (!containerXml) throw new Error('Invalid EPUB: missing container.xml');
  const containerDoc = parser.parseFromString(containerXml, 'application/xml');
  const opfPath = containerDoc.querySelector('rootfile')?.getAttribute('full-path');
  if (!opfPath) throw new Error('Invalid EPUB: missing rootfile path');

  const opfDir = opfPath.includes('/') ? opfPath.slice(0, opfPath.lastIndexOf('/') + 1) : '';
  const opfXml = await zip.file(opfPath)?.async('string');
  if (!opfXml) throw new Error('Invalid EPUB: missing OPF manifest');
  const opfDoc = parser.parseFromString(opfXml, 'application/xml');

  const getMetaText = (tag: string) =>
    opfDoc.getElementsByTagNameNS('*', tag)[0]?.textContent?.trim() ||
    opfDoc.querySelector(tag)?.textContent?.trim() ||
    '';

  const title = getMetaText('title') || file.name.replace(/\.epub$/i, '');
  const author = getMetaText('creator') || 'Unknown Author';

  // Manifest lookup
  const manifest: Record<string, { href: string; mediaType: string; properties: string }> = {};
  const items = Array.from(opfDoc.querySelectorAll('manifest > item'));
  for (const item of items) {
    const id = item.getAttribute('id') || '';
    const href = item.getAttribute('href') || '';
    const mediaType = item.getAttribute('media-type') || '';
    const properties = item.getAttribute('properties') || '';
    if (id && href) manifest[id] = { href, mediaType, properties };
  }

  // Try extracting embedded cover image
  let coverImage: string | undefined;
  const coverMetaId = opfDoc.querySelector('meta[name="cover"]')?.getAttribute('content');
  const coverItem =
    (coverMetaId && manifest[coverMetaId]) ||
    Object.values(manifest).find((m) => m.properties.includes('cover-image')) ||
    Object.values(manifest).find((m) => /cover/i.test(m.href) && m.mediaType.startsWith('image/'));

  if (coverItem) {
    const resolvedCover = decodeURIComponent(opfDir + coverItem.href);
    const coverFile = zip.file(resolvedCover) || zip.file(coverItem.href);
    if (coverFile) {
      const base64 = await coverFile.async('base64');
      coverImage = `data:${coverItem.mediaType || 'image/jpeg'};base64,${base64}`;
    }
  }

  // Spine order
  const spineRefs = Array.from(opfDoc.querySelectorAll('spine > itemref')).map((el) =>
    el.getAttribute('idref')
  );

  const chapters: Chapter[] = [];
  for (const idref of spineRefs) {
    if (!idref || !manifest[idref]) continue;
    const entry = manifest[idref];
    if (!entry.mediaType.includes('html') && !entry.href.match(/\.(x?html?|htm)$/i)) continue;
    const cleanHref = entry.href.split('#')[0];
    const zipEntry = zip.file(decodeURIComponent(opfDir + cleanHref)) || zip.file(cleanHref);
    if (!zipEntry) continue;
    const htmlStr = await zipEntry.async('string');
    const htmlDoc = parser.parseFromString(htmlStr, 'text/html');

    // Remove script/style/nav junk
    htmlDoc.querySelectorAll('script, style, nav').forEach((n) => n.remove());

    const headingEl = htmlDoc.querySelector('h1, h2, h3, title');
    const rawHeading = headingEl?.textContent?.replace(/\s+/g, ' ').trim() || '';

    const blocks = Array.from(
      htmlDoc.querySelectorAll('p, h1, h2, h3, h4, blockquote, li')
    )
      .map((el) => el.textContent?.replace(/\s+/g, ' ').trim() || '')
      .filter((t) => t.length > 0);

    // Deduplicate heading if first block equals heading
    const paragraphs = blocks.filter((b, idx) => !(idx === 0 && rawHeading && b === rawHeading));
    if (paragraphs.length === 0) continue;

    // Skip tiny copyright/cover-only pages unless substantial
    const totalChars = paragraphs.reduce((acc, p) => acc + p.length, 0);
    if (totalChars < 45 && chapters.length > 0) continue;

    const chTitle =
      rawHeading && rawHeading.toLowerCase() !== title.toLowerCase()
        ? rawHeading
        : `Section ${chapters.length + 1}`;

    chapters.push({
      id: `ch-${chapters.length + 1}`,
      title: chTitle,
      displayHeading: chTitle,
      paragraphs,
    });
  }

  if (chapters.length === 0) {
    throw new Error('No readable chapters found inside EPUB.');
  }

  const chosen = pickCoverPalette(title);
  const now = Date.now();
  return {
    id: `epub-${now}-${Math.random().toString(36).slice(2, 7)}`,
    title,
    author,
    coverColor: chosen.color,
    coverAccent: chosen.accent,
    coverImage,
    totalWords: countWordsInChapters(chapters),
    chapters,
    addedAt: now,
    lastOpenedAt: now,
    currentChapterIndex: 0,
    currentParagraphIndex: 0,
    progress: 0,
    finished: false,
    collection: 'EPUBs',
  };
}

/**
 * Parses a .pdf file into clean reflowable chapters AND renders Page 1 as a crisp cover image.
 * Gracefully handles scanned/graphic PDFs by enabling Original PDF page view.
 */
export async function parsePdfFile(
  file: File,
  onProgress?: (info: { currentPage: number; totalPages: number; coverPreview?: string }) => void
): Promise<{ book: Book; pdfBlob: Blob }> {
  const pdfjsLib = await import('pdfjs-dist');
  pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
    'pdfjs-dist/build/pdf.worker.min.mjs',
    import.meta.url
  ).toString();
  const buffer = await file.arrayBuffer();
  const pdf = await pdfjsLib.getDocument({ data: buffer }).promise;
  const meta = await pdf.getMetadata().catch(() => null);
  const info = (meta?.info || {}) as Record<string, unknown>;
  const title =
    (typeof info.Title === 'string' && info.Title.trim()) ||
    file.name.replace(/\.pdf$/i, '').replace(/[_-]+/g, ' ');
  const author =
    (typeof info.Author === 'string' && info.Author.trim()) || 'PDF Document';

  // Render Page 1 to crisp thumbnail cover
  let pdfThumbnail: string | undefined;
  try {
    const firstPage = await pdf.getPage(1);
    const vp1 = firstPage.getViewport({ scale: 1 });
    const scale = Math.min(2, 460 / Math.max(1, vp1.width));
    const viewport = firstPage.getViewport({ scale });
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(viewport.width);
    canvas.height = Math.round(viewport.height);
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await firstPage.render({ canvasContext: ctx, viewport, canvas }).promise;
      pdfThumbnail = canvas.toDataURL('image/jpeg', 0.86);
    }
  } catch {
    // Fallback cleanly to cloth cover if canvas render fails
  }

  onProgress?.({ currentPage: 1, totalPages: pdf.numPages, coverPreview: pdfThumbnail });

  // Attempt to extract PDF Outline (Table of Contents) page numbers
  const outlineMap = new Map<number, string>();
  try {
    const outline = await pdf.getOutline();
    if (Array.isArray(outline)) {
      for (const entry of outline.slice(0, 80)) {
        if (!entry?.title) continue;
        let dest = entry.dest;
        if (typeof dest === 'string') {
          dest = await pdf.getDestination(dest).catch(() => null);
        }
        if (Array.isArray(dest) && dest[0]) {
          const pageIdx = await pdf.getPageIndex(dest[0]).catch(() => -1);
          if (pageIdx >= 0 && !outlineMap.has(pageIdx + 1)) {
            outlineMap.set(pageIdx + 1, entry.title.trim());
          }
        }
      }
    }
  } catch {
    // Optional outline
  }

  const pagesPerSection = 10;
  const chapters: Chapter[] = [];
  let currentParas: string[] = [];
  let sectionStart = 1;
  let sectionTitle = '';
  let extractedChars = 0;

  for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
    if (pageNum === 1 || pageNum % 4 === 0 || pageNum === pdf.numPages) {
      onProgress?.({ currentPage: pageNum, totalPages: pdf.numPages, coverPreview: pdfThumbnail });
    }

    const outlineTitle = outlineMap.get(pageNum);
    if (outlineTitle && currentParas.length > 0 && pageNum > sectionStart) {
      const label =
        sectionTitle ||
        (sectionStart === pageNum - 1
          ? `Page ${sectionStart}`
          : `Pages ${sectionStart}–${pageNum - 1}`);
      chapters.push({
        id: `pdf-${chapters.length + 1}`,
        title: label,
        displayHeading: label,
        paragraphs: currentParas,
        pdfPageStart: sectionStart,
      });
      currentParas = [];
      sectionStart = pageNum;
      sectionTitle = outlineTitle;
    } else if (outlineTitle && !sectionTitle) {
      sectionTitle = outlineTitle;
    }

    const page = await pdf.getPage(pageNum);
    const content = await page.getTextContent();
    let lastY: number | null = null;
    let lineBuf = '';
    const pageLines: string[] = [];

    for (const item of content.items) {
      if (!('str' in item)) continue;
      const y = Array.isArray(item.transform) ? item.transform[5] : 0;
      if (lastY !== null && Math.abs(y - lastY) > 6) {
        if (lineBuf.trim()) pageLines.push(lineBuf.trim());
        lineBuf = item.str;
      } else {
        lineBuf +=
          (lineBuf && !lineBuf.endsWith(' ') && !item.str.startsWith(' ') ? ' ' : '') +
          item.str;
      }
      lastY = y;
    }
    if (lineBuf.trim()) pageLines.push(lineBuf.trim());

    let para = '';
    for (const line of pageLines) {
      if (!para) {
        para = line;
      } else if (para.endsWith('-') && /^[a-z]/.test(line)) {
        para = para.slice(0, -1) + line;
      } else if (para.length > 160 && /[.!?]["”’']?$/.test(para)) {
        currentParas.push(para);
        extractedChars += para.length;
        para = line;
      } else {
        para += ' ' + line;
      }
    }
    if (para.trim()) {
      currentParas.push(para.trim());
      extractedChars += para.trim().length;
    }

    if (pageNum - sectionStart + 1 >= pagesPerSection || pageNum === pdf.numPages) {
      if (currentParas.length > 0) {
        const label =
          sectionTitle ||
          (sectionStart === pageNum
            ? `Page ${sectionStart}`
            : `Pages ${sectionStart}–${pageNum}`);
        chapters.push({
          id: `pdf-${chapters.length + 1}`,
          title: label,
          displayHeading: label,
          paragraphs: currentParas,
          pdfPageStart: sectionStart,
        });
      }
      currentParas = [];
      sectionStart = pageNum + 1;
      sectionTitle = '';
    }
  }

  const isScannedPdf = chapters.length === 0 || extractedChars < 80;
  if (isScannedPdf) {
    chapters.length = 0;
    chapters.push({
      id: 'pdf-original',
      title: 'Original PDF Pages',
      displayHeading: title,
      paragraphs: [
        `This ${pdf.numPages}-page PDF uses embedded scans or layout graphics. Switch between Original PDF view and Reflowable text anytime from the top bar.`,
      ],
      pdfPageStart: 1,
    });
  }

  const chosen = pickCoverPalette(title);
  const now = Date.now();
  const book: Book = {
    id: `pdf-${now}-${Math.random().toString(36).slice(2, 7)}`,
    title,
    author,
    coverColor: chosen.color,
    coverAccent: chosen.accent,
    coverImage: pdfThumbnail,
    pdfThumbnail,
    sourceType: 'pdf',
    pdfTotalPages: pdf.numPages,
    currentPdfPage: 1,
    preferOriginalPdf: isScannedPdf,
    totalWords: countWordsInChapters(chapters),
    chapters,
    addedAt: now,
    lastOpenedAt: now,
    currentChapterIndex: 0,
    currentParagraphIndex: 0,
    progress: 0,
    finished: false,
    collection: 'PDFs',
  };

  return { book, pdfBlob: file };
}

export async function importBookFile(
  file: File,
  onPdfProgress?: (info: { currentPage: number; totalPages: number; coverPreview?: string }) => void
): Promise<{ book: Book; pdfBlob?: Blob }> {
  const lower = file.name.toLowerCase();
  if (lower.endsWith('.epub')) {
    const book = await parseEpubFile(file);
    return { book: { ...book, sourceType: 'epub' } };
  }
  if (lower.endsWith('.pdf') || file.type === 'application/pdf') {
    return parsePdfFile(file, onPdfProgress);
  }
  const text = await file.text();
  const baseTitle = file.name.replace(/\.(txt|md|markdown)$/i, '').replace(/[_-]+/g, ' ');
  const book = parsePlainTextBook(text, baseTitle, 'Imported File');
  return { book: { ...book, sourceType: 'text' } };
}

const STOPWORDS = new Set([
  'the', 'and', 'that', 'have', 'for', 'not', 'with', 'you', 'this', 'but', 'his', 'from',
  'they', 'say', 'her', 'she', 'will', 'one', 'all', 'would', 'there', 'their', 'what',
  'out', 'about', 'who', 'get', 'which', 'when', 'make', 'can', 'like', 'time', 'just',
  'him', 'know', 'take', 'into', 'year', 'your', 'good', 'some', 'could', 'them', 'see',
  'other', 'than', 'then', 'now', 'look', 'only', 'come', 'its', 'over', 'think', 'also',
  'back', 'after', 'use', 'two', 'how', 'our', 'work', 'first', 'well', 'way', 'even',
  'new', 'want', 'because', 'any', 'these', 'give', 'day', 'most', 'very', 'was', 'were',
  'had', 'has', 'are', 'been', 'being', 'said', 'such', 'more', 'much', 'must', 'might',
  'should', 'shall', 'upon', 'never', 'little', 'great', 'every', 'where', 'made', 'before',
  'chapter', 'mrs', 'miss', 'did', 'does', 'doing', 'done', 'own', 'same', 'though',
  'without', 'nothing', 'again', 'while', 'long', 'away', 'came', 'went', 'still', 'those',
  'myself', 'himself', 'herself', 'however', 'though', 'having', 'could', 'cannot', 'here',
]);

/**
 * Performs 100% offline NLP analysis ("Book X-Ray") across the book up to the reader's current chapter.
 */
export function analyzeBookXRay(book: Book, currentChapterIndex: number, wpm = 235): XRayData {
  const charCounts = new Map<string, number>();
  const wordCounts = new Map<string, number>();
  let totalSentences = 0;
  let totalWords = 0;

  const limitChapters = Math.min(book.chapters.length, Math.max(3, currentChapterIndex + 2));
  for (let ci = 0; ci < limitChapters; ci++) {
    const ch = book.chapters[ci];
    for (const p of ch.paragraphs) {
      totalSentences += (p.match(/[.!?]+/g) || []).length || 1;
      const words = p.split(/\s+/);
      totalWords += words.length;

      // Capitalized mid-sentence names (simple NER heuristic)
      const capMatches = p.match(/(?<!^|[.!?]\s)\b[A-Z][a-z]{2,15}\b/g) || [];
      for (const name of capMatches) {
        const lower = name.toLowerCase();
        if (STOPWORDS.has(lower)) continue;
        charCounts.set(name, (charCounts.get(name) || 0) + 1);
      }

      for (const raw of words) {
        const clean = raw.toLowerCase().replace(/[^a-z]/g, '');
        if (clean.length < 5 || STOPWORDS.has(clean)) continue;
        wordCounts.set(clean, (wordCounts.get(clean) || 0) + 1);
      }
    }
  }

  const characters = [...charCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([name, count]) => ({ name, count }));

  const keywords = [...wordCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([word, count]) => ({ word, count }));

  const recapStart = Math.max(0, currentChapterIndex - 4);
  const recapItems = book.chapters
    .slice(recapStart, currentChapterIndex + 1)
    .map((ch) => ({
      chapterTitle: ch.title,
      opening: (ch.paragraphs[0] || '').slice(0, 165) + ((ch.paragraphs[0]?.length || 0) > 165 ? '…' : ''),
    }));

  return {
    characters,
    keywords,
    estimatedMinutes: Math.max(1, Math.round(book.totalWords / Math.max(120, wpm))),
    avgSentenceLength: Math.max(1, Math.round(totalWords / Math.max(1, totalSentences))),
    recapItems,
  };
}
