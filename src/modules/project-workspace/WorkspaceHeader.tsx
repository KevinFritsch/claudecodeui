import { ChevronLeft, ChevronRight, Columns2, Grid2x2, Rows2, Square } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type Dispatch, type ReactNode, type SetStateAction } from 'react';
import { useTranslation } from 'react-i18next';

import type { AppTab, Project, ProjectSession, SplitLayoutMode, SplitPaneTab } from '@/shared/types';
import { cn } from '@/shared/utils';
import { NotificationBell } from '@/modules/project-agents';
import MobileMenuButton from '@/modules/project-workspace/MobileMenuButton';
import WorkspaceConnectionStatus from '@/modules/project-workspace/WorkspaceConnectionStatus';
import WorkspaceTabs from '@/modules/project-workspace/WorkspaceTabs';

type WorkspaceHeaderProps = {
  /** Kvn: the open projects, at the start of the same bar. */
  projectTabs: ReactNode;
  activeTab: AppTab;
  setActiveTab: Dispatch<SetStateAction<AppTab>>;
  selectedProject: Project;
  selectedSession: ProjectSession | null;
  shouldShowTasksTab: boolean;
  shouldShowBrowserTab: boolean;
  sessionsTab: SplitPaneTab;
  shouldShowWorkTab: boolean;
  workBadge?: number;
  agentsBadge?: number;
  isMobile: boolean;
  onMenuClick: () => void;
  /** Unused since the session title moved to the session bar; kept so callers need not change. */
  onRenameSession: (sessionId: string, summary: string) => Promise<boolean>;
  /** Current chat split arrangement, shown as the active layout button; null for a mixed layout. */
  splitLayout: SplitLayoutMode | null;
  onSplitLayoutChange: (layout: SplitLayoutMode) => void;
  /** False while a workspace-wide tab (tasks, browser, plugin) hides the split view. */
  showSplitLayoutControls: boolean;
};

const SPLIT_LAYOUT_OPTIONS: Array<{ layout: SplitLayoutMode; label: string; Icon: typeof Square }> = [
  { layout: 'single', label: 'Single chat', Icon: Square },
  { layout: 'columns', label: 'Two chats side by side', Icon: Columns2 },
  { layout: 'rows', label: 'Two chats stacked', Icon: Rows2 },
  { layout: 'grid', label: 'Four chats, one per corner', Icon: Grid2x2 },
];

