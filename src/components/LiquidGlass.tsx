import React, { useEffect } from 'react';
import {
  Books,
  House,
  MagnifyingGlass,
  Note,
  X,
} from '@phosphor-icons/react';
import type { TabId } from '../types';

interface GlassCircleButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  size?: 'sm' | 'md' | 'lg';
  readerMode?: boolean;
  readerDark?: boolean;
}

export const GlassCircleButton: React.FC<GlassCircleButtonProps> = ({
  children,
  size = 'md',
  className = '',
  readerMode = false,
  readerDark = false,
  ...rest
}) => {
  const dims =
    size === 'sm'
      ? 'w-10 h-10 min-w-[40px]'
      : size === 'lg'
        ? 'w-[54px] h-[54px] min-w-[54px]'
        : 'w-11 h-11 min-w-[44px]';

  const glassClass = readerMode
    ? readerDark
      ? 'liquid-glass-reader-dark text-[#F5F5F7]'
      : 'liquid-glass-reader text-[#1C1A16]'
    : 'liquid-glass text-[var(--text-primary)]';

  return (
    <button
      type="button"
      className={`${dims} rounded-full flex items-center justify-center glass-press cursor-pointer ${glassClass} ${className}`}
      {...rest}
    >
      {children}
    </button>
  );
};

interface GlassPillProps {
  children: React.ReactNode;
  className?: string;
  readerMode?: boolean;
  readerDark?: boolean;
}

export const GlassPill: React.FC<GlassPillProps> = ({
  children,
  className = '',
  readerMode = false,
  readerDark = false,
}) => {
  const glassClass = readerMode
    ? readerDark
      ? 'liquid-glass-reader-dark text-[#F5F5F7]'
      : 'liquid-glass-reader text-[#1C1A16]'
    : 'liquid-glass text-[var(--text-primary)]';

  return (
    <div className={`rounded-full flex items-center ${glassClass} ${className}`}>
      {children}
    </div>
  );
};

interface BottomGlassTabBarProps {
  activeTab: TabId;
  onSelectTab: (tab: TabId) => void;
  onOpenSearch: () => void;
}

export const BottomGlassTabBar: React.FC<BottomGlassTabBarProps> = ({
  activeTab,
  onSelectTab,
  onOpenSearch,
}) => {
  const tabs: { id: TabId; label: string; Icon: React.ElementType }[] = [
    { id: 'home', label: 'Home', Icon: House },
    { id: 'library', label: 'Library', Icon: Books },
    { id: 'notes', label: 'Notes', Icon: Note },
  ];

  return (
    <div className="fixed inset-x-0 bottom-0 z-30 pointer-events-none pb-safe px-4">
      <div className="max-w-[440px] mx-auto flex items-center justify-between gap-3">
        <nav
          aria-label="Primary navigation"
          className="pointer-events-auto flex-1 liquid-glass rounded-full p-1 flex items-center justify-between"
        >
          {tabs.map(({ id, label, Icon }) => {
            const isActive = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => onSelectTab(id)}
                className={`relative flex-1 h-[48px] rounded-full flex flex-col items-center justify-center gap-0.5 glass-press cursor-pointer transition-all duration-200 ${
                  isActive
                    ? 'bg-[var(--glass-pill-active)] text-[var(--accent-teal)] shadow-[inset_0_1px_0.5px_rgba(255,255,255,0.65)]'
                    : 'text-[var(--text-primary)] opacity-85 hover:opacity-100'
                }`}
              >
                <Icon size={21} weight={isActive ? 'fill' : 'regular'} />
                <span className="text-[10.5px] font-semibold tracking-[-0.01em] leading-none">
                  {label}
                </span>
              </button>
            );
          })}
        </nav>

        <GlassCircleButton
          size="lg"
          aria-label="Search library and notes"
          onClick={onOpenSearch}
          className="pointer-events-auto"
        >
          <MagnifyingGlass size={23} weight="regular" />
        </GlassCircleButton>
      </div>
    </div>
  );
};

interface GlassSheetProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  children: React.ReactNode;
  maxHeightClass?: string;
}

export const GlassSheet: React.FC<GlassSheetProps> = ({
  open,
  onClose,
  title,
  children,
  maxHeightClass = 'max-h-[86dvh]',
}) => {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 backdrop-blur-[3px] animate-[fadeIn_160ms_ease-out]"
      onClick={onClose}
    >
      <div
        className={`w-full max-w-[480px] ${maxHeightClass} rounded-t-[30px] bg-[var(--bg-card)] text-[var(--text-primary)] shadow-2xl border-t border-[var(--border-hairline)] flex flex-col overflow-hidden pb-safe`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex flex-col items-center pt-2.5 pb-2 px-5 border-b border-[var(--border-hairline)] shrink-0">
          <div className="w-10 h-1 rounded-full bg-[var(--text-tertiary)]/35 mb-2.5" />
          <div className="w-full flex items-center justify-between">
            <h2 className="text-[18px] font-bold tracking-tight">{title || ''}</h2>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close modal"
              className="w-8 h-8 rounded-full bg-[var(--bg-card-muted)] flex items-center justify-center text-[var(--text-secondary)] glass-press cursor-pointer"
            >
              <X size={16} weight="bold" />
            </button>
          </div>
        </div>
        <div className="overflow-y-auto px-5 py-4 no-scrollbar flex-1">{children}</div>
      </div>
    </div>
  );
};
