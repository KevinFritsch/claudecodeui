import React, { Suspense, useCallback, useEffect, useRef, type Dispatch, type SetStateAction, useState } from 'react';

import { ChatInterface } from '@/modules/chat';
import { FileTree } from '@/modules/file-tree';
import { StandaloneShell } from '@/modules/standalone-shell';
import { GitPanel } from '@/modules/git-panel';
import { PluginTabContent } from '@/modules/plugins';
import { BrowserUsePanel, useBrowserUseEnabled } from '@/modules/browser-use';
import { usePaletteOpsRegister } from '@/modules/command-palette';
import { TaskMasterPanel, useTaskMasterProjectSync, useTasksSettings } from '@/modules/task-master';
import { AgentsPanel, useAgentsSummary } from '@/modules/project-agents';
import { SessionsOverview } from '@/modules/session-overview';
import { SessionWorkLinks, WorkPanel, useWorkBadge, useWorkConfig } from '@/modules/work';
import type { AppTab, DirectoryRevealRequest, Project, ProjectSession, ResolvedSplitPane, SessionEstablishedContext, SessionNavigationOptions, SettingsMainTab, SplitPaneTab } from '@/shared/types';
import { cn } from '@/shared/utils';
import { useUiPreferences } from '@/shared/context/UiPreferencesContext';
import { useFileOpenResolver } from '@/modules/project-workspace/hooks/useFileOpenResolver';
import { EditorSidebar, useEditorSidebar } from '@/modules/code-editor';
import WorkspaceHeader from '@/modules/project-workspace/WorkspaceHeader';
import WorkspaceTitle from '@/modules/project-workspace/WorkspaceTitle';
import WorkspaceStateView from '@/modules/project-workspace/WorkspaceStateView';
import WorkspaceErrorBoundary from '@/modules/project-workspace/WorkspaceErrorBoundary';
import WorkspaceSplitView from '@/modules/project-workspace/WorkspaceSplitView';
import WorkspaceProjectTabs from '@/modules/project-workspace/WorkspaceProjectTabs';
import { useSplitLayout } from '@/modules/project-workspace/hooks/useSplitLayout';
import { useProjectCommandState, useProjectSidebarState } from '@/modules/project-workspace/context/ProjectsStateContext';
import { useBackgroundSessionIdSet, useBusySessionIdSet } from '@/shared/context/SessionProtectionContext';

const SPLIT_PANE_TABS = new Set<AppTab>(['chat', 'shell', 'files', 'git']);
const isSplitPaneTab = (tab: AppTab): tab is SplitPaneTab => SPLIT_PANE_TABS.has(tab);

type WorkspaceMainProps = {
  selectedProject: Project | null;
  selectedSession: ProjectSession | null;
  /** The session id the route names, so the composer never mistakes "not resolved yet" for "brand-new chat". */
  routeSessionId?: string | null;
  activeTab: AppTab;
  setActiveTab: Dispatch<SetStateAction<AppTab>>;
  ws: WebSocket | null;
  sendMessage: (message: unknown) => void;
  isMobile: boolean;
  onMenuClick: () => void;
  isLoading: boolean;
  onNavigateToSession: (targetSessionId: string, options?: SessionNavigationOptions) => void;
  /** Opens a blank new session in a project — used by the chat to take a quote into one. */
  onNewSession: (project: Project) => void;
  onSessionEstablished: (sessionId: string, context: SessionEstablishedContext) => void;
  onShowSettings: (tab?: SettingsMainTab) => void;
  externalMessageUpdate: number;
  newSessionTrigger: number;
  /** Switches the app to another project — used by the git panel's Worktrees view. */
  onProjectSelect: (project: Project) => void;
  /** Silently re-syncs the sidebar project list after worktree projects change. */
  onProjectsRefresh: () => void;
  /** Persists a new title for a session; resolves false when the backend refuses it. Used by the header's inline rename. */
  onRenameSession: (sessionId: string, summary: string) => Promise<boolean>;
};

