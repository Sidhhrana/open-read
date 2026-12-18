import React from 'react';
import { Check } from '@phosphor-icons/react';
import type { Book } from '../types';

interface BookCoverProps {
  book: Book;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  showFinishedBadge?: boolean;
  className?: string;
}

export const BookCover: React.FC<BookCoverProps> = ({
  book,
  size = 'lg',
  showFinishedBadge = false,
  className = '',
}) => {
  const isMini = size === 'xs' || size === 'sm';
  const radius = size === 'xs' ? 'rounded-[4px]' : size === 'sm' ? 'rounded-[6px]' : 'rounded-[8px]';
  const titleSize =
    size === 'xs'
      ? 'text-[5px] leading-[1.15]'
      : size === 'sm'
        ? 'text-[9px] leading-[1.18]'
        : size === 'md'
          ? 'text-[13px] leading-[1.2]'
          : 'text-[16px] leading-[1.22]';
  const authorSize =
    size === 'xs'
      ? 'text-[3.5px]'
      : size === 'sm'
        ? 'text-[6px]'
        : size === 'md'
          ? 'text-[8.5px]'
          : 'text-[9.5px]';

  return (
    <div
      className={`relative aspect-[2/3] overflow-hidden select-none ${radius} shadow-[0_6px_18px_rgba(0,0,0,0.16),0_1px_3px_rgba(0,0,0,0.1)] ${className}`}
      style={{
        backgroundColor: book.coverColor,
        color: book.coverAccent,
      }}
    >
      {book.coverImage ? (
        <>
          <img
            src={book.coverImage}
            alt={book.title}
            className="w-full h-full object-cover object-top"
            loading="lazy"
          />
          {/* Subtle Apple Books-style spine crease & edge sheen over PDF/EPUB covers */}
          <div
            className="absolute inset-0 pointer-events-none"
            style={{
              background:
                'linear-gradient(90deg, rgba(0,0,0,0.18) 0%, rgba(255,255,255,0.16) 3.5%, rgba(0,0,0,0.06) 6.5%, transparent 11%, transparent 96%, rgba(0,0,0,0.09) 100%)',
              boxShadow: 'inset 0 0 0 0.5px rgba(0,0,0,0.14)',
            }}
          />
        </>
      ) : (
        <div className="w-full h-full book-cloth relative flex flex-col items-center justify-between p-[10%]">
          <div
            className="absolute inset-[5.5%] rounded-[4px] pointer-events-none"
            style={{
              border: `1px solid ${book.coverAccent}`,
              opacity: isMini ? 0.3 : 0.32,
            }}
          />

          <div
            className="w-[34%] h-[1px] mt-[14%]"
            style={{ backgroundColor: book.coverAccent, opacity: 0.55 }}
          />

          <div
            className={`px-[6%] text-center font-serif font-medium tracking-[-0.01em] line-clamp-4 ${titleSize}`}
            style={{
              fontFamily: 'var(--font-book-serif)',
              color: book.coverAccent,
            }}
          >
            {book.title}
          </div>

          <div className="w-full flex flex-col items-center gap-[5px] mb-[6%]">
            <div
              className="w-[26%] h-[1px]"
              style={{ backgroundColor: book.coverAccent, opacity: 0.5 }}
            />
            <div
              className={`uppercase tracking-[0.14em] text-center font-medium line-clamp-1 opacity-90 ${authorSize}`}
            >
              {book.author}
            </div>
          </div>
        </div>
      )}

      {!isMini && book.sourceType === 'pdf' && (
        <div className="absolute top-2 left-2 px-1.5 py-0.5 rounded-md bg-black/55 backdrop-blur-md text-white text-[9px] font-bold tracking-wider uppercase border border-white/20">
          PDF
        </div>
      )}

      {showFinishedBadge && book.finished && (
        <div
          className="absolute bottom-2 right-2 w-6 h-6 rounded-full bg-[#28CD41] text-white flex items-center justify-center shadow-[0_2px_8px_rgba(0,0,0,0.28)] ring-2 ring-white/80"
          aria-label="Finished"
        >
          <Check size={13} weight="bold" />
        </div>
      )}
    </div>
  );
};
