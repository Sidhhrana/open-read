import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { renderPdfPage, type PdfPageLink } from '../lib/pdfRenderer';

interface PageSize {
  width: number;
  height: number;
}

interface PdfHighlightRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

function findSentenceRectsInTextLayer(
  surfaceEl: HTMLElement,
  textLayerEl: HTMLElement,
  sentenceText: string
): PdfHighlightRect[] {
  const normQuery = sentenceText.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (normQuery.length < 3) return [];

  const walker = document.createTreeWalker(textLayerEl, NodeFilter.SHOW_TEXT);
  const chars: { node: Text; offset: number }[] = [];
  let normStream = '';

  let tNode: Node | null;
  while ((tNode = walker.nextNode())) {
    const txt = tNode.textContent || '';
    for (let i = 0; i < txt.length; i++) {
      const ch = txt[i].toLowerCase();
      if ((ch >= 'a' && ch <= 'z') || (ch >= '0' && ch <= '9')) {
        normStream += ch;
        chars.push({ node: tNode as Text, offset: i });
      }
    }
  }

  if (normStream.length === 0) return [];
  let idx = normStream.indexOf(normQuery);
  let matchLen = normQuery.length;
  if (idx === -1 && normQuery.length > 24) {
    const prefix = normQuery.slice(0, 24);
    idx = normStream.indexOf(prefix);
    matchLen = Math.min(normQuery.length, normStream.length - idx);
  }
  if (idx === -1) return [];

  const startPos = chars[idx];
  const endPos = chars[Math.min(chars.length - 1, idx + matchLen - 1)];
  if (!startPos || !endPos) return [];

  const range = document.createRange();
  range.setStart(startPos.node, startPos.offset);
  range.setEnd(endPos.node, endPos.offset + 1);

  const surfaceRect = surfaceEl.getBoundingClientRect();
  const rawRects = Array.from(range.getClientRects())
    .map((r) => ({
      left: r.left - surfaceRect.left,
      top: r.top - surfaceRect.top,
      width: r.width,
      height: r.height,
    }))
    .filter((r) => r.width > 1 && r.height > 2);

  // Merge adjacent rects on the same visual line
  const merged: PdfHighlightRect[] = [];
  for (const r of rawRects) {
    const prev = merged[merged.length - 1];
    if (
      prev &&
      Math.abs(prev.top - r.top) < Math.max(4, prev.height * 0.45) &&
      r.left <= prev.left + prev.width + 12
    ) {
      const right = Math.max(prev.left + prev.width, r.left + r.width);
      const bottom = Math.max(prev.top + prev.height, r.top + r.height);
      prev.left = Math.min(prev.left, r.left);
      prev.top = Math.min(prev.top, r.top);
      prev.width = right - prev.left;
      prev.height = bottom - prev.top;
    } else {
      merged.push({ ...r });
    }
  }
  return merged;
}

interface PdfPageCanvasProps {
  pdfDoc: PDFDocumentProxy;
  pageNumber: number;
  cssWidth: number;
  cssHeight: number;
  cssScale: number;
  shouldRender: boolean;
  activeSentenceText?: string | null;
  onJumpToPage: (page: number) => void;
}

