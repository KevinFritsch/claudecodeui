import { Activity, Archive, Folder, FolderPlus, MessageSquare, MoreHorizontal, PanelLeftClose, Plus, RefreshCw, Search, X } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { TFunction } from 'i18next';

import { ActionMenu } from '@/shared/ui';
import { cn } from '@/shared/utils';
import type { SidebarSearchMode } from '@/shared/types';
import { NotificationBell } from '@/modules/project-agents';
import KvnLogo from '@/modules/sidebar/KvnLogo';
import { useCompactSidebar } from '@/modules/sidebar/hooks/useCompactSidebar';

const MOD_KEY =
  typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl';

type KvnSidebarHeaderProps = {
  isPWA: boolean;
  isMobile: boolean;
  runningSessionsCount: number;
  searchFilter: string;
  onSearchFilterChange: (value: string) => void;
  onClearSearchFilter: () => void;
  searchMode: SidebarSearchMode;
  onSearchModeChange: (mode: SidebarSearchMode) => void;
  onRefresh: () => void;
  isRefreshing: boolean;
  onCreateProject: () => void;
  onCollapseSidebar: () => void;
  /** Starts a session in the open project; absent when none is open, where the + adds a project instead. */
  onNewSession?: () => void;
  t: TFunction;
};

/**
 * Rendered by SidebarContent at the top of the panel: name, notifications, new
 * session, then the search with the list's view (projects, conversations,
 * running, archive) beside it. Kvn's replacement for upstream's SidebarHeader.
 */
export default function KvnSidebarHeader({
  isPWA,
  isMobile,
  runningSessionsCount,
  searchFilter,
  onSearchFilterChange,
  onClearSearchFilter,
  searchMode,
  onSearchModeChange,
  onRefresh,
  isRefreshing,
  onCreateProject,
  onCollapseSidebar,
  onNewSession,
  t,
}: KvnSidebarHeaderProps) {
  const isCompact = useCompactSidebar();
  const views: Array<{ mode: SidebarSearchMode; label: string; icon: LucideIcon }> = [
    { mode: 'projects', label: t('search.modeProjects'), icon: Folder },
    { mode: 'conversations', label: t('search.modeConversations'), icon: MessageSquare },
    {
      mode: 'running',
      label: `${t('search.runningTooltip', 'Running sessions')}${runningSessionsCount > 0 ? ` (${runningSessionsCount})` : ''}`,
      icon: Activity,
    },
    { mode: 'archived', label: t('search.archiveOnlyTooltip', 'Archive only'), icon: Archive },
  ];
  const view = views.find((candidate) => candidate.mode === searchMode) ?? views[0];
  const searchPlaceholder = searchMode === 'conversations'
    ? t('search.conversationsPlaceholder')
    : searchMode === 'archived'
      ? t('search.archivedPlaceholder', 'Search archived sessions...')
      : searchMode === 'running'
        ? t('search.runningPlaceholder', 'Search running sessions...')
        : t('projects.searchPlaceholder');
  const newLabel = onNewSession ? t('sessions.newSession') : t('tooltips.createProject');
  const buttonSize = isCompact ? 'h-9 w-9' : 'h-8 w-8';

  return (
    <div
      className="flex-shrink-0 px-3 pb-2 pt-3"
      style={isPWA && isMobile ? { paddingTop: '16px' } : undefined}
    >
      <div className="flex h-10 items-center gap-1 pl-2">
        <h1 className="flex min-w-0 flex-1 items-center gap-2.5 text-[15.5px] font-semibold text-foreground">
          <KvnLogo className="h-7 w-7 flex-shrink-0" />
          <span className="truncate">{t('app.title')}</span>
        </h1>

        <NotificationBell className={buttonSize} iconClassName="h-4 w-4" />
        <ActionMenu
          label="More"
          icon={MoreHorizontal}
          iconOnly
          portal
          variant="ghost"
          size="icon"
          className="flex-none"
          triggerClassName={cn('rounded-lg text-muted-foreground hover:text-foreground', buttonSize)}
          menuClassName="rounded-xl p-1.5 shadow-xl"
          items={[
            { key: 'project', label: t('tooltips.createProject'), icon: FolderPlus, onSelect: onCreateProject },
            { key: 'refresh', label: t('tooltips.refresh'), icon: RefreshCw, loading: isRefreshing, onSelect: onRefresh },
            ...(!isCompact
              ? [{ key: 'collapse', label: t('tooltips.hideSidebar'), icon: PanelLeftClose, showDividerBefore: true, onSelect: onCollapseSidebar }]
              : []),
          ]}
        />
        <button
          type="button"
          onClick={onNewSession ?? onCreateProject}
          title={newLabel}
          aria-label={newLabel}
          className={cn('ml-1 flex flex-shrink-0 items-center justify-center rounded-[9px] bg-primary text-primary-foreground transition-opacity hover:opacity-90', buttonSize)}
        >
          <Plus className="h-4 w-4" />
        </button>
      </div>

      <div className="mt-2 flex items-center gap-1.5">
        <div className={cn(
          'flex min-w-0 flex-1 items-center gap-2.5 rounded-[10px] border border-border bg-card pl-3 pr-2.5 focus-within:border-input',
          isCompact ? 'h-10' : 'h-9',
        )}>
          <Search className="h-4 w-4 flex-shrink-0 text-muted-foreground" aria-hidden />
          <input
            type="text"
            placeholder={searchPlaceholder}
            value={searchFilter}
            onChange={(event) => onSearchFilterChange(event.target.value)}
            className="min-w-0 flex-1 bg-transparent text-[13.5px] text-foreground outline-none placeholder:text-muted-foreground"
            style={isCompact ? { fontSize: '16px' } : undefined}
          />
          {searchFilter ? (
            <button type="button" onClick={onClearSearchFilter} aria-label={t('tooltips.clearSearch')} className="rounded-md p-0.5 text-muted-foreground hover:text-foreground">
              <X className="h-3.5 w-3.5" />
            </button>
          ) : !isCompact && (
            <span title={t('tooltips.openCommandPalette')} aria-hidden className="flex-shrink-0 text-xs text-muted-foreground">{MOD_KEY} K</span>
          )}
        </div>
        <ActionMenu
          label={view.label}
          ariaLabel={`Sidebar shows: ${view.label}`}
          icon={view.icon}
          iconOnly
          portal
          variant="ghost"
          size="icon"
          className="flex-none"
          triggerClassName={cn(
            'rounded-[10px] border border-border bg-card text-muted-foreground hover:bg-accent hover:text-foreground',
            isCompact ? 'h-10 w-10' : 'h-9 w-9',
          )}
          menuClassName="rounded-xl p-1.5 shadow-xl"
          items={views.map(({ mode, label, icon }) => ({
            key: mode,
            label,
            icon,
            onSelect: () => onSearchModeChange(mode),
          }))}
        />
      </div>

      {searchMode !== 'projects' && (
        <div className="mt-2 flex h-7 items-center gap-2 pl-2.5 pr-1 text-sm font-semibold text-foreground">
          <span className="min-w-0 flex-1 truncate">{view.label}</span>
          <button
            type="button"
            onClick={() => onSearchModeChange('projects')}
            aria-label="Back to projects"
            title="Back to projects"
            className="flex h-7 w-7 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}
    </div>
  );
}
