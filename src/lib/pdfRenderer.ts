import type { PDFDocumentProxy } from 'pdfjs-dist';

/**
 * Loads a stored PDF Blob using pdfjs-dist with local module worker.
 */
export async function loadPdfFromBlob(blob: Blob): Promise<PDFDocumentProxy> {
  const pdfjsLib = await import('pdfjs-dist');
  pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
    'pdfjs-dist/build/pdf.worker.min.mjs',
    import.meta.url
  ).toString();
  const buffer = await blob.arrayBuffer();
  return pdfjsLib.getDocument({ data: buffer }).promise;
}

/**
 * Renders a PDF page cleanly into a Canvas scaled for sharp Retina display on iPhone.
 */
export async function renderPdfPage(
  pdf: PDFDocumentProxy,
  pageNumber: number,
  canvas: HTMLCanvasElement,
  targetCssWidth: number
): Promise<void> {
  const safePage = Math.max(1, Math.min(pdf.numPages, pageNumber));
  const page = await pdf.getPage(safePage);
  const baseVp = page.getViewport({ scale: 1 });
  const dpr = Math.min(2.5, window.devicePixelRatio || 2);
  const cssScale = Math.max(0.5, targetCssWidth / Math.max(1, baseVp.width));
  const viewport = page.getViewport({ scale: cssScale * dpr });

  canvas.width = Math.round(viewport.width);
  canvas.height = Math.round(viewport.height);
  canvas.style.width = `${Math.round(baseVp.width * cssScale)}px`;
  canvas.style.height = `${Math.round(baseVp.height * cssScale)}px`;

  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  await page.render({ canvasContext: ctx, viewport, canvas }).promise;
}
