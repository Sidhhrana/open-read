import React, { useMemo, useRef, useState } from 'react';
import {
  Check,
  DeviceMobile,
  DownloadSimple,
  Moon,
  Sun,
  UploadSimple,
} from '@phosphor-icons/react';
import type { AppSettings, AppStats } from '../types';
import { GlassSheet } from './LiquidGlass';
import { exportFullBackup, importFullBackup, shiftDateKey } from '../lib/db';
import { isWakeLockSupported } from '../lib/wakeLock';

interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
  settings: AppSettings;
  stats: AppStats;
  onUpdateSettings: (next: AppSettings) => Promise<void>;
  onUpdateStats: (next: AppStats) => Promise<void>;
  onReloadData: () => Promise<void>;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  open,
  onClose,
  settings,
  stats,
  onUpdateSettings,
  onUpdateStats,
  onReloadData,
}) => {
  const [backupStatus, setBackupStatus] = useState<string | null>(null);
  const restoreRef = useRef<HTMLInputElement | null>(null);

  const isStandalone =
    typeof window !== 'undefined' &&
    (window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true);

  // Build 14-week (98-day) heatmap grid
  const heatmapCells = useMemo(() => {
    const cells: { key: string; mins: number; level: number }[] = [];
    for (let ago = 97; ago >= 0; ago--) {
      const key = shiftDateKey(ago);
      const mins = Math.round((stats.dailyLogs[key] || 0) / 60);
      const level =
        mins === 0 ? 0 : mins < 15 ? 1 : mins < 35 ? 2 : mins < 65 ? 3 : 4;
      cells.push({ key, mins, level });
    }
    return cells;
  }, [stats.dailyLogs]);

  const handleExportBackup = async () => {
    const json = await exportFullBackup();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `open-read-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    setBackupStatus('Backup exported!');
    setTimeout(() => setBackupStatus(null), 2500);
  };

  const handleRestore = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    try {
      const str = await f.text();
      await importFullBackup(str);
      await onReloadData();
      setBackupStatus('Restored library & notes!');
    } catch {
      setBackupStatus('Invalid backup file.');
    }
    e.target.value = '';
    setTimeout(() => setBackupStatus(null), 3000);
  };

  return (
    <GlassSheet open={open} onClose={onClose} title="Open Read Studio">
      <div className="space-y-5">
        {/* iPhone PWA Install Guide */}
        <div className="p-4 rounded-2xl bg-[var(--accent-teal-soft)] border border-[var(--accent-teal)]/25">
          <div className="flex items-center gap-2 text-[14.5px] font-bold text-[var(--accent-teal)]">
            <DeviceMobile size={19} weight="fill" />
            <span>{isStandalone ? 'Installed on iPhone Home Screen' : 'Install on iPhone (PWA)'}</span>
          </div>
          <p className="text-[12.5px] text-[var(--text-secondary)] mt-1 leading-relaxed">
            {isStandalone
              ? 'Running in full-screen standalone mode with 100% offline service worker caching.'
              : 'In Safari on iPhone, tap the Share button (box with upward arrow) and choose “Add to Home Screen” for full-screen standalone mode & offline books.'}
          </p>
        </div>

        {/* App Theme */}
        <div>
          <div className="text-[12.5px] font-semibold uppercase tracking-wider text-[var(--text-tertiary)] mb-2">
            App Appearance
          </div>
          <div className="grid grid-cols-3 gap-2">
            {(
              [
                { id: 'light', label: 'Light', Icon: Sun },
                { id: 'dark', label: 'Dark', Icon: Moon },
                { id: 'system', label: 'Auto', Icon: DeviceMobile },
              ] as const
            ).map(({ id, label, Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => onUpdateSettings({ ...settings, appearance: id })}
                className={`py-2.5 rounded-2xl flex items-center justify-center gap-1.5 text-[13.5px] font-semibold cursor-pointer ${
                  settings.appearance === id
                    ? 'bg-[var(--accent-teal)] text-white shadow-sm'
                    : 'bg-[var(--bg-card-muted)] text-[var(--text-secondary)]'
                }`}
              >
                <Icon size={16} weight="bold" />
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* Keep Screen Awake (Screen Wake Lock) */}
        <div className="flex items-center justify-between p-3.5 rounded-2xl bg-[var(--bg-card-muted)] border border-[var(--border-hairline)]">
          <div className="pr-3">
            <div className="text-[14.5px] font-bold">Screen Wake Lock</div>
            <div className="text-[12px] text-[var(--text-secondary)]">
              {isWakeLockSupported()
                ? 'Prevent screen auto-sleep while reading or listening'
                : 'Not supported in this browser'}
            </div>
          </div>
          <button
            type="button"
            disabled={!isWakeLockSupported()}
            onClick={() =>
              onUpdateSettings({
                ...settings,
                reader: {
                  ...settings.reader,
                  keepScreenAwake: !settings.reader.keepScreenAwake,
                },
              })
            }
            className={`w-12 h-7 rounded-full p-0.5 transition-colors cursor-pointer shrink-0 disabled:opacity-40 ${
              settings.reader.keepScreenAwake
                ? 'bg-[var(--accent-teal)]'
                : 'bg-black/20 dark:bg-white/20'
            }`}
            aria-label="Toggle Screen Wake Lock"
          >
            <div
              className={`w-6 h-6 rounded-full bg-white shadow transition-transform ${
                settings.reader.keepScreenAwake ? 'translate-x-5' : 'translate-x-0'
              }`}
            />
          </button>
        </div>

        {/* Daily Goal */}
        <div>
          <div className="flex items-center justify-between mb-2">
            <span className="text-[12.5px] font-semibold uppercase tracking-wider text-[var(--text-tertiary)]">
              Daily Reading Goal
            </span>
            <span className="text-[13px] font-bold text-[var(--accent-teal)]">
              {stats.dailyGoalMinutes} min / day
            </span>
          </div>
          <div className="grid grid-cols-4 gap-2">
            {[15, 30, 60, 90].map((mins) => (
              <button
                key={mins}
                type="button"
                onClick={() => onUpdateStats({ ...stats, dailyGoalMinutes: mins })}
                className={`py-2 rounded-xl text-[13px] font-semibold cursor-pointer ${
                  stats.dailyGoalMinutes === mins
                    ? 'bg-[var(--accent-teal)] text-white'
                    : 'bg-[var(--bg-card-muted)]'
                }`}
              >
                {mins}m
              </button>
            ))}
          </div>
        </div>

        {/* Reading Consistency Heatmap */}
        <div>
          <div className="flex items-center justify-between mb-2">
            <span className="text-[12.5px] font-semibold uppercase tracking-wider text-[var(--text-tertiary)]">
              98-Day Consistency Heatmap
            </span>
            <span className="text-[11.5px] text-[var(--text-secondary)]">
              {stats.wordsPerMinute} WPM pace
            </span>
          </div>
          <div className="p-3 rounded-2xl bg-[var(--bg-card-muted)] border border-[var(--border-hairline)]">
            <div className="grid grid-cols-14 gap-1">
              {heatmapCells.map((cell) => {
                const bg =
                  cell.level === 0
                    ? 'bg-black/8 dark:bg-white/10'
                    : cell.level === 1
                      ? 'bg-[#A6DFE2] dark:bg-[#19484B]'
                      : cell.level === 2
                        ? 'bg-[#5DC2C5] dark:bg-[#1A6F73]'
                        : cell.level === 3
                          ? 'bg-[#199EA2]'
                          : 'bg-[#0D7D80]';
                return (
                  <div
                    key={cell.key}
                    title={`${cell.key}: ${cell.mins} min`}
                    className={`aspect-square rounded-[3px] ${bg}`}
                  />
                );
              })}
            </div>
          </div>
        </div>

        {/* Backup & Restore */}
        <div>
          <div className="text-[12.5px] font-semibold uppercase tracking-wider text-[var(--text-tertiary)] mb-2">
            Offline Vault Backup
          </div>
          <input
            ref={restoreRef}
            type="file"
            accept=".json"
            onChange={handleRestore}
            className="hidden"
          />
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={handleExportBackup}
              className="py-3 rounded-2xl bg-[var(--bg-card-muted)] font-semibold text-[13.5px] flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <DownloadSimple size={17} weight="bold" />
              Export Vault
            </button>
            <button
              type="button"
              onClick={() => restoreRef.current?.click()}
              className="py-3 rounded-2xl bg-[var(--bg-card-muted)] font-semibold text-[13.5px] flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <UploadSimple size={17} weight="bold" />
              Restore Vault
            </button>
          </div>
          {backupStatus && (
            <div className="mt-2 text-[12.5px] font-semibold text-[var(--accent-teal)] flex items-center gap-1">
              <Check size={14} weight="bold" />
              {backupStatus}
            </div>
          )}
        </div>

        <div className="text-center text-[11.5px] text-[var(--text-tertiary)] pt-1">
          Open Read PWA · 100% Local-First IndexedDB Storage
        </div>
      </div>
    </GlassSheet>
  );
};