const PdfPageCanvas: React.FC<PdfPageCanvasProps> = ({
  pdfDoc,
  pageNumber,
  cssWidth,
  cssHeight,
  cssScale,
  shouldRender,
  activeSentenceText,
  onJumpToPage,
}) => {
  const surfaceRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const textLayerRef = useRef<HTMLDivElement | null>(null);
  const [links, setLinks] = useState<PdfPageLink[]>([]);
  const [renderedOnce, setRenderedOnce] = useState(false);
  const [ttsRects, setTtsRects] = useState<PdfHighlightRect[]>([]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const textLayerEl = textLayerRef.current;
    if (!shouldRender) {
      if (canvas) {
        canvas.width = 0;
        canvas.height = 0;
      }
      if (textLayerEl) {
        textLayerEl.innerHTML = '';
      }
      setLinks([]);
      setRenderedOnce(false);
      return;
    }
    if (!canvas) return;

    const controller = new AbortController();
    renderPdfPage({
      pdf: pdfDoc,
      pageNumber,
      canvas,
      textLayerEl,
      cssScale,
      signal: controller.signal,
    })
      .then((res) => {
        if (!controller.signal.aborted) {
          setLinks(res.links);
          setRenderedOnce(true);
        }
      })
      .catch(() => {});

    return () => {
      controller.abort();
    };
  }, [pdfDoc, pageNumber, cssScale, shouldRender]);

  useEffect(() => {
    if (!renderedOnce || !activeSentenceText || !surfaceRef.current || !textLayerRef.current) {
      setTtsRects([]);
      return;
    }
    const rects = findSentenceRectsInTextLayer(
      surfaceRef.current,
      textLayerRef.current,
      activeSentenceText
    );
    setTtsRects(rects);
  }, [renderedOnce, activeSentenceText, cssScale]);

  return (
    <div
      ref={surfaceRef}
      data-pdf-page={pageNumber}
      className="pdf-page-surface relative bg-white shadow-[0_6px_24px_rgba(0,0,0,0.14)] ring-1 ring-black/8 rounded-[3px] overflow-hidden shrink-0 select-text"
      style={{ width: `${cssWidth}px`, height: `${cssHeight}px` }}
    >
      <canvas ref={canvasRef} className="block w-full h-full bg-white" />

      {ttsRects.map((rect, idx) => (
        <div
          key={`tts-rect-${idx}`}
          data-pdf-tts-active={idx === 0 ? 'true' : undefined}
          className="pdf-tts-highlight"
          style={{
            left: `${rect.left - 2}px`,
            top: `${rect.top - 1}px`,
            width: `${rect.width + 4}px`,
            height: `${rect.height + 2}px`,
          }}
        />
      ))}

      <div ref={textLayerRef} className="textLayer" />

      {links.length > 0 && (
        <div className="absolute inset-0 pointer-events-none z-[3]">
          {links.map((link) =>
            link.url ? (
              <a
                key={link.id}
                href={link.url}
                target="_blank"
                rel="noopener noreferrer"
                onClick={(e) => e.stopPropagation()}
                aria-label={`Open link ${link.url}`}
                className="absolute pointer-events-auto hover:bg-[var(--accent-teal)]/12 rounded-[2px] transition-colors"
                style={{
                  left: `${link.left}px`,
                  top: `${link.top}px`,
                  width: `${link.width}px`,
                  height: `${link.height}px`,
                }}
              />
            ) : link.pageNumber ? (
              <button
                key={link.id}
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onJumpToPage(link.pageNumber!);
                }}
                aria-label={`Go to page ${link.pageNumber}`}
                className="absolute pointer-events-auto hover:bg-[var(--accent-teal)]/12 rounded-[2px] transition-colors cursor-pointer"
                style={{
                  left: `${link.left}px`,
                  top: `${link.top}px`,
                  width: `${link.width}px`,
                  height: `${link.height}px`,
                }}
              />
            ) : null
          )}
        </div>
      )}

      {shouldRender && !renderedOnce && (
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none bg-white/80">
          <span className="text-[11.5px] font-medium text-black/40 tabular-nums">
            Page {pageNumber}
          </span>
        </div>
      )}
    </div>
  );
};

interface PdfDocumentViewerProps {
  pdfDoc: PDFDocumentProxy;
  currentPage: number;
  layoutMode: 'scroll' | 'page';
  zoom: number;
  jumpRequest: { page: number; seq: number } | null;
  activeSentenceHighlight?: { pageNumber: number; text: string } | null;
  onPageChange: (page: number) => void;
  onToggleChrome: () => void;
}

