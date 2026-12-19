import type { PDFDocumentProxy, PDFPageProxy, PageViewport } from 'pdfjs-dist';

export interface PdfPageLink {
  id: string;
  left: number;
  top: number;
  width: number;
  height: number;
  url?: string;
  pageNumber?: number;
}

export interface RenderPdfPageOptions {
  pdf: PDFDocumentProxy;
  pageNumber: number;
  canvas: HTMLCanvasElement;
  textLayerEl?: HTMLDivElement | null;
  cssScale: number;
  signal?: AbortSignal;
}

let pdfjsPromise: Promise<typeof import('pdfjs-dist')> | null = null;

export async function getPdfJs() {
  if (!pdfjsPromise) {
    pdfjsPromise = import('pdfjs-dist').then((lib) => {
      lib.GlobalWorkerOptions.workerSrc = new URL(
        'pdfjs-dist/build/pdf.worker.min.mjs',
        import.meta.url
      ).toString();
      return lib;
    });
  }
  return pdfjsPromise;
}

/**
 * Loads a stored PDF Blob using pdfjs-dist with local module worker.
 */
export async function loadPdfFromBlob(blob: Blob): Promise<PDFDocumentProxy> {
  const pdfjsLib = await getPdfJs();
  const buffer = await blob.arrayBuffer();
  return pdfjsLib.getDocument({ data: buffer }).promise;
}

/**
 * Extracts clickable link annotations for a page in CSS pixel coordinates.
 */
export async function getPdfPageLinks(
  pdf: PDFDocumentProxy,
  page: PDFPageProxy,
  cssViewport: PageViewport
): Promise<PdfPageLink[]> {
  try {
    const annotations = await page.getAnnotations({ intent: 'display' });
    const links: PdfPageLink[] = [];
    for (let i = 0; i < annotations.length; i++) {
      const annot = annotations[i];
      if (annot?.subtype !== 'Link' || !Array.isArray(annot.rect)) continue;
      const rect = cssViewport.convertToViewportRectangle(annot.rect);
      const x1 = Math.min(rect[0], rect[2]);
      const y1 = Math.min(rect[1], rect[3]);
      const x2 = Math.max(rect[0], rect[2]);
      const y2 = Math.max(rect[1], rect[3]);
      const width = x2 - x1;
      const height = y2 - y1;
      if (width < 2 || height < 2) continue;

      if (typeof annot.url === 'string' && /^https?:\/\//i.test(annot.url)) {
        links.push({
          id: `link-${i}`,
          left: x1,
          top: y1,
          width,
          height,
          url: annot.url,
        });
        continue;
      }

      if (annot.dest) {
        let dest = annot.dest;
        if (typeof dest === 'string') {
          dest = await pdf.getDestination(dest).catch(() => null);
        }
        if (Array.isArray(dest) && dest[0]) {
          const pageIdx = await pdf.getPageIndex(dest[0]).catch(() => -1);
          if (pageIdx >= 0) {
            links.push({
              id: `link-${i}`,
              left: x1,
              top: y1,
              width,
              height,
              pageNumber: pageIdx + 1,
            });
          }
        }
      }
    }
    return links;
  } catch {
    return [];
  }
}

/**
 * Extracts clean text from a single PDF page without breaking words on kerning runs.
 * Used only for search and Read Aloud TTS — never alters visual PDF rendering.
 */
