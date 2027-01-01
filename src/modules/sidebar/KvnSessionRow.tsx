import { memo, useState } from 'react';
import type { DragEvent, KeyboardEvent } from 'react';
import { Archive, Check, CheckSquare, Edit2, GitBranch, Loader2, MoreHorizontal, Pin, Square, Trash2, X } from 'lucide-react';
import type { TFunction } from 'i18next';

import { Dialog, DialogContent, DialogTitle, LLMProviderLogo, Tooltip } from '@/shared/ui';
import { cn } from '@/shared/utils';
import { SESSION_DRAG_MIME } from '@/shared/constants';
import type { LLMProvider, Project, ProjectSession, SessionDragPayload, SessionWithProvider } from '@/shared/types';
import { useSessionForkingProviders } from '@/shared/hooks/useProviderCapabilities';
import { PROVIDER_LABELS, createSessionViewModel, formatCompactAge } from '@/modules/sidebar/utils/sidebarProjectFormatting';
import { AgentSessionIcon } from '@/modules/project-agents';
import { useCompactSidebar } from '@/modules/sidebar/hooks/useCompactSidebar';
import { requestSessionPlacement } from '@/shared/sessionPlacement';
import { useProviderSessionIdCopy } from '@/modules/sidebar/hooks/useProviderSessionIdCopy';
import SessionOptions from '@/modules/sidebar/SessionOptions';
import { useSessionPins } from '@/modules/sidebar/hooks/useSessionPins';

type KvnSessionRowProps = {
  project: Project;
  session: SessionWithProvider;
  selectedSession: ProjectSession | null;
  isProcessing: boolean;
  /** The session's turn has ended but the agents, workflows or commands it launched still run. */
  hasBackgroundWork: boolean;
  needsAttention: boolean;
  currentTime: Date;
  /** Resolved for this row, so a keystroke elsewhere does not invalidate it. */
  isEditing: boolean;
  renameDraft: string;
  onRenameDraftChange: (draft: string) => void;
  onStartEditingSession: (projectId: string, sessionId: string, initialName: string) => void;
  onCancelEditingSession: () => void;
  onSaveEditingSession: (projectName: string, sessionId: string, summary: string, provider: LLMProvider) => void;
  onProjectSelect: (project: Project) => void;
  onSessionSelect: (session: SessionWithProvider, projectName: string) => void;
  onArchiveSession: (sessionId: string) => void;
  onDeleteSession: (sessionId: string, sessionTitle: string) => void;
  /** Branches this session into an independent one; absent when its provider cannot. */
  onForkSession?: (session: SessionWithProvider) => void;
  /** This project's list is in bulk-selection mode: the row acts as a checkbox and hides its options. */
  isSelecting: boolean;
  /** Ticked for the pending bulk delete. Resolved by the list, which never ticks a running row. */
  isChecked: boolean;
  /** Takes the owning projectId so this memoized row binds itself without the list making a closure per row. */
  onToggleSessionSelected: (projectId: string, sessionId: string) => void;
  t: TFunction;
};

/**
 * Rendered by KvnProjectSessions for one session row: title, current topic and,
 * on the right, one sign of life (running, your turn, or its age). Hovering
 * swaps that sign for the row's actions. Kvn's replacement for upstream's
 * SidebarSessionItem, which is left untouched so upstream updates merge cleanly.
 */
