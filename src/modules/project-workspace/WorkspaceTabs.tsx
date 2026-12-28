import { Bot, MessagesSquare, ClipboardCheck, LayoutGrid, ListTodo, MonitorPlay, type LucideIcon } from 'lucide-react';
import { Fragment } from 'react';
import type { Dispatch, KeyboardEvent, SetStateAction } from 'react';
import { useTranslation } from 'react-i18next';

import { Tooltip, PillBar, Pill } from '@/shared/ui';
import type { AppTab, SplitPaneTab } from '@/shared/types';
import { getLocalizedPluginText } from '@/shared/utils';
import { usePlugins, PluginIcon } from '@/modules/plugins';

type WorkspaceTabsProps = {
  activeTab: AppTab;
  setActiveTab: Dispatch<SetStateAction<AppTab>>;
  shouldShowTasksTab: boolean;
  shouldShowBrowserTab: boolean;
  /** The focused split pane's own tab; the Sessions tab returns to it. */
  sessionsTab: SplitPaneTab;
  /** Whether the project has a Work dashboard (see ~/.config/kvn-work/projects.json). */
  shouldShowWorkTab: boolean;
  /** New Work items since the tab was last open; shown as a red count. */
  workBadge?: number;
  /** Agent runs that need the user or failed, not looked at yet. */
  agentsBadge?: number;
};

const SESSION_VIEW_TABS = new Set<AppTab>(['chat', 'shell', 'files', 'git']);

type BuiltInTab = {
  kind: 'builtin';
  id: AppTab;
  labelKey: string;
  icon: LucideIcon;
};

type PluginTab = {
  kind: 'plugin';
  id: AppTab;
  label: string;
  pluginName: string;
  iconFile: string;
};

type TabDefinition = BuiltInTab | PluginTab;

// Kvn: Chat/Shell/Files/Source Control belong to each session pane (its own
// tab strip), so the header only carries project-level views.
const SESSIONS_TAB_LABEL = 'Sessions';

const OVERVIEW_TAB: BuiltInTab = {
  kind: 'builtin',
  id: 'overview',
  labelKey: 'Overview',
  icon: LayoutGrid,
};

const WORK_TAB: BuiltInTab = {
  kind: 'builtin',
  id: 'work',
  labelKey: 'Work',
  icon: ListTodo,
};

const AGENTS_TAB: BuiltInTab = {
  kind: 'builtin',
  id: 'agents',
  labelKey: 'Agents',
  icon: Bot,
};

const BROWSER_TAB: BuiltInTab = {
  kind: 'builtin',
  id: 'browser',
  labelKey: 'tabs.browser',
  icon: MonitorPlay,
};

const TASKS_TAB: BuiltInTab = {
  kind: 'builtin',
  id: 'tasks',
  labelKey: 'tabs.tasks',
  icon: ClipboardCheck,
};

/** Rendered by WorkspaceHeader to show the built-in workspace tabs plus any enabled plugin tabs. */
export default function WorkspaceTabs({
  activeTab,
  setActiveTab,
  shouldShowTasksTab,
  shouldShowBrowserTab,
  sessionsTab,
  shouldShowWorkTab,
  workBadge = 0,
  agentsBadge = 0,
}: WorkspaceTabsProps) {
  const { t, i18n } = useTranslation(['common', 'settings']);
  const { plugins } = usePlugins();

  const sessionsTabDef: BuiltInTab = { kind: 'builtin', id: sessionsTab, labelKey: SESSIONS_TAB_LABEL, icon: MessagesSquare };
  const builtInTabs: BuiltInTab[] = [
    sessionsTabDef,
    OVERVIEW_TAB,
    ...(shouldShowWorkTab ? [WORK_TAB] : []),
    AGENTS_TAB,
    ...(shouldShowBrowserTab ? [BROWSER_TAB] : []),
    ...(shouldShowTasksTab ? [TASKS_TAB] : []),
  ];

  const pluginTabs: PluginTab[] = plugins
    .filter((p) => p.enabled)
    .map((p) => ({
      kind: 'plugin',
      id: `plugin:${p.name}` as AppTab,
      label: getLocalizedPluginText(p, i18n).name,
      pluginName: p.name,
      iconFile: p.icon,
    }));

  const tabs: TabDefinition[] = [...builtInTabs, ...pluginTabs];

  const handleTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    const tabList = event.currentTarget.closest('[role="tablist"]');
    if (!tabList) return;

    const tabButtons = Array.from(tabList.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
    const currentIndex = tabButtons.indexOf(event.currentTarget);
    let nextIndex: number;

    if (event.key === 'ArrowRight') nextIndex = (currentIndex + 1) % tabButtons.length;
    else if (event.key === 'ArrowLeft') nextIndex = (currentIndex - 1 + tabButtons.length) % tabButtons.length;
    else if (event.key === 'Home') nextIndex = 0;
    else if (event.key === 'End') nextIndex = tabButtons.length - 1;
    else return;

    event.preventDefault();
    tabButtons[nextIndex]?.focus();
    tabButtons[nextIndex]?.click();
  };

  return (
    <PillBar
      role="tablist"
      aria-label={t('tabs.views', { defaultValue: 'Workspace views' })}
      className="min-w-max border border-border/40 bg-muted/50 shadow-inner shadow-black/[0.025] dark:shadow-black/10"
    >
      {tabs.map((tab, index) => {
        const isActive = tab === sessionsTabDef ? SESSION_VIEW_TABS.has(activeTab) : tab.id === activeTab;
        const badge = tab.id === 'work' ? workBadge : tab.id === 'agents' ? agentsBadge : 0;
        const displayLabel = tab.kind === 'builtin' ? t(tab.labelKey, { defaultValue: tab.labelKey }) : tab.label;

        return (
          <Fragment key={`${tab.id}-${index}`}>
            {index === builtInTabs.length && pluginTabs.length > 0 && (
              <span aria-hidden="true" className="mx-1 h-4 w-px shrink-0 bg-border" />
            )}
            <Tooltip content={displayLabel} position="bottom">
              <Pill
                role="tab"
                aria-label={displayLabel}
                aria-selected={isActive}
                tabIndex={isActive ? 0 : -1}
                isActive={isActive}
                onClick={() => setActiveTab(tab.id)}
                onKeyDown={handleTabKeyDown}
                className="h-8 max-w-44 px-2.5 py-[5px]"
              >
                {tab.kind === 'builtin' ? (
                  <tab.icon className="h-3.5 w-3.5 shrink-0" strokeWidth={isActive ? 2.2 : 1.8} />
                ) : (
                  <PluginIcon
                    pluginName={tab.pluginName}
                    iconFile={tab.iconFile}
                    className="flex h-3.5 w-3.5 shrink-0 items-center justify-center [&>svg]:h-full [&>svg]:w-full"
                  />
                )}
                <span className={`${isActive ? 'inline max-w-28' : 'hidden'} truncate sm:max-w-36 lg:inline`}>
                  {displayLabel}
                </span>
                {badge > 0 && !isActive && (
                  <span
                    aria-label={`${badge} new`}
                    className="-ml-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-500 px-1 text-[10px] font-semibold leading-none text-white"
                  >
                    {badge > 99 ? '99+' : badge}
                  </span>
                )}
              </Pill>
            </Tooltip>
          </Fragment>
        );
      })}
    </PillBar>
  );
}
