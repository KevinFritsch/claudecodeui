import { useState } from 'react';
import { AlertTriangle, ArrowUpCircle, Settings } from 'lucide-react';
import type { TFunction } from 'i18next';

import { UsageModal, useClaudeSessionUsage } from '@/modules/usage';
import type { ReleaseInfo } from '@/shared/types';
import { cn } from '@/shared/utils';

type KvnSidebarFooterProps = {
  updateAvailable: boolean;
  restartRequired: boolean;
  releaseInfo: ReleaseInfo | null;
  latestVersion: string | null;
  currentVersion: string;
  onShowVersionModal: () => void;
  onShowSettings: () => void;
  t: TFunction;
};

const ROW = 'flex w-full items-center gap-2.5 rounded-[10px] px-2.5 text-left text-[13.5px] text-muted-foreground transition-colors hover:bg-accent/60 hover:text-foreground';

const clockTime = (iso: string | null): string | null => {
  const time = iso ? new Date(iso) : null;
  return time && !Number.isNaN(time.getTime())
    ? time.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false })
    : null;
};

/**
 * Rendered by SidebarContent at the bottom of the panel: how much of Claude's
 * session limit is used, Settings, and the update and restart notices. Kvn's
 * replacement for upstream's SidebarFooter.
 */
export default function KvnSidebarFooter({
  updateAvailable,
  restartRequired,
  releaseInfo,
  latestVersion,
  currentVersion,
  onShowVersionModal,
  onShowSettings,
  t,
}: KvnSidebarFooterProps) {
  // Whether the Claude plan usage dialog is open.
  const [isUsageOpen, setIsUsageOpen] = useState(false);
  const usage = useClaudeSessionUsage();
  const percent = usage ? Math.min(100, Math.max(0, Math.round(usage.percent))) : null;
  const resetTime = clockTime(usage?.resetsAt ?? null);

  return (
    <div className="flex-shrink-0 space-y-0.5 px-3 pb-3 pt-2" style={{ paddingBottom: 'max(12px, env(safe-area-inset-bottom, 0px))' }}>
      {restartRequired && (
        <div className="flex items-center gap-2.5 rounded-[10px] border border-amber-500/30 px-2.5 py-2 text-xs text-foreground">
          <AlertTriangle className="h-4 w-4 flex-shrink-0 text-amber-500" />
          {t('version.restartRequired')}
        </div>
      )}
      {updateAvailable && (
        <button type="button" onClick={onShowVersionModal} className={cn(ROW, 'py-2')}>
          <ArrowUpCircle className="h-4 w-4 flex-shrink-0 text-signal" />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-foreground">{t('version.updateAvailable')}</span>
            <span className="block truncate text-xs">{releaseInfo?.title || `v${latestVersion}`}</span>
          </span>
        </button>
      )}

      <button type="button" onClick={() => setIsUsageOpen(true)} className={cn(ROW, 'block py-2')} title={t('actions.viewUsage', { defaultValue: 'View Usage' })}>
        <span className="flex items-center justify-between gap-2 text-[12.5px]">
          <span>Session usage</span>
          {percent !== null && (
            <span className={cn('tabular-nums', percent >= 90 && 'text-destructive')}>
              {percent}%{resetTime && `, resets ${resetTime}`}
            </span>
          )}
        </span>
        <span className="mt-1.5 block h-1 overflow-hidden rounded-full bg-accent">
          <span
            className={cn('block h-full rounded-full', percent !== null && percent >= 90 ? 'bg-destructive' : 'bg-muted-foreground')}
            style={{ width: `${percent ?? 0}%` }}
          />
        </span>
      </button>

      <button type="button" onClick={onShowSettings} className={cn(ROW, 'h-9')} title={`Kvn AI · CloudCLI v${currentVersion}`}>
        <Settings className="h-4 w-4 flex-shrink-0" />
        <span className="flex-1 text-foreground">{t('actions.settings')}</span>
      </button>

      <UsageModal isOpen={isUsageOpen} onClose={() => setIsUsageOpen(false)} />
    </div>
  );
}