export async function extractCleanPdfPageText(page: PDFPageProxy): Promise<string> {
  const content = await page.getTextContent();
  const parts: string[] = [];
  let prevXEnd: number | null = null;
  let prevY: number | null = null;
  let prevHasSpace = false;

  for (const item of content.items) {
    if (!('str' in item)) continue;
    const str = item.str;
    const tx = Array.isArray(item.transform) ? item.transform : [1, 0, 0, 1, 0, 0];
    const x = Number(tx[4]) || 0;
    const y = Number(tx[5]) || 0;
    const fontSize = Math.max(6, Math.hypot(Number(tx[0]) || 0, Number(tx[1]) || 0) || item.height || 10);

    if (str.length > 0) {
      if (prevY !== null && Math.abs(y - prevY) > fontSize * 0.55) {
        if (parts.length > 0 && !parts[parts.length - 1].endsWith('\n')) {
          parts.push('\n');
        }
      } else if (
        prevXEnd !== null &&
        !prevHasSpace &&
        !/^\s/.test(str) &&
        x - prevXEnd > fontSize * 0.18
      ) {
        parts.push(' ');
      }
      parts.push(str);
      prevHasSpace = /\s$/.test(str);
      prevXEnd = x + (Number(item.width) || 0);
      prevY = y;
    }

    if (item.hasEOL) {
      if (parts.length > 0 && !parts[parts.length - 1].endsWith('\n')) {
        parts.push('\n');
      }
      prevHasSpace = true;
      prevXEnd = null;
    }
  }

  return parts.join('').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

/**
 * Renders a PDF page into a crisp Retina canvas plus an aligned transparent TextLayer
 * so spacing, layout, fonts, and graphics remain 100% faithful to the original PDF.
 */
export async function renderPdfPage({
  pdf,
  pageNumber,
  canvas,
  textLayerEl,
  cssScale,
  signal,
}: RenderPdfPageOptions): Promise<{ links: PdfPageLink[] }> {
  const pdfjsLib = await getPdfJs();
  const safePage = Math.max(1, Math.min(pdf.numPages, pageNumber));
  const page = await pdf.getPage(safePage);
  if (signal?.aborted) return { links: [] };

  const cssViewport = page.getViewport({ scale: cssScale });
  const targetCssW = Math.max(1, Math.round(cssViewport.width));
  const targetCssH = Math.max(1, Math.round(cssViewport.height));

  // Clamp backing store pixels to stay well under iOS Safari's ~16.7M canvas pixel limit
  const dpr = Math.min(2.5, window.devicePixelRatio || 2);
  const maxPixels = 12_000_000;
  const effectiveDpr = Math.max(1, Math.min(dpr, Math.sqrt(maxPixels / Math.max(1, targetCssW * targetCssH))));
  const renderViewport = page.getViewport({ scale: cssScale * effectiveDpr });

  canvas.width = Math.max(1, Math.round(renderViewport.width));
  canvas.height = Math.max(1, Math.round(renderViewport.height));
  canvas.style.width = `${targetCssW}px`;
  canvas.style.height = `${targetCssH}px`;

  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) return { links: [] };
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  const renderTask = page.render({ canvasContext: ctx, viewport: renderViewport, canvas });

  let textLayer: InstanceType<typeof pdfjsLib.TextLayer> | null = null;
  if (textLayerEl) {
    textLayerEl.innerHTML = '';
    textLayerEl.style.setProperty('--total-scale-factor', String(cssScale));
    textLayerEl.style.setProperty('--scale-round-x', '1px');
    textLayerEl.style.setProperty('--scale-round-y', '1px');
    textLayer = new pdfjsLib.TextLayer({
      textContentSource: page.streamTextContent(),
      container: textLayerEl,
      viewport: cssViewport,
    });
  }

  const onAbort = () => {
    try {
      renderTask.cancel();
    } catch {
      // ignore
    }
    try {
      textLayer?.cancel();
    } catch {
      // ignore
    }
  };

  if (signal) {
    if (signal.aborted) {
      onAbort();
      return { links: [] };
    }
    signal.addEventListener('abort', onAbort, { once: true });
  }

  try {
    await Promise.all([
      renderTask.promise,
      textLayer ? textLayer.render() : Promise.resolve(),
    ]);
  } catch (err) {
    const isCancel =
      signal?.aborted ||
      (err instanceof Error &&
        (err.name === 'RenderingCancelledException' || err.name === 'AbortException'));
    if (!isCancel) throw err;
    return { links: [] };
  } finally {
    signal?.removeEventListener('abort', onAbort);
  }

  if (signal?.aborted) return { links: [] };
  const links = await getPdfPageLinks(pdf, page, cssViewport);
  return { links };
}