/** Rendered by ProjectMainRegion to show the selected project's active tab: chat, files, shell, git, tasks, browser or a plugin. */
function WorkspaceMain({
  selectedProject,
  selectedSession,
  routeSessionId = null,
  activeTab,
  setActiveTab,
  ws,
  sendMessage,
  isMobile,
  onMenuClick,
  isLoading,
  onNavigateToSession,
  onNewSession,
  onSessionEstablished,
  onShowSettings,
  externalMessageUpdate,
  newSessionTrigger,
  onProjectSelect,
  onProjectsRefresh,
  onRenameSession,
}: WorkspaceMainProps) {
  const preferences = useUiPreferences();
  const { showRawParameters, showThinking, sendByCtrlEnter } = preferences;

  const { tasksEnabled, isTaskMasterInstalled } = useTasksSettings();
  const browserUseEnabled = useBrowserUseEnabled();

  useTaskMasterProjectSync(selectedProject);
  // The folder an in-chat `path/` reference asked to reveal. Held as an object
  // so that re-clicking the same folder is a new request the tree acts on.
  const [revealDirectory, setRevealDirectory] = useState<DirectoryRevealRequest | null>(null);

  const shouldShowTasksTab = Boolean(tasksEnabled && isTaskMasterInstalled);
  const shouldShowBrowserTab = browserUseEnabled;
  const { handleNewSession } = useProjectCommandState();
  const busySessionIds = useBusySessionIdSet();
  const backgroundSessionIds = useBackgroundSessionIdSet();
  const { attentionSessionIds, projects } = useProjectSidebarState().sidebarSharedProps;
  const { config: workConfig, isLoaded: isWorkConfigLoaded } = useWorkConfig(selectedProject?.fullPath || selectedProject?.path);
  const shouldShowWorkTab = Boolean(workConfig);
  const workBadge = useWorkBadge(selectedProject?.fullPath || selectedProject?.path, shouldShowWorkTab, activeTab === 'work');
  const agentsBadge = useAgentsSummary().projects[selectedProject?.fullPath || selectedProject?.path || '']?.attention ?? 0;

  const {
    editingFile,
    editorWidth,
    editorExpanded,
    hasManualWidth,
    resizeHandleRef,
    handleFileOpen,
    handleCloseEditor,
    handleToggleEditorExpand,
    handleResizeStart,
    handleUnsavedChangesChange,
  } = useEditorSidebar({
    selectedProject,
    isMobile,
  });

  // Resolves bare/partial file references (e.g. links inside chat messages) to
  // real project files before opening them in the in-app editor.
  const resolvedFileOpen = useFileOpenResolver(selectedProject, handleFileOpen);

  useEffect(() => {
    if (!shouldShowTasksTab && activeTab === 'tasks') {
      setActiveTab('chat');
    }
  }, [shouldShowTasksTab, activeTab, setActiveTab]);

  useEffect(() => {
    if (!shouldShowBrowserTab && activeTab === 'browser') {
      setActiveTab('chat');
    }
  }, [shouldShowBrowserTab, activeTab, setActiveTab]);

  // Leave the Work tab when the project has no Work config, once that is known
  // (so a restored "work" tab survives the config request).
  useEffect(() => {
    if (activeTab === 'work' && isWorkConfigLoaded && !shouldShowWorkTab) {
      setActiveTab('chat');
    }
  }, [activeTab, isWorkConfigLoaded, shouldShowWorkTab, setActiveTab]);

  // Stable so React.memo(ChatInterface) can bail out: an inline arrow here made
  // every WorkspaceMain render re-render the whole chat tree, including during
  // an editor-divider drag.
  const showAllTasks = useCallback(() => {
    setActiveTab('tasks');
  }, [setActiveTab]);

  const openFile = useCallback((filePath: string) => {
    if (handleFileOpen(filePath)) {
      setActiveTab('files');
    }
  }, [handleFileOpen, setActiveTab]);

  // Opens the editor side panel in place, keeping the current tab (e.g. chat).
  const openFileInEditor = useCallback((filePath: string, line?: number | null) => {
    resolvedFileOpen(filePath, undefined, line);
  }, [resolvedFileOpen]);

  // Directories cannot be read as text: reveal them in the file tree instead.
  const openDirectory = useCallback((directoryPath: string) => {
    setActiveTab('files');
    setRevealDirectory({ path: directoryPath });
  }, [setActiveTab]);

  const openEmptyProject = useCallback((projectId: string) => {
    const project = projects.find((candidate) => candidate.projectId === projectId);
    if (project) handleNewSession(project);
  }, [handleNewSession, projects]);

  const splitLayout = useSplitLayout({
    selectedProject,
    selectedSession,
    newSessionTrigger,
    onNavigateToSession,
    onOpenEmptyProject: openEmptyProject,
    isMobile,
  });

  // Chat, Shell, Files and Source Control belong to each split pane; the
  // header's tabs drive the focused pane. Tasks, Browser and plugins stay
  // workspace-wide and replace the split view while open.
  const isPaneTabActive = isSplitPaneTab(activeTab);
  const { setPaneTab } = splitLayout;
  const focusedPane = splitLayout.panes.find((pane) => pane.isFocused) ?? null;
  const focusedPaneId = focusedPane?.paneId ?? null;
  const focusedPaneTab = focusedPane?.tab ?? 'chat';
  const focusedPaneIdRef = useRef(focusedPaneId);
  focusedPaneIdRef.current = focusedPaneId;
  const activeTabRef = useRef(activeTab);
  activeTabRef.current = activeTab;

  // Header tab clicks and programmatic switches (open file → Files) land on the focused pane.
  useEffect(() => {
    if (isSplitPaneTab(activeTab) && focusedPaneIdRef.current) {
      setPaneTab(focusedPaneIdRef.current, activeTab);
    }
  }, [activeTab, setPaneTab]);

  // A pane's own tab bar, or moving focus to a pane on another tab, updates
  // the header. Skipped on mount so a restored header tab wins over the pane's.
  const hasSyncedPaneTabRef = useRef(false);
  useEffect(() => {
    if (!hasSyncedPaneTabRef.current) {
      hasSyncedPaneTabRef.current = true;
      return;
    }
    if (isSplitPaneTab(activeTabRef.current) && activeTabRef.current !== focusedPaneTab) {
      setActiveTab(focusedPaneTab);
    }
  }, [focusedPaneId, focusedPaneTab, setActiveTab]);

  const renderPane = useCallback((pane: ResolvedSplitPane) => {
    const isPaneVisible = isPaneTabActive;
    return (
      <>
        <div className={`h-full ${pane.tab === 'chat' ? 'block' : 'hidden'}`}>
          <WorkspaceErrorBoundary showDetails>
            <ChatInterface
              isActive={isPaneVisible && pane.tab === 'chat'}
              isFocusedPane={pane.isFocused}
              selectedProject={pane.project}
              selectedSession={pane.session}
              // The route names the focused pane's session; other panes already hold theirs.
              routeSessionId={pane.isFocused ? routeSessionId : pane.session?.id ?? null}
              ws={ws}
              sendMessage={sendMessage}
              onFileOpen={handleFileOpen}
              onNavigateToSession={onNavigateToSession}
              onStartNewSession={onNewSession}
              onSessionEstablished={onSessionEstablished}
              onShowSettings={onShowSettings}
              showRawParameters={showRawParameters}
              showThinking={showThinking}
              sendByCtrlEnter={sendByCtrlEnter}
              externalMessageUpdate={externalMessageUpdate}
              newSessionTrigger={pane.newSessionTrigger}
              onShowAllTasks={tasksEnabled ? showAllTasks : null}
            />
          </WorkspaceErrorBoundary>
        </div>

        {pane.project && pane.tab === 'shell' && (
          <div className="h-full w-full overflow-hidden">
            <StandaloneShell
              project={pane.project}
              session={pane.session}
              showHeader={false}
              isActive={isPaneVisible}
            />
          </div>
        )}

        {pane.project && pane.tab === 'files' && (
          <div className="h-full overflow-hidden">
            <FileTree
              selectedProject={pane.project}
              onFileOpen={handleFileOpen}
              revealDirectory={pane.isFocused ? revealDirectory : null}
            />
          </div>
        )}

        {pane.project && pane.tab === 'git' && (
          <div className="h-full overflow-hidden">
            <GitPanel
              selectedProject={pane.project}
              isMobile={isMobile}
              onFileOpen={handleFileOpen}
              onProjectSelect={onProjectSelect}
              onProjectsRefresh={onProjectsRefresh}
              sessionId={pane.session?.id ?? null}
            />
          </div>
        )}
      </>
    );
  }, [
    externalMessageUpdate,
    handleFileOpen,
    isMobile,
    isPaneTabActive,
    onNavigateToSession,
    onNewSession,
    onProjectSelect,
    onProjectsRefresh,
    onSessionEstablished,
    onShowSettings,
    revealDirectory,
    routeSessionId,
    sendByCtrlEnter,
    sendMessage,
    showAllTasks,
    showRawParameters,
    showThinking,
    tasksEnabled,
    ws,
  ]);

  // The session bar's title, renamable in place by double-click like the old header title.
  const renderPaneTitle = useCallback((pane: ResolvedSplitPane) => (
    pane.project ? (
      <WorkspaceTitle
        compact
        activeTab="chat"
        selectedProject={pane.project}
        selectedSession={pane.session}
        shouldShowTasksTab={false}
        onRenameSession={onRenameSession}
      />
    ) : null
  ), [onRenameSession]);

  // Work items (Jira, PR, to-do, Slack) attached to the pane's session; only for projects with a Work setup.
  const renderPaneExtras = useCallback((pane: ResolvedSplitPane, isSplit: boolean) => (
    pane.session && pane.project ? (
      <SessionWorkLinks
        projectPath={pane.project.fullPath || pane.project.path || ''}
        sessionId={pane.session.id}
        compact={isSplit || isMobile}
      />
    ) : null
  ), [isMobile]);

  const getPaneStatus = useCallback((pane: ResolvedSplitPane) => {
    const id = pane.session?.id;
    if (!id) return null;
    if (backgroundSessionIds.has(id)) return 'background';
    if (busySessionIds.has(id)) return 'running';
    return attentionSessionIds.has(id) ? 'attention' : null;
  }, [attentionSessionIds, backgroundSessionIds, busySessionIds]);

  const handlePaneTabChange = useCallback((paneId: string, tab: SplitPaneTab) => {
    setPaneTab(paneId, tab);
  }, [setPaneTab]);

  // Stable arguments keep usePaletteOpsRegister's effect from tearing down and
  // rewriting the whole palette registry on every render.
  usePaletteOpsRegister({ openFile, openFileInEditor, openDirectory });

  if (isLoading) {
    return <WorkspaceStateView mode="loading" isMobile={isMobile} onMenuClick={onMenuClick} />;
  }

  if (!selectedProject) {
    return <WorkspaceStateView mode="empty" isMobile={isMobile} onMenuClick={onMenuClick} />;
  }

  return (
    <div className="flex h-full flex-col">
      {/* Kvn: one bar (open projects, the project's views, the chat layout), then
          floating cards: a card per session, or one card for any other view. */}
      <WorkspaceHeader
        projectTabs={(
          <WorkspaceProjectTabs
            tabs={splitLayout.tabs}
            onSelect={splitLayout.selectTab}
            onClose={splitLayout.closeTab}
          />
        )}
        activeTab={isPaneTabActive ? focusedPaneTab : activeTab}
        setActiveTab={setActiveTab}
        selectedProject={selectedProject}
        selectedSession={selectedSession}
        shouldShowTasksTab={shouldShowTasksTab}
        shouldShowBrowserTab={shouldShowBrowserTab}
        sessionsTab={focusedPaneTab}
        shouldShowWorkTab={shouldShowWorkTab}
        workBadge={workBadge}
        agentsBadge={agentsBadge}
        isMobile={isMobile}
        onMenuClick={onMenuClick}
        onRenameSession={onRenameSession}
        splitLayout={splitLayout.layout}
        onSplitLayoutChange={splitLayout.setLayout}
        showSplitLayoutControls={isPaneTabActive}
      />

      <div className="flex min-h-0 flex-1 overflow-hidden md:pb-3 md:pl-1 md:pr-3">
        <div className={cn(
          'flex min-h-0 min-w-[200px] flex-1 flex-col overflow-hidden',
          editorExpanded && 'hidden',
          !isPaneTabActive && 'kvn-panel rounded-t-[18px] border-t border-border md:rounded-[18px] md:border',
        )}>
          <WorkspaceSplitView
            panes={splitLayout.panes}
            isVisible={isPaneTabActive}
            getPaneStatus={getPaneStatus}
            onFocusPane={splitLayout.focusPane}
            onClosePane={splitLayout.closePane}
            onDropSession={splitLayout.dropSession}
            onPaneTabChange={handlePaneTabChange}
            renderPane={renderPane}
            renderPaneTitle={renderPaneTitle}
            renderPaneExtras={renderPaneExtras}
          />

          {shouldShowTasksTab && <TaskMasterPanel isVisible={activeTab === 'tasks'} />}

          {activeTab === 'overview' && (
            <div className="h-full min-w-0 overflow-hidden">
              <SessionsOverview
                key={selectedProject?.projectId ?? 'none'}
                project={selectedProject}
                isVisible={activeTab === 'overview'}
                busySessionIds={busySessionIds}
                backgroundSessionIds={backgroundSessionIds}
                attentionSessionIds={attentionSessionIds}
                onOpenSession={(sessionId) => {
                  setActiveTab('chat');
                  onNavigateToSession(sessionId);
                }}
                onStartNewSession={() => handleNewSession(selectedProject)}
              />
            </div>
          )}

          {workConfig && activeTab === 'work' && (
            <div className="h-full overflow-hidden">
              <WorkPanel
                project={selectedProject}
                config={workConfig}
                isVisible={activeTab === 'work'}
                onOpenSession={(sessionId) => {
                  setActiveTab('chat');
                  onNavigateToSession(sessionId);
                }}
                onStartNewSession={() => handleNewSession(selectedProject)}
              />
            </div>
          )}

          {activeTab === 'agents' && (
            <div className="h-full overflow-hidden">
              <Suspense fallback={null}>
                <AgentsPanel
                  key={selectedProject.projectId}
                  projectPath={selectedProject.fullPath || selectedProject.path || ''}
                  onOpenSession={(sessionId) => {
                    setActiveTab('chat');
                    onNavigateToSession(sessionId);
                  }}
                />
              </Suspense>
            </div>
          )}

          {shouldShowBrowserTab && activeTab === 'browser' && (
            <div className="h-full overflow-hidden">
              <BrowserUsePanel isVisible={activeTab === 'browser'} onShowSettings={onShowSettings} />
            </div>
          )}

          {activeTab.startsWith('plugin:') && (
            <div className="h-full overflow-hidden">
              <PluginTabContent
                pluginName={activeTab.replace('plugin:', '')}
                selectedProject={selectedProject}
                selectedSession={selectedSession}
              />
            </div>
          )}
        </div>

        <EditorSidebar
          editingFile={editingFile}
          isMobile={isMobile}
          editorExpanded={editorExpanded}
          editorWidth={editorWidth}
          hasManualWidth={hasManualWidth}
          resizeHandleRef={resizeHandleRef}
          onResizeStart={handleResizeStart}
          onCloseEditor={handleCloseEditor}
          onToggleEditorExpand={handleToggleEditorExpand}
          onUnsavedChangesChange={handleUnsavedChangesChange}
          projectPath={selectedProject.path}
          // Only a lone Files pane hands the width to the editor; in a split the other panes keep theirs.
          fillSpace={isPaneTabActive && focusedPaneTab === 'files' && splitLayout.panes.length === 1}
        />
      </div>
    </div>
  );
}

export default React.memo(WorkspaceMain);