function KvnSessionRow({
  project,
  session,
  selectedSession,
  isProcessing,
  hasBackgroundWork,
  needsAttention,
  currentTime,
  isEditing,
  renameDraft,
  onRenameDraftChange,
  onStartEditingSession,
  onCancelEditingSession,
  onSaveEditingSession,
  onProjectSelect,
  onSessionSelect,
  onArchiveSession,
  onDeleteSession,
  onForkSession,
  isSelecting,
  isChecked,
  onToggleSessionSelected,
  t,
}: KvnSessionRowProps) {
  const isCompact = useCompactSidebar();
  const pins = useSessionPins();
  const isPinned = pins?.pinnedIds.has(session.id) ?? false;
  const sessionView = createSessionViewModel(session, currentTime, t);
  const isSelected = selectedSession?.id === session.id;
  const compactSessionAge = formatCompactAge(sessionView.sessionTime, currentTime);
  // The server's short "current subject" line; hidden when it just repeats the name.
  const topic = typeof session.topic === 'string' ? session.topic.trim() : '';
  const showTopic = Boolean(topic) && topic.toLowerCase() !== sessionView.sessionName.trim().toLowerCase();
  // Whether the phone's options sheet is open.
  const [isMobileOptionsOpen, setIsMobileOptionsOpen] = useState(false);
  const showAttentionIndicator = needsAttention && !isSelected;
  const showBackgroundIndicator = !showAttentionIndicator && hasBackgroundWork;
  const providerLabel = PROVIDER_LABELS[session.__provider];

  // The desktop controls live in SessionOptions, which owns the rename panel and
  // its outside-click dismissal. The mobile rename sits inside the bottom sheet,
  // which owns its own.
  const { copyState, copyLabel, setOptionsOpen, handleCopyAction, isCopyPending, CopyStateIcon } =
    useProviderSessionIdCopy(session.id, providerLabel);

  // The mobile sheet follows the same capability and running-session rules as
  // the desktop SessionOptions menu. The capability request is shared by rows.
  const forkableProviders = useSessionForkingProviders();
  const canFork = Boolean(onForkSession) && forkableProviders.has(session.__provider) && !isProcessing;

  // Sessions are owned by a project identified by `projectId` (DB primary key)
  // after the projectName → projectId migration.
  const selectMobileSession = () => {
    onProjectSelect(project);
    onSessionSelect(session, project.projectId);
  };

  const saveEditedSession = () => {
    onSaveEditingSession(project.projectId, session.id, renameDraft, session.__provider);
  };

  const requestDeleteSession = () => {
    onDeleteSession(session.id, sessionView.sessionName);
  };

  // A running session cannot be deleted, so it cannot be ticked either; the row
  // still renders, locked, instead of disappearing from the list mid-selection.
  const isSelectable = isSelecting && !isProcessing;
  const toggleSelected = () => {
    onToggleSessionSelected(project.projectId, session.id);
  };
  // Space activates neither the desktop anchor nor the compact div, and Enter
  // only the anchor, so both keys are handled here and tick either row alike.
  const handleSelectionKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (!isSelectable || (event.key !== ' ' && event.key !== 'Enter')) {
      return;
    }
    event.preventDefault();
    toggleSelected();
  };
  const SelectionIcon = isChecked ? CheckSquare : Square;
  const selectionIcon = isSelecting ? (
    <SelectionIcon
      className={cn(
        'h-4 w-4 flex-shrink-0',
        isChecked ? 'text-primary' : 'text-muted-foreground',
        !isSelectable && 'opacity-40',
      )}
      aria-hidden="true"
    />
  ) : null;

  // Lets the row be dropped into the workspace split view. The project goes
  // without its session list: the drop target only needs identity and paths.
  const handleDragStart = (event: DragEvent<HTMLAnchorElement>) => {
    if (isSelecting || isEditing) {
      event.preventDefault();
      return;
    }
    const { sessions: _sessions, ...projectWithoutSessions } = project;
    const payload: SessionDragPayload = { sessionId: session.id, session, project: projectWithoutSessions };
    event.dataTransfer.setData(SESSION_DRAG_MIME, JSON.stringify(payload));
    event.dataTransfer.effectAllowed = 'copyMove';
  };

  const setMobileOptionsOpen = (open: boolean) => {
    setIsMobileOptionsOpen(open);
    setOptionsOpen(open);
    if (!open && isEditing) {
      onCancelEditingSession();
    }
  };

  // The one sign of life at the end of the row.
  const status = isProcessing ? (
    <Tooltip content={t('tooltips.processingSessionIndicator', 'Processing session')} position="top">
      <span
        role="status"
        aria-label={t('tooltips.processingSessionIndicator', 'Processing session')}
        className="kvn-spinner block"
      />
    </Tooltip>
  ) : (
    <>
      {(showAttentionIndicator || showBackgroundIndicator) && (
        <Tooltip
          content={showAttentionIndicator
            ? t('tooltips.attentionRequiredIndicator', { defaultValue: 'Session needs attention' })
            : t('tooltips.backgroundWorkIndicator', { defaultValue: 'Background work running' })}
          position="top"
        >
          <span
            role="status"
            aria-label={showAttentionIndicator
              ? t('tooltips.attentionRequiredIndicator', { defaultValue: 'Session needs attention' })
              : t('tooltips.backgroundWorkIndicator', { defaultValue: 'Background work running' })}
            className={cn('kvn-dot block', showBackgroundIndicator && 'kvn-dot-background')}
          />
        </Tooltip>
      )}
      {compactSessionAge && <span className="text-[12.5px] tabular-nums text-muted-foreground">{compactSessionAge}</span>}
    </>
  );
  const pinnedMark = isPinned && !isSelecting ? (
    <Pin className="h-3 w-3 flex-shrink-0 rotate-45 text-muted-foreground" aria-label={t('pinned.pinned', 'Pinned')} />
  ) : null;
  // Almost every session is Claude, so only the other providers show a logo.
  const providerMark = session.__provider && session.__provider !== 'claude' ? (
    <LLMProviderLogo provider={session.__provider} className="h-3.5 w-3.5 flex-shrink-0" />
  ) : null;

  const startMobileRename = () => {
    onStartEditingSession(project.projectId, session.id, sessionView.sessionName);
  };

  const saveMobileRename = () => {
    saveEditedSession();
    setMobileOptionsOpen(false);
  };

  return (
    <div className="group relative">
      {isCompact && (
      <div>
        <div
          role={isSelecting ? 'checkbox' : undefined}
          aria-checked={isSelecting ? isChecked : undefined}
          aria-disabled={isSelecting && !isSelectable ? true : undefined}
          tabIndex={isSelecting ? 0 : undefined}
          className={cn(
            'relative rounded-xl py-2 pl-3 pr-1.5 transition-colors duration-150 active:bg-accent/60',
            isSelected && 'bg-accent',
            isChecked && 'bg-accent',
          )}
          onClick={isSelecting ? (isSelectable ? toggleSelected : undefined) : selectMobileSession}
          onKeyDown={isSelecting ? handleSelectionKeyDown : undefined}
        >
          <div className="flex items-center gap-2">
            {selectionIcon}
            {providerMark}
            {!isSelecting && <AgentSessionIcon project={project} sessionId={session.id} />}

            <div className="min-w-0 flex-1">
              <div className="truncate text-[15px] font-medium leading-5 text-foreground" title={sessionView.sessionName}>
                {sessionView.sessionName}
              </div>
              {showTopic && (
                <div className="mt-0.5 truncate text-[13px] leading-[18px] text-muted-foreground" title={topic}>{topic}</div>
              )}
            </div>

            <span className="flex flex-shrink-0 items-center gap-1.5">{pinnedMark}{status}</span>

            {!isSelecting && !isProcessing && (
              <button
                type="button"
                aria-label={`Archive ${sessionView.sessionName}`}
                title="Archive session"
                className="-mr-1 flex h-9 w-8 flex-shrink-0 items-center justify-center rounded-lg text-muted-foreground active:bg-accent"
                onClick={(event) => {
                  event.stopPropagation();
                  onArchiveSession(session.id);
                }}
              >
                <Archive className="h-4 w-4" />
              </button>
            )}

            {!isSelecting && (
              <button
                type="button"
                aria-label={`Session options for ${sessionView.sessionName}`}
                aria-haspopup="dialog"
                aria-expanded={isMobileOptionsOpen}
                className="flex h-9 w-8 flex-shrink-0 items-center justify-center rounded-lg text-muted-foreground active:bg-accent"
                onClick={(event) => {
                  event.stopPropagation();
                  setMobileOptionsOpen(true);
                }}
              >
                <MoreHorizontal className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>

        <Dialog open={isMobileOptionsOpen} onOpenChange={setMobileOptionsOpen}>
          <DialogContent
            aria-describedby="mobile-session-options-description"
            animationClassName="animate-bottom-sheet-content-show motion-reduce:animate-none"
            className="bottom-0 left-0 top-auto max-w-none translate-x-0 translate-y-0 rounded-b-none rounded-t-2xl border-x-0 border-b-0 px-4 pb-safe-area-inset-bottom pt-3"
          >
            <DialogTitle>Session options</DialogTitle>
            <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-muted-foreground/30" aria-hidden="true" />

            <div className="mb-4 flex items-center gap-3 px-1">
              <div className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-xl bg-muted">
                <LLMProviderLogo provider={session.__provider} className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <p className="truncate text-sm font-medium text-foreground" title={sessionView.sessionName}>
                  {sessionView.sessionName}
                </p>
                <p id="mobile-session-options-description" className="text-xs text-muted-foreground">
                  {providerLabel} session
                </p>
              </div>
            </div>

            {isEditing ? (
              <div className="mb-3 space-y-2">
                <label htmlFor={`mobile-session-rename-${session.id}`} className="block px-1 text-xs font-medium text-muted-foreground">
                  Session name
                </label>
                <input
                  id={`mobile-session-rename-${session.id}`}
                  type="text"
                  value={renameDraft}
                  onChange={(event) => onRenameDraftChange(event.target.value)}
                  onKeyDown={(event) => {
                    event.stopPropagation();
                    if (event.key === 'Enter') {
                      saveMobileRename();
                    }
                  }}
                  className="w-full rounded-xl border border-input bg-background px-3 py-3 text-foreground focus:border-ring focus:outline-none"
                  autoFocus
                  autoComplete="off"
                  // 16px keeps iOS Safari from zooming the viewport on focus.
                  style={{ fontSize: '16px' }}
                />
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={saveMobileRename}
                    className="flex min-h-12 flex-1 items-center justify-center gap-2 rounded-xl bg-primary px-4 py-3 text-sm font-medium text-primary-foreground transition-transform active:scale-95"
                  >
                    <Check className="h-5 w-5 flex-shrink-0" />
                    Save
                  </button>
                  <button
                    type="button"
                    onClick={onCancelEditingSession}
                    className="flex min-h-12 flex-1 items-center justify-center gap-2 rounded-xl border border-border bg-muted/35 px-4 py-3 text-sm font-medium text-foreground transition-colors active:bg-muted"
                  >
                    <X className="h-5 w-5 flex-shrink-0" />
                    Cancel
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-2">
                <button
                  type="button"
                  onClick={startMobileRename}
                  className="flex min-h-12 w-full items-center gap-3 rounded-xl border border-border bg-muted/35 px-4 py-3 text-left text-foreground transition-colors active:bg-muted"
                >
                  <Edit2 className="h-5 w-5 flex-shrink-0" />
                  <span className="text-sm font-medium">Rename session</span>
                </button>

                {pins && (
                  <button
                    type="button"
                    disabled={!pins.ready || pins.pendingSessionId !== null}
                    onClick={() => {
                      setMobileOptionsOpen(false);
                      void pins.setPinned(session.id, !isPinned);
                    }}
                    className="flex min-h-12 w-full items-center gap-3 rounded-xl border border-border bg-muted/35 px-4 py-3 text-left text-foreground transition-colors active:bg-muted disabled:opacity-50"
                  >
                    <Pin className="h-5 w-5 flex-shrink-0" />
                    <span className="text-sm font-medium">{isPinned ? t('pinned.unpin', 'Unpin session') : t('pinned.pin', 'Pin session')}</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={handleCopyAction}
                  disabled={isCopyPending}
                  className={cn(
                    'flex min-h-12 w-full items-center gap-3 rounded-xl border px-4 py-3 text-left transition-colors',
                    copyState === 'copied'
                      ? 'border-green-500/30 bg-green-500/10 text-green-700 dark:text-green-300'
                      : copyState === 'error'
                        ? 'border-red-500/30 bg-red-500/10 text-red-700 dark:text-red-300'
                        : 'border-border bg-muted/35 text-foreground active:bg-muted',
                  )}
                >
                  {isCopyPending ? (
                    <Loader2 className="h-5 w-5 flex-shrink-0 animate-spin" />
                  ) : (
                    <CopyStateIcon className="h-5 w-5 flex-shrink-0" />
                  )}
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium">{copyLabel}</span>
                    {copyState === 'error' && (
                      <span className="mt-0.5 block text-xs">Tap to try again.</span>
                    )}
                  </span>
                </button>

                {canFork && (
                  <button
                    type="button"
                    onClick={() => {
                      setMobileOptionsOpen(false);
                      onForkSession?.(session);
                    }}
                    className="flex min-h-12 w-full items-center gap-3 rounded-xl border border-border bg-muted/35 px-4 py-3 text-left text-foreground transition-colors active:bg-muted"
                  >
                    <GitBranch className="h-5 w-5 flex-shrink-0" />
                    <span>
                      <span className="block text-sm font-medium">Fork session</span>
                      <span className="mt-0.5 block text-xs text-muted-foreground">
                        Continue from a copy, leaving this one untouched.
                      </span>
                    </span>
                  </button>
                )}

                {!isProcessing && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setMobileOptionsOpen(false);
                        onArchiveSession(session.id);
                      }}
                      className="flex min-h-12 w-full items-center gap-3 rounded-xl border border-border bg-muted/35 px-4 py-3 text-left text-foreground transition-colors active:bg-muted"
                    >
                      <Archive className="h-5 w-5 flex-shrink-0" />
                      <span className="text-sm font-medium">Archive session</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setMobileOptionsOpen(false);
                        requestDeleteSession();
                      }}
                      className="flex min-h-12 w-full items-center gap-3 rounded-xl px-4 py-3 text-left text-red-600 transition-colors active:bg-red-500/10 dark:text-red-400"
                    >
                      <Trash2 className="h-5 w-5 flex-shrink-0" />
                      <span className="text-sm font-medium">Delete session</span>
                    </button>
                  </>
                )}
              </div>
            )}

            {!isEditing && (
              <button
                type="button"
                onClick={() => setMobileOptionsOpen(false)}
                className="mb-3 mt-2 min-h-11 w-full rounded-xl text-sm font-medium text-muted-foreground transition-colors active:bg-muted"
              >
                Cancel
              </button>
            )}
          </DialogContent>
        </Dialog>
      </div>
      )}

      {!isCompact && (
      <div>
        <a
          href={`/session/${session.id}`}
          draggable={!isSelecting && !isEditing}
          onDragStart={handleDragStart}
          role={isSelecting ? 'checkbox' : undefined}
          aria-checked={isSelecting ? isChecked : undefined}
          aria-disabled={isSelecting && !isSelectable ? true : undefined}
          className={cn(
            'flex w-full min-w-0 items-center gap-2 rounded-[10px] px-2.5 py-2 text-left transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
            isSelected || isChecked ? 'bg-accent' : 'hover:bg-accent/60',
          )}
          // Left-click keeps in-app navigation; Ctrl/Cmd/middle-click and the
          // native right-click menu use the href to open a new tab/window.
          // While selecting, every click ticks the row instead.
          onClick={(event) => {
            if (isSelecting) {
              event.preventDefault();
              if (isSelectable) {
                toggleSelected();
              }
              return;
            }
            if (event.altKey && !event.metaKey && !event.ctrlKey && !event.shiftKey) {
              // Alt+click: open beside the current chat instead of replacing it.
              event.preventDefault();
              requestSessionPlacement('beside');
              onSessionSelect(session, project.projectId);
              return;
            }
            if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
            event.preventDefault();
            if (event.detail > 1) return;
            onSessionSelect(session, project.projectId);
          }}
          onKeyDown={isSelecting ? handleSelectionKeyDown : undefined}
        >
          {selectionIcon}
          {providerMark}
          {!isSelecting && <AgentSessionIcon project={project} sessionId={session.id} />}
          {/* Hidden, not removed, while renaming so the row keeps its height under the field. */}
          <span className={cn('block min-w-0 flex-1', isEditing && 'invisible')}>
            <span
              className="block truncate text-[13.5px] font-medium leading-[18px] text-foreground"
              title={`${sessionView.sessionName} (double-click to rename)`}
              onDoubleClick={(event) => {
                if (isSelecting || isEditing || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                event.preventDefault();
                event.stopPropagation();
                onStartEditingSession(project.projectId, session.id, sessionView.sessionName);
              }}
            >
              {sessionView.sessionName}
            </span>
            {showTopic && (
              <span className="mt-0.5 block truncate text-[12.5px] leading-4 text-muted-foreground" title={topic}>{topic}</span>
            )}
          </span>
          <span
            className={cn(
              'flex flex-shrink-0 items-center justify-end gap-1.5',
              // The actions take this place on hover, and always where there is no hover.
              !isSelecting && 'group-focus-within:invisible group-focus-within:w-[108px] group-hover:invisible group-hover:w-[108px] [@media(hover:none)]:mr-[108px]',
              isEditing && 'invisible',
            )}
          >
            {pinnedMark}
            {status}
          </span>
        </a>

        {!isSelecting && (
          <SessionOptions
            className={cn(
              'absolute top-1/2 -translate-y-1/2',
              // The rename field takes the whole row.
              isEditing ? 'left-1.5 right-1.5 rounded-lg bg-background' : 'right-1',
            )}
            sessionId={session.id}
            sessionName={sessionView.sessionName}
            provider={session.__provider}
            projectId={project.projectId}
            isProcessing={isProcessing}
            isEditing={isEditing}
            renameDraft={renameDraft}
            onRenameDraftChange={onRenameDraftChange}
            onStartEditingSession={onStartEditingSession}
            onCancelEditingSession={onCancelEditingSession}
            onSaveEditingSession={onSaveEditingSession}
            onArchiveSession={onArchiveSession}
            onDeleteSession={onDeleteSession}
            onFork={onForkSession ? () => onForkSession(session) : undefined}
            onOpenBeside={() => {
              requestSessionPlacement('beside');
              onSessionSelect(session, project.projectId);
            }}
            t={t}
          />
        )}
      </div>
      )}
    </div>
  );
}

/**
 * Memoized: a websocket session delta re-renders the sidebar roughly every
 * 0.5-2s during a run, and a rename keystroke re-renders it per character.
 *
 * KvnProjectSessions hands every row but the one being renamed a constant
 * draft, and the session objects come from a per-project cache, so the compare
 * succeeds for the rest. See kvnSidebar.test.tsx.
 */
export default memo(KvnSessionRow);
