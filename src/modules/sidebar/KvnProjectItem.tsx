import { memo } from 'react';
import { Check, CheckSquare, ChevronRight, Columns2, Edit2, MoreHorizontal, Plus, Star, Trash2, X } from 'lucide-react';
import type { TFunction } from 'i18next';

import { ActionMenu } from '@/shared/ui';
import { cn } from '@/shared/utils';
import { requestSessionPlacement } from '@/shared/sessionPlacement';
import { useProjectColors } from '@/shared/hooks/useProjectColors';
import type { LLMProvider, MCPServerStatus, Project, ProjectSession, SessionWithProvider, SidebarSessionSelection } from '@/shared/types';
import KvnProjectSessions from '@/modules/sidebar/KvnProjectSessions';
import { ProjectColorPicker } from '@/modules/sidebar/ProjectColorPicker';
import { useCompactSidebar } from '@/modules/sidebar/hooks/useCompactSidebar';
import { WorkShortcut } from '@/modules/work';
import { AgentsShortcut } from '@/modules/project-agents';

type KvnProjectItemProps = {
  project: Project;
  selectedProject: Project | null;
  selectedSession: ProjectSession | null;
  isExpanded: boolean;
  isDeleting: boolean;
  isStarred: boolean;
  /** Resolved for this row: only the project being renamed re-renders on a keystroke. */
  isEditing: boolean;
  renameDraft: string;
  includeOffPagePins?: boolean;
  sessions: SessionWithProvider[];
  initialSessionsLoaded: boolean;
  isLoadingMoreSessions: boolean;
  currentTime: Date;
  /** The session being renamed, when it belongs to this project. */
  sessionRenameId: string | null;
  sessionRenameDraft: string;
  tasksEnabled: boolean;
  mcpServerStatus: MCPServerStatus;
  onRenameDraftChange: (name: string) => void;
  onToggleProject: (projectId: string) => void;
  onProjectSelect: (project: Project) => void;
  onToggleStarProject: (projectId: string) => void;
  onStartEditingProject: (project: Project) => void;
  onCancelEditingProject: () => void;
  onSaveProjectName: (projectId: string, nextName: string) => void;
  onDeleteProject: (project: Project) => void;
  onSessionSelect: (session: SessionWithProvider, projectName: string) => void;
  onArchiveSession: (sessionId: string) => void;
  onDeleteSession: (sessionId: string, sessionTitle: string) => void;
  onForkSession?: (session: SessionWithProvider) => void;
  onLoadMoreSessions: (projectId: string) => void;
  activeSessions: ReadonlySet<string>;
  backgroundSessionIds: ReadonlySet<string>;
  attentionSessionIds: ReadonlySet<string>;
  onNewSession: (project: Project) => void;
  onStartEditingSession: (projectId: string, sessionId: string, initialName: string) => void;
  onCancelEditingSession: () => void;
  onSaveEditingSession: (projectName: string, sessionId: string, summary: string, provider: LLMProvider) => void;
  /** The sessions ticked in this project's list, or null when it is not the one selecting. */
  selectedSessionIds: ReadonlySet<string> | null;
  onSetSessionSelection: (selection: SidebarSessionSelection) => void;
  onToggleSessionSelected: (projectId: string, sessionId: string) => void;
  onCancelSessionSelection: () => void;
  onDeleteSelectedSessions: (sessionIds: string[]) => void;
  t: TFunction;
};

/** These texts end with a key, like "(F2)", that does nothing from a menu. */
const withoutShortcut = (label: string) => label.replace(/\s*\([^)]*\)$/, '');

const ICON_BUTTON = 'flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&_svg]:size-4';

/**
 * Rendered by SidebarProjectList for one project: a quiet heading (colour tile,
 * name, new session) above its sessions, with everything else in its "…" menu.
 * Kvn's replacement for upstream's SidebarProjectItem, which is left untouched
 * so upstream updates merge cleanly.
 */