export const PdfDocumentViewer: React.FC<PdfDocumentViewerProps> = ({
  pdfDoc,
  currentPage,
  layoutMode,
  zoom,
  jumpRequest,
  activeSentenceHighlight,
  onPageChange,
  onToggleChrome,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const pageSlotRefs = useRef<Map<number, HTMLDivElement>>(new Map());
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const scrollRafRef = useRef<number | null>(null);
  const lastSeqRef = useRef<number>(-1);
  const prevZoomRef = useRef<number>(zoom);
  const currentPageRef = useRef<number>(currentPage);
  currentPageRef.current = currentPage;

  const [containerSize, setContainerSize] = useState<{ width: number; height: number }>({
    width: 390,
    height: 640,
  });
  const [pageSizes, setPageSizes] = useState<Record<number, PageSize>>({});
  const [visiblePages, setVisiblePages] = useState<Set<number>>(() => new Set([1, 2, 3]));

  const numPages = pdfDoc.numPages;

  // Measure viewport container dynamically
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const measure = () => {
      if (el.clientWidth > 0 && el.clientHeight > 0) {
        setContainerSize({ width: el.clientWidth, height: el.clientHeight });
      }
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [layoutMode]);

  // Load actual unscaled dimensions of every PDF page in fast batches (starting with Page 1)
  useEffect(() => {
    let cancelled = false;
    setPageSizes({});

    const loadDimensions = async () => {
      try {
        const p1 = await pdfDoc.getPage(1);
        if (cancelled) return;
        const vp1 = p1.getViewport({ scale: 1 });
        setPageSizes({ 1: { width: vp1.width, height: vp1.height } });

        const batchSize = 16;
        for (let start = 2; start <= pdfDoc.numPages; start += batchSize) {
          if (cancelled) return;
          const end = Math.min(pdfDoc.numPages, start + batchSize - 1);
          const entries = await Promise.all(
            Array.from({ length: end - start + 1 }, async (_, idx) => {
              const pNum = start + idx;
              const page = await pdfDoc.getPage(pNum);
              const vp = page.getViewport({ scale: 1 });
              return [pNum, { width: vp.width, height: vp.height }] as const;
            })
          );
          if (cancelled) return;
          setPageSizes((prev) => {
            const next = { ...prev };
            for (const [pNum, size] of entries) next[pNum] = size;
            return next;
          });
        }
      } catch {
        // ignore if doc destroyed
      }
    };

    loadDimensions();
    return () => {
      cancelled = true;
    };
  }, [pdfDoc]);

  const fallbackSize = pageSizes[1] || { width: 612, height: 792 };

  const computedLayouts = useMemo(() => {
    const padX = containerSize.width >= 640 ? 32 : 16;
    const padY = 20;
    const maxScrollWidth = Math.max(240, Math.min(860, containerSize.width - padX));
    const maxPageWidth = Math.max(240, Math.min(900, containerSize.width - padX));
    const maxPageHeight = Math.max(260, containerSize.height - padY);

    return Array.from({ length: numPages }, (_, idx) => {
      const pageNumber = idx + 1;
      const base = pageSizes[pageNumber] || fallbackSize;
      const fitScale =
        layoutMode === 'scroll'
          ? maxScrollWidth / Math.max(1, base.width)
          : Math.min(
              maxPageWidth / Math.max(1, base.width),
              maxPageHeight / Math.max(1, base.height)
            );
      const cssScale = Math.max(0.2, fitScale * zoom);
      return {
        pageNumber,
        cssScale,
        cssWidth: Math.max(1, Math.round(base.width * cssScale)),
        cssHeight: Math.max(1, Math.round(base.height * cssScale)),
      };
    });
  }, [numPages, pageSizes, fallbackSize, containerSize, layoutMode, zoom]);

  const scrollToPageNumber = useCallback(
    (targetPage: number, behavior: ScrollBehavior = 'auto') => {
      const safe = Math.max(1, Math.min(numPages, targetPage));
      if (layoutMode === 'page') {
        onPageChange(safe);
        return;
      }
      const container = containerRef.current;
      const slot = pageSlotRefs.current.get(safe);
      if (container && slot) {
        container.scrollTo({
          top: Math.max(0, slot.offsetTop - 10),
          behavior,
        });
      }
    },
    [numPages, layoutMode, onPageChange]
  );

  // Execute explicit jump requests (initial open, scrubber, TOC, bookmark, search, internal link)
  useEffect(() => {
    if (!jumpRequest) return;
    if (lastSeqRef.current === jumpRequest.seq) return;
    lastSeqRef.current = jumpRequest.seq;

    if (layoutMode === 'scroll') {
      const raf = requestAnimationFrame(() => {
        scrollToPageNumber(jumpRequest.page, 'auto');
      });
      return () => cancelAnimationFrame(raf);
    }
  }, [jumpRequest, layoutMode, scrollToPageNumber]);

  // Keep the active page centered when zoom or layoutMode changes in continuous scroll mode
  const prevLayoutRef = useRef(layoutMode);
  useEffect(() => {
    const zoomChanged = prevZoomRef.current !== zoom;
    const layoutChanged = prevLayoutRef.current !== layoutMode;
    prevZoomRef.current = zoom;
    prevLayoutRef.current = layoutMode;
    if ((zoomChanged || layoutChanged) && layoutMode === 'scroll') {
      const raf = requestAnimationFrame(() => {
        scrollToPageNumber(currentPageRef.current, 'auto');
      });
      return () => cancelAnimationFrame(raf);
    }
  }, [zoom, layoutMode, scrollToPageNumber]);

  // Smoothly keep the live-highlighted TTS sentence centered while reading aloud
  useEffect(() => {
    if (layoutMode !== 'scroll' || !activeSentenceHighlight) return;
    const raf = requestAnimationFrame(() => {
      const container = containerRef.current;
      if (!container) return;
      const activeEl = container.querySelector('[data-pdf-tts-active="true"]') as HTMLElement | null;
      if (activeEl) {
        const cRect = container.getBoundingClientRect();
        const aRect = activeEl.getBoundingClientRect();
        if (aRect.top < cRect.top + 60 || aRect.bottom > cRect.bottom - 80) {
          activeEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      }
    });
    return () => cancelAnimationFrame(raf);
  }, [activeSentenceHighlight, layoutMode]);

  // Observe visible + near-viewport pages in continuous scroll mode for lazy canvas lifecycle
  useEffect(() => {
    if (layoutMode !== 'scroll') return;
    const root = containerRef.current;
    if (!root) return;

    const visibleSet = new Set<number>();
    const io = new IntersectionObserver(
      (entries) => {
        let changed = false;
        for (const entry of entries) {
          const pNum = Number((entry.target as HTMLElement).dataset.pageSlot);
          if (!pNum) continue;
          if (entry.isIntersecting) {
            if (!visibleSet.has(pNum)) {
              visibleSet.add(pNum);
              changed = true;
            }
          } else if (visibleSet.has(pNum)) {
            visibleSet.delete(pNum);
            changed = true;
          }
        }
        if (changed) {
          setVisiblePages(new Set(visibleSet));
        }
      },
      { root, rootMargin: '900px 0px', threshold: 0 }
    );

    pageSlotRefs.current.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, [layoutMode, numPages, computedLayouts.length]);

  // Track which page is currently reading in continuous scroll mode
  const handleScroll = useCallback(() => {
    if (layoutMode !== 'scroll') return;
    if (scrollRafRef.current !== null) return;
    scrollRafRef.current = requestAnimationFrame(() => {
      scrollRafRef.current = null;
      const container = containerRef.current;
      if (!container) return;

      if (container.scrollTop + container.clientHeight >= container.scrollHeight - 12) {
        if (currentPageRef.current !== numPages) onPageChange(numPages);
        return;
      }

      const probeY = container.scrollTop + container.clientHeight * 0.34;
      let bestPage = 1;
      for (let p = 1; p <= numPages; p++) {
        const el = pageSlotRefs.current.get(p);
        if (!el) continue;
        if (el.offsetTop <= probeY) {
          bestPage = p;
        } else {
          break;
        }
      }
      if (bestPage !== currentPageRef.current) {
        onPageChange(bestPage);
      }
    });
  }, [layoutMode, numPages, onPageChange]);

  useEffect(() => {
    return () => {
      if (scrollRafRef.current !== null) cancelAnimationFrame(scrollRafRef.current);
    };
  }, []);

  const handleViewportClick = (e: React.MouseEvent) => {
    const sel = window.getSelection();
    if (sel && !sel.isCollapsed && sel.toString().trim().length > 0) return;

    if (layoutMode === 'page' && zoom <= 1) {
      const rect = containerRef.current?.getBoundingClientRect();
      if (rect) {
        const relX = (e.clientX - rect.left) / rect.width;
        if (relX < 0.2) {
          onPageChange(Math.max(1, currentPage - 1));
          return;
        }
        if (relX > 0.8) {
          onPageChange(Math.min(numPages, currentPage + 1));
          return;
        }
      }
    }
    onToggleChrome();
  };

  const handleTouchStart = (e: React.TouchEvent) => {
    if (layoutMode !== 'page' || zoom > 1 || e.touches.length !== 1) return;
    touchStartRef.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (layoutMode !== 'page' || zoom > 1 || !touchStartRef.current) return;
    const sel = window.getSelection();
    if (sel && !sel.isCollapsed && sel.toString().trim().length > 0) {
      touchStartRef.current = null;
      return;
    }
    const touch = e.changedTouches[0];
    if (touch) {
      const dx = touch.clientX - touchStartRef.current.x;
      const dy = touch.clientY - touchStartRef.current.y;
      if (Math.abs(dx) > 55 && Math.abs(dx) > Math.abs(dy) * 1.25) {
        if (dx < 0) onPageChange(Math.min(numPages, currentPage + 1));
        else onPageChange(Math.max(1, currentPage - 1));
      }
    }
    touchStartRef.current = null;
  };

  if (layoutMode === 'page') {
    const safePage = Math.max(1, Math.min(numPages, currentPage));
    const layout = computedLayouts[safePage - 1];
    return (
      <div
        ref={containerRef}
        onClick={handleViewportClick}
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
        className="h-full w-full overflow-auto no-scrollbar flex p-2.5"
      >
        <div className="m-auto shrink-0">
          {layout && (
            <PdfPageCanvas
              pdfDoc={pdfDoc}
              pageNumber={safePage}
              cssWidth={layout.cssWidth}
              cssHeight={layout.cssHeight}
              cssScale={layout.cssScale}
              shouldRender
              activeSentenceText={
                activeSentenceHighlight?.pageNumber === safePage
                  ? activeSentenceHighlight.text
                  : null
              }
              onJumpToPage={(p) => onPageChange(Math.max(1, Math.min(numPages, p)))}
            />
          )}
        </div>
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      onScroll={handleScroll}
      onClick={handleViewportClick}
      className="h-full w-full overflow-auto no-scrollbar"
    >
      <div className="min-w-full w-max mx-auto flex flex-col items-center gap-3.5 py-3 px-2 sm:px-4">
        {computedLayouts.map((layout) => {
          const isNearCurrent = Math.abs(layout.pageNumber - currentPage) <= 1;
          const shouldRender = visiblePages.has(layout.pageNumber) || isNearCurrent;
          return (
            <div
              key={layout.pageNumber}
              data-page-slot={layout.pageNumber}
              ref={(el) => {
                if (el) pageSlotRefs.current.set(layout.pageNumber, el);
                else pageSlotRefs.current.delete(layout.pageNumber);
              }}
              style={{ width: `${layout.cssWidth}px`, height: `${layout.cssHeight}px` }}
              className="shrink-0"
            >
              <PdfPageCanvas
                pdfDoc={pdfDoc}
                pageNumber={layout.pageNumber}
                cssWidth={layout.cssWidth}
                cssHeight={layout.cssHeight}
                cssScale={layout.cssScale}
                shouldRender={shouldRender}
                activeSentenceText={
                  activeSentenceHighlight?.pageNumber === layout.pageNumber
                    ? activeSentenceHighlight.text
                    : null
                }
                onJumpToPage={(p) => {
                  const clamped = Math.max(1, Math.min(numPages, p));
                  onPageChange(clamped);
                  scrollToPageNumber(clamped, 'smooth');
                }}
              />
            </div>
          );
        })}
      </div>
    </div>
  );
};
