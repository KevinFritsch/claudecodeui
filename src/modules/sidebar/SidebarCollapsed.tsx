import { useState } from 'react';
import { Settings, Sparkles, PanelLeftOpen, Gauge, AlertTriangle } from 'lucide-react';
import type { TFunction } from 'i18next';

import { NotificationBell } from '@/modules/project-agents';
import { ClaudeSessionUsageBadge, UsageModal, useClaudeSessionUsage } from '@/modules/usage';

type SidebarCollapsedProps = {
  onExpand: () => void;
  onShowSettings: () => void;
  updateAvailable: boolean;
  restartRequired: boolean;
  onShowVersionModal: () => void;
  t: TFunction;
};

/** Rendered by Sidebar instead of SidebarContent when the panel is collapsed to its icon rail. */
export default function SidebarCollapsed({
  onExpand,
  onShowSettings,
  updateAvailable,
  restartRequired,
  onShowVersionModal,
  t,
}: SidebarCollapsedProps) {
  // Whether the Claude plan usage dialog is open.
  const [isUsageOpen, setIsUsageOpen] = useState(false);
  const sessionUsage = useClaudeSessionUsage();

  return (
    <div className="flex h-full w-12 flex-col items-center gap-1 bg-background/80 py-3 backdrop-blur-sm">
      {/* Expand button with brand logo */}
      <button
        onClick={onExpand}
        className="group flex h-8 w-8 items-center justify-center rounded-lg transition-colors hover:bg-accent/80"
        aria-label={t('common:versionUpdate.ariaLabels.showSidebar')}
        title={t('common:versionUpdate.ariaLabels.showSidebar')}
      >
        <PanelLeftOpen className="h-4 w-4 text-muted-foreground transition-colors group-hover:text-foreground" />
      </button>

      <div className="nav-divider my-1 w-6" />

      <NotificationBell className="h-8 w-8" iconClassName="h-4 w-4" />

      {/* Settings */}
      <button
        onClick={onShowSettings}
        className="group flex h-8 w-8 items-center justify-center rounded-lg transition-colors hover:bg-accent/80"
        aria-label={t('actions.settings')}
        title={t('actions.settings')}
      >
        <Settings className="h-4 w-4 text-muted-foreground transition-colors group-hover:text-foreground" />
      </button>

      {/* Usage */}
      <button
        onClick={() => setIsUsageOpen(true)}
        className="group flex min-h-8 w-10 flex-col items-center justify-center gap-0.5 rounded-lg py-1 transition-colors hover:bg-accent/80"
        aria-label={t('actions.viewUsage', { defaultValue: 'View Usage' })}
        title={t('actions.viewUsage', { defaultValue: 'View Usage' })}
      >
        <Gauge className="h-4 w-4 text-muted-foreground transition-colors group-hover:text-foreground" />
        <ClaudeSessionUsageBadge usage={sessionUsage} compact className="text-[10px]" />
      </button>

      {/* Restart-required indicator */}
      {restartRequired && (
        <div
          className="relative flex h-8 w-8 items-center justify-center rounded-lg"
          aria-label={t('version.restartRequired')}
          title={t('version.restartRequired')}
        >
          <AlertTriangle className="h-4 w-4 text-amber-500" />
          <span className="absolute right-1.5 top-1.5 h-1.5 w-1.5 animate-pulse rounded-full bg-amber-500" />
        </div>
      )}

      {/* Update indicator */}
      {updateAvailable && (
        <button
          onClick={onShowVersionModal}
          className="relative flex h-8 w-8 items-center justify-center rounded-lg transition-colors hover:bg-accent/80"
          aria-label={t('common:versionUpdate.ariaLabels.updateAvailable')}
          title={t('common:versionUpdate.ariaLabels.updateAvailable')}
        >
          <Sparkles className="h-4 w-4 text-blue-500" />
          <span className="absolute right-1.5 top-1.5 h-1.5 w-1.5 animate-pulse rounded-full bg-blue-500" />
        </button>
      )}

      <UsageModal isOpen={isUsageOpen} onClose={() => setIsUsageOpen(false)} />
    </div>
  );
}