function KvnProjectItem({
  project,
  selectedProject,
  selectedSession,
  isExpanded,
  isDeleting,
  isStarred,
  isEditing,
  renameDraft,
  includeOffPagePins = true,
  sessions,
  initialSessionsLoaded,
  isLoadingMoreSessions,
  currentTime,
  sessionRenameId,
  sessionRenameDraft,
  onRenameDraftChange,
  onToggleProject,
  onProjectSelect,
  onToggleStarProject,
  onStartEditingProject,
  onCancelEditingProject,
  onSaveProjectName,
  onDeleteProject,
  onSessionSelect,
  onArchiveSession,
  onDeleteSession,
  onForkSession,
  onLoadMoreSessions,
  activeSessions,
  backgroundSessionIds,
  attentionSessionIds,
  onNewSession,
  onStartEditingSession,
  onCancelEditingSession,
  onSaveEditingSession,
  selectedSessionIds,
  onSetSessionSelection,
  onToggleSessionSelected,
  onCancelSessionSelection,
  onDeleteSelectedSessions,
  t,
}: KvnProjectItemProps) {
  const isCompact = useCompactSidebar();
  const { getProjectColor, isCustomColor, setProjectColor } = useProjectColors();
  const isSelected = selectedProject?.projectId === project.projectId;
  const sessionCount = Number(project.sessionMeta?.total ?? sessions.length);
  const canSelectSessions = initialSessionsLoaded && sessions.some((session) =>
    !activeSessions.has(session.id) || backgroundSessionIds.has(session.id));

  const toggle = () => {
    if (!isCompact && !isSelected) onProjectSelect(project);
    onToggleProject(project.projectId);
  };
  const startNewSession = () => {
    if (isCompact) onProjectSelect(project);
    onNewSession(project);
  };
  const saveName = () => onSaveProjectName(project.projectId, renameDraft);

  return (
    <div className={cn(isDeleting && 'pointer-events-none opacity-50')}>
      <div className="group/project sticky top-0 z-10 flex h-9 items-center gap-2 bg-background pl-2.5 pr-1">
        <ProjectColorPicker
          projectName={project.displayName}
          color={getProjectColor(project.projectId, project.displayName)}
          isCustom={isCustomColor(project.projectId)}
          onChange={(color) => setProjectColor(project.projectId, color)}
        />

        {isEditing ? (
          <>
            <input
              type="text"
              value={renameDraft}
              onChange={(event) => onRenameDraftChange(event.target.value)}
              className="h-7 min-w-0 flex-1 rounded-lg border border-input bg-background px-2 text-[13.5px] text-foreground focus:border-ring focus:outline-none"
              // 16px keeps iOS Safari from zooming the page on focus.
              style={isCompact ? { fontSize: '16px' } : undefined}
              placeholder={t('projects.projectNamePlaceholder')}
              autoFocus
              autoComplete="off"
              onKeyDown={(event) => {
                if (event.key === 'Enter') saveName();
                if (event.key === 'Escape') {
                  // Cancelling the rename must not also close the code editor.
                  event.stopPropagation();
                  onCancelEditingProject();
                }
              }}
            />
            <button type="button" className={ICON_BUTTON} onClick={saveName} title={t('tooltips.save')} aria-label={t('tooltips.save')}><Check /></button>
            <button type="button" className={ICON_BUTTON} onClick={onCancelEditingProject} title={t('tooltips.cancel')} aria-label={t('tooltips.cancel')}><X /></button>
          </>
        ) : (
          <>
            <button
              type="button"
              aria-expanded={isExpanded}
              onClick={toggle}
              title={`${project.displayName} · ${project.fullPath}`}
              className="flex h-full min-w-0 flex-1 items-center gap-1.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span className={cn('truncate font-semibold text-foreground', isCompact ? 'text-[15px]' : 'text-sm')}>{project.displayName}</span>
              {isStarred && <Star className="h-3 w-3 flex-shrink-0 fill-current text-muted-foreground/70" aria-label={t('tooltips.removeFromFavorites')} />}
              {!isExpanded && <span className="flex-shrink-0 text-xs tabular-nums text-muted-foreground">{sessionCount}</span>}
              <ChevronRight
                className={cn(
                  'h-3.5 w-3.5 flex-shrink-0 text-muted-foreground transition-opacity',
                  isExpanded && 'rotate-90 opacity-0 group-hover/project:opacity-100',
                )}
                aria-hidden
              />
            </button>

            {/* On hover, or as soon as one of them has something to say (its badge is a <span>). */}
            <div className={cn(
              'flex-shrink-0 items-center gap-0.5',
              isCompact ? 'flex' : 'hidden group-focus-within/project:flex group-hover/project:flex has-[button>span]:flex [@media(hover:none)]:flex',
            )}>
              <WorkShortcut project={project} projectPath={project.fullPath} />
              <AgentsShortcut project={project} projectPath={project.fullPath} />
            </div>

            <ActionMenu
              label={`Options for ${project.displayName}`}
              icon={MoreHorizontal}
              iconOnly
              portal
              variant="ghost"
              size="icon"
              className={cn('-mr-1.5 flex-shrink-0', !isCompact && 'hidden group-focus-within/project:inline-flex group-hover/project:inline-flex has-[[aria-expanded=true]]:inline-flex [@media(hover:none)]:inline-flex')}
              triggerClassName="h-7 w-7 rounded-lg text-muted-foreground hover:text-foreground"
              menuClassName="w-[260px] rounded-xl p-1.5 shadow-xl"
              items={[
                ...(!isCompact ? [{
                  key: 'beside',
                  label: 'New session beside this chat',
                  icon: Columns2,
                  onSelect: () => {
                    requestSessionPlacement('beside');
                    onNewSession(project);
                  },
                }] : []),
                {
                  key: 'rename',
                  label: withoutShortcut(t('tooltips.renameProject')),
                  icon: Edit2,
                  onSelect: () => onStartEditingProject(project),
                },
                {
                  key: 'star',
                  label: isStarred ? t('tooltips.removeFromFavorites') : t('tooltips.addToFavorites'),
                  icon: Star,
                  onSelect: () => onToggleStarProject(project.projectId),
                },
                ...(canSelectSessions ? [{
                  key: 'select',
                  label: 'Select sessions to delete',
                  icon: CheckSquare,
                  onSelect: () => {
                    if (!isExpanded) onToggleProject(project.projectId);
                    onSetSessionSelection({ projectId: project.projectId, sessionIds: new Set<string>() });
                  },
                }] : []),
                {
                  key: 'delete',
                  label: withoutShortcut(t('tooltips.deleteProject')),
                  icon: Trash2,
                  isDanger: true,
                  showDividerBefore: true,
                  onSelect: () => onDeleteProject(project),
                },
              ]}
            />

            <button
              type="button"
              className={ICON_BUTTON}
              onClick={startNewSession}
              title={t('sessions.newSession')}
              aria-label={`${t('sessions.newSession')}: ${project.displayName}`}
            >
              <Plus />
            </button>
          </>
        )}
      </div>

      <KvnProjectSessions
        project={project}
        isExpanded={isExpanded}
        includeOffPagePins={includeOffPagePins}
        sessions={sessions}
        selectedSession={selectedSession}
        initialSessionsLoaded={initialSessionsLoaded}
        hasMoreSessions={Boolean(project.sessionMeta?.hasMore)}
        isLoadingMoreSessions={isLoadingMoreSessions}
        activeSessions={activeSessions}
        backgroundSessionIds={backgroundSessionIds}
        attentionSessionIds={attentionSessionIds}
        currentTime={currentTime}
        sessionRenameId={sessionRenameId}
        sessionRenameDraft={sessionRenameDraft}
        onRenameDraftChange={onRenameDraftChange}
        onStartEditingSession={onStartEditingSession}
        onCancelEditingSession={onCancelEditingSession}
        onSaveEditingSession={onSaveEditingSession}
        onProjectSelect={onProjectSelect}
        onSessionSelect={onSessionSelect}
        onArchiveSession={onArchiveSession}
        onDeleteSession={onDeleteSession}
        onForkSession={onForkSession}
        onLoadMoreSessions={onLoadMoreSessions}
        onNewSession={onNewSession}
        selectedSessionIds={selectedSessionIds}
        onSetSessionSelection={onSetSessionSelection}
        onToggleSessionSelected={onToggleSessionSelected}
        onCancelSessionSelection={onCancelSessionSelection}
        onDeleteSelectedSessions={onDeleteSelectedSessions}
        t={t}
      />
    </div>
  );
}

/** Memoized for the same reason as KvnSessionRow; props stay stable per project, see sidebarRowProps.test.tsx. */
export default memo(KvnProjectItem);
