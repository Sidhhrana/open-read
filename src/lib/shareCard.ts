import type { Book, Highlight } from '../types';

export type ShareCardStyle = 'paper' | 'liquid' | 'midnight' | 'cover';

interface ShareCardOptions {
  book: Book;
  highlight?: Highlight;
  style: ShareCardStyle;
  mode: 'quote' | 'finished';
}

function wrapLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines = 12
): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let line = '';
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width > maxWidth && line) {
      lines.push(line);
      line = w;
      if (lines.length >= maxLines) break;
    } else {
      line = test;
    }
  }
  if (line && lines.length < maxLines) lines.push(line);
  if (lines.length === maxLines && words.join(' ').length > lines.join(' ').length) {
    lines[maxLines - 1] = lines[maxLines - 1].replace(/\s+\S*$/, '') + '…';
  }
  return lines;
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

export function renderShareCardToCanvas(
  canvas: HTMLCanvasElement,
  opts: ShareCardOptions
): void {
  const W = 1080;
  const H = 1350;
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const { book, highlight, style, mode } = opts;

  // Background palette
  const themes: Record<
    ShareCardStyle,
    { bg1: string; bg2: string; card: string; fg: string; muted: string; accent: string }
  > = {
    paper: {
      bg1: '#FBF7EA',
      bg2: '#EFE8D2',
      card: 'rgba(255,255,255,0.72)',
      fg: '#1C1914',
      muted: '#6E6659',
      accent: '#0D8B8E',
    },
    liquid: {
      bg1: '#E5F2F3',
      bg2: '#F2F2F7',
      card: 'rgba(255,255,255,0.78)',
      fg: '#0F0F12',
      muted: '#636369',
      accent: '#0D8B8E',
    },
    midnight: {
      bg1: '#0A0D12',
      bg2: '#151B26',
      card: 'rgba(255,255,255,0.08)',
      fg: '#F5F5F7',
      muted: '#9CA3AF',
      accent: '#2AC3C7',
    },
    cover: {
      bg1: book.coverColor,
      bg2: '#111318',
      card: 'rgba(255,255,255,0.12)',
      fg: '#FFFFFF',
      muted: 'rgba(255,255,255,0.74)',
      accent: book.coverAccent,
    },
  };

  const t = themes[style];
  const grad = ctx.createLinearGradient(0, 0, W, H);
  grad.addColorStop(0, t.bg1);
  grad.addColorStop(1, t.bg2);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);

  // Subtle ambient glow
  ctx.save();
  ctx.globalAlpha = 0.25;
  ctx.fillStyle = t.accent;
  ctx.beginPath();
  ctx.arc(W * 0.82, H * 0.18, 280, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Glass Card Frame
  roundRect(ctx, 76, 96, W - 152, H - 192, 52);
  ctx.fillStyle = t.card;
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = style === 'midnight' || style === 'cover' ? 'rgba(255,255,255,0.2)' : 'rgba(255,255,255,0.9)';
  ctx.stroke();

  // Brand top tag
  ctx.fillStyle = t.accent;
  ctx.font = '600 26px -apple-system, BlinkMacSystemFont, Inter, sans-serif';
  ctx.fillText('OPEN READ', 140, 185);

  if (mode === 'finished') {
    // Draw miniature classic cover centered
    const cw = 320;
    const ch = 460;
    const cx = (W - cw) / 2;
    const cy = 260;

    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.28)';
    ctx.shadowBlur = 45;
    ctx.shadowOffsetY = 22;
    roundRect(ctx, cx, cy, cw, ch, 18);
    ctx.fillStyle = book.coverColor;
    ctx.fill();
    ctx.restore();

    roundRect(ctx, cx + 16, cy + 16, cw - 32, ch - 32, 10);
    ctx.strokeStyle = book.coverAccent;
    ctx.globalAlpha = 0.45;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.globalAlpha = 1;

    ctx.fillStyle = book.coverAccent;
    ctx.textAlign = 'center';
    ctx.font = '600 32px Georgia, serif';
    const coverLines = wrapLines(ctx, book.title, cw - 72, 4);
    coverLines.forEach((l, i) => {
      ctx.fillText(l, W / 2, cy + 175 + i * 42);
    });
    ctx.font = '500 18px -apple-system, sans-serif';
    ctx.fillText(book.author.toUpperCase(), W / 2, cy + ch - 60);

    // Finished badge
    ctx.fillStyle = '#28CD41';
    ctx.font = '700 30px -apple-system, sans-serif';
    ctx.fillText('✓  FINISHED BOOK', W / 2, 820);

    ctx.fillStyle = t.fg;
    ctx.font = '700 50px -apple-system, sans-serif';
    const titleLines = wrapLines(ctx, book.title, W - 260, 2);
    titleLines.forEach((l, i) => ctx.fillText(l, W / 2, 900 + i * 62));

    ctx.fillStyle = t.muted;
    ctx.font = '500 34px -apple-system, sans-serif';
    ctx.fillText(`by ${book.author}`, W / 2, 900 + titleLines.length * 62 + 12);

    ctx.font = '500 26px -apple-system, sans-serif';
    ctx.fillText(
      `${book.chapters.length} Chapters · ${book.totalWords.toLocaleString()} Words`,
      W / 2,
      1155
    );
    ctx.textAlign = 'left';
  } else if (highlight) {
    // Quote mode
    ctx.fillStyle = t.accent;
    ctx.font = '700 96px Georgia, serif';
    ctx.fillText('“', 135, 310);

    ctx.fillStyle = t.fg;
    ctx.font = '400 44px Newsreader, Georgia, serif';
    const lines = wrapLines(ctx, highlight.text, W - 280, 11);
    lines.forEach((l, i) => {
      ctx.fillText(l, 140, 385 + i * 60);
    });

    const afterQuoteY = 385 + lines.length * 60 + 40;
    if (highlight.note) {
      ctx.fillStyle = t.muted;
      ctx.font = 'italic 30px -apple-system, sans-serif';
      const noteLines = wrapLines(ctx, `Note: ${highlight.note}`, W - 280, 3);
      noteLines.forEach((l, i) => {
        ctx.fillText(l, 140, Math.min(afterQuoteY + i * 42, 1020));
      });
    }

    // Book footer pill
    ctx.fillStyle = t.fg;
    ctx.font = '700 34px -apple-system, sans-serif';
    ctx.fillText(book.title, 140, 1125);
    ctx.fillStyle = t.muted;
    ctx.font = '500 26px -apple-system, sans-serif';
    ctx.fillText(`${book.author} · ${highlight.pageLabel}`, 140, 1170);
  }
}

export async function shareCanvasImage(canvas: HTMLCanvasElement, title: string): Promise<'shared' | 'downloaded'> {
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('Could not export image');
  const file = new File([blob], `${title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.png`, {
    type: 'image/png',
  });

  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    await navigator.share({
      title,
      files: [file],
    });
    return 'shared';
  }

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = file.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  return 'downloaded';
}
