import React, { useEffect, useRef, useState } from 'react';
import { Export, Check } from '@phosphor-icons/react';
import type { Book, Highlight } from '../types';
import { GlassSheet } from './LiquidGlass';
import {
  renderShareCardToCanvas,
  shareCanvasImage,
  type ShareCardStyle,
} from '../lib/shareCard';

interface ShareCardModalProps {
  open: boolean;
  onClose: () => void;
  book: Book | null;
  highlight?: Highlight;
  mode: 'quote' | 'finished';
}

export const ShareCardModal: React.FC<ShareCardModalProps> = ({
  open,
  onClose,
  book,
  highlight,
  mode,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [style, setStyle] = useState<ShareCardStyle>('paper');
  const [status, setStatus] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !book || !canvasRef.current) return;
    renderShareCardToCanvas(canvasRef.current, { book, highlight, style, mode });
    setStatus(null);
  }, [open, book, highlight, style, mode]);

  if (!book) return null;

  const styles: { id: ShareCardStyle; label: string; dot: string }[] = [
    { id: 'paper', label: 'Paper', dot: '#FBF7EA' },
    { id: 'liquid', label: 'Liquid', dot: '#E2F1F2' },
    { id: 'midnight', label: 'Midnight', dot: '#141923' },
    { id: 'cover', label: 'Cover', dot: book.coverColor },
  ];

  const handleShare = async () => {
    if (!canvasRef.current) return;
    try {
      const res = await shareCanvasImage(canvasRef.current, book.title);
      setStatus(res === 'shared' ? 'Shared!' : 'Saved PNG!');
    } catch {
      setStatus('Export canceled');
    }
  };

  return (
    <GlassSheet
      open={open}
      onClose={onClose}
      title={mode === 'finished' ? 'Share Milestone' : 'Share Quote Card'}
    >
      <div className="flex flex-col items-center gap-4">
        <div className="w-full max-w-[300px] rounded-2xl overflow-hidden shadow-xl border border-[var(--border-hairline)]">
          <canvas ref={canvasRef} className="w-full h-auto block" />
        </div>

        <div className="flex items-center justify-center gap-2.5">
          {styles.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => setStyle(s.id)}
              className={`px-3 py-1.5 rounded-full text-[13px] font-medium flex items-center gap-1.5 glass-press cursor-pointer border ${
                style === s.id
                  ? 'border-[var(--accent-teal)] bg-[var(--accent-teal-soft)] text-[var(--accent-teal)]'
                  : 'border-[var(--border-hairline)] bg-[var(--bg-card-muted)] text-[var(--text-secondary)]'
              }`}
            >
              <span
                className="w-3.5 h-3.5 rounded-full border border-black/15"
                style={{ backgroundColor: s.dot }}
              />
              {s.label}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={handleShare}
          className="w-full py-3.5 rounded-2xl bg-[var(--accent-teal)] text-white font-semibold text-[15px] flex items-center justify-center gap-2 glass-press cursor-pointer shadow-md"
        >
          {status ? <Check size={18} weight="bold" /> : <Export size={18} weight="bold" />}
          {status || 'Share or Save Image'}
        </button>
      </div>
    </GlassSheet>
  );
};