/** Rendered by WorkspaceMain to show the workspace title and chat connection status alongside the scrollable tab bar. */
export default function WorkspaceHeader({
  projectTabs,
  activeTab,
  setActiveTab,
  shouldShowTasksTab,
  shouldShowBrowserTab,
  sessionsTab,
  shouldShowWorkTab,
  workBadge,
  agentsBadge,
  isMobile,
  onMenuClick,
  splitLayout,
  onSplitLayoutChange,
  showSplitLayoutControls,
}: WorkspaceHeaderProps) {
  const { t } = useTranslation();
  const scrollRef = useRef<HTMLDivElement>(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);
  const hasOverflow = canScrollLeft || canScrollRight;

  const updateScrollState = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    setCanScrollLeft(el.scrollLeft > 2);
    setCanScrollRight(el.scrollLeft < el.scrollWidth - el.clientWidth - 2);
  }, []);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    updateScrollState();

    const observer = new ResizeObserver(updateScrollState);
    observer.observe(el);
    if (el.firstElementChild) observer.observe(el.firstElementChild);

    return () => observer.disconnect();
  }, [updateScrollState]);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;

    const handleWheel = (event: WheelEvent) => {
      if (Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return;

      const maxScrollLeft = el.scrollWidth - el.clientWidth;
      const canMove = event.deltaY < 0 ? el.scrollLeft > 0 : el.scrollLeft < maxScrollLeft;
      if (!canMove) return;

      event.preventDefault();
      const lineMultiplier = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 20 : 1;
      el.scrollBy({ left: event.deltaY * lineMultiplier, behavior: 'auto' });
    };

    el.addEventListener('wheel', handleWheel, { passive: false });
    return () => el.removeEventListener('wheel', handleWheel);
  }, []);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      const activeTabElement = scrollRef.current?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]');
      activeTabElement?.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' });
      updateScrollState();
    });

    return () => window.cancelAnimationFrame(frame);
  }, [activeTab, updateScrollState]);

  const scrollTabs = (direction: -1 | 1) => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollBy({ left: direction * Math.max(180, el.clientWidth * 0.65), behavior: 'smooth' });
  };

  return (
    <header className={cn('pwa-header-safe flex-shrink-0 bg-background', isMobile ? 'px-2 pb-2' : 'pb-2.5 pl-1 pr-3 pt-3')}>
      {/* Kvn: one bar. Open projects, then the project's views, then the chat layout. On a
          phone the views get a row of their own. Each session's title and
          Chat/Shell/Files/Source Control live in its own pane. */}
      <div className={cn('flex min-w-0 items-center', isMobile ? 'flex-wrap gap-x-1 gap-y-1.5' : 'h-10 gap-3')}>
        {isMobile && <MobileMenuButton onMenuClick={onMenuClick} />}

        <div className="min-w-0 flex-1 basis-0">{projectTabs}</div>

        <div className={isMobile ? 'order-last w-full min-w-0' : 'min-w-0'}>
          <div className="relative w-fit max-w-full">
            {canScrollLeft && (
              <div className="pointer-events-none absolute inset-y-0 left-0 z-10 w-12 bg-gradient-to-r from-background via-background/90 to-transparent" />
            )}
            <div
              ref={scrollRef}
              onScroll={updateScrollState}
              className={cn(
                'scrollbar-hide max-w-full scroll-smooth overflow-x-auto overscroll-x-contain [-webkit-overflow-scrolling:touch]',
                hasOverflow ? 'sm:px-9' : 'sm:px-0',
              )}
            >
              <WorkspaceTabs
                activeTab={activeTab}
                setActiveTab={setActiveTab}
                shouldShowTasksTab={shouldShowTasksTab}
                shouldShowBrowserTab={shouldShowBrowserTab}
                sessionsTab={sessionsTab}
                shouldShowWorkTab={shouldShowWorkTab}
                workBadge={workBadge}
                agentsBadge={agentsBadge}
              />
            </div>
            {canScrollRight && (
              <div className="pointer-events-none absolute inset-y-0 right-0 z-10 w-12 bg-gradient-to-l from-background via-background/90 to-transparent" />
            )}

            {canScrollLeft && (
              <button
                type="button"
                onClick={() => scrollTabs(-1)}
                aria-label={t('navigation.scrollTabsLeft', { defaultValue: 'Scroll tabs left' })}
                className="absolute left-1 top-1/2 z-20 hidden h-7 w-7 -translate-y-1/2 items-center justify-center rounded-md border border-border/70 bg-background/95 text-muted-foreground shadow-sm outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-primary/60 sm:flex"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
            )}
            {canScrollRight && (
              <button
                type="button"
                onClick={() => scrollTabs(1)}
                aria-label={t('navigation.scrollTabsRight', { defaultValue: 'Scroll tabs right' })}
                className="absolute right-1 top-1/2 z-20 hidden h-7 w-7 -translate-y-1/2 items-center justify-center rounded-md border border-border/70 bg-background/95 text-muted-foreground shadow-sm outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-primary/60 sm:flex"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>

        <WorkspaceConnectionStatus />

        {/* On a phone the sidebar and its bell are hidden behind the menu. */}
        {isMobile && <NotificationBell className="h-9 w-9 flex-shrink-0" iconClassName="h-5 w-5" />}

        {!isMobile && showSplitLayoutControls && (
          <div
            role="group"
            aria-label="Chat layout"
            className="hidden flex-shrink-0 items-center gap-0.5 border-l border-input pl-3 sm:flex"
          >
            {SPLIT_LAYOUT_OPTIONS.map(({ layout, label, Icon }) => (
              <button
                key={layout}
                type="button"
                aria-label={label}
                aria-pressed={splitLayout === layout}
                title={label}
                onClick={() => onSplitLayoutChange(layout)}
                className={cn(
                  'flex h-[30px] w-[30px] items-center justify-center rounded-[9px] transition-colors',
                  splitLayout === layout
                    ? 'bg-accent text-foreground'
                    : 'text-muted-foreground hover:bg-accent/60 hover:text-foreground',
                )}
              >
                <Icon className="h-4 w-4" />
              </button>
            ))}
          </div>
        )}
      </div>
    </header>
  );
}
