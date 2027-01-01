import assert from 'node:assert/strict';

import { fireEvent, render, screen } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { test, vi } from 'vitest';

import type { Project, SessionWithProvider, SidebarSessionSelection } from '@/shared/types';
import type KvnProjectItemType from '@/modules/sidebar/KvnProjectItem';

/** What Kvn's own project rows must keep offering, now that it moved into menus. */

const rowRenders: string[] = [];

vi.mock('@/shared/hooks/useProviderCapabilities', () => ({ useSessionForkingProviders: () => new Set() }));
vi.mock('@/modules/sidebar/hooks/useCompactSidebar', () => ({ useCompactSidebar: () => false }));
vi.mock('@/modules/work', () => ({ WorkShortcut: () => null }));
vi.mock('@/modules/project-agents', () => ({ AgentsShortcut: () => null, AgentSessionIcon: () => null }));
vi.mock('@/modules/sidebar/SessionOptions', () => ({
  default: ({ sessionId }: { sessionId: string }) => {
    rowRenders.push(sessionId);
    return null;
  },
}));

const { default: KvnProjectItem } = await import('@/modules/sidebar/KvnProjectItem');

const session = (id: string): SessionWithProvider =>
  ({ id, summary: `Title ${id}`, lastActivity: '2027-01-01T09:00:00Z', __provider: 'claude' }) as unknown as SessionWithProvider;
const PROJECT = {
  projectId: 'p1', path: '/repo', fullPath: '/repo', displayName: 'Repo', isStarred: false, sessions: [],
  sessionMeta: { hasMore: false, total: 2 },
} as unknown as Project;
const noop = () => undefined;
const NONE: ReadonlySet<string> = new Set<string>();

const BASE: ComponentProps<typeof KvnProjectItemType> = {
  project: PROJECT, selectedProject: PROJECT, selectedSession: null, isExpanded: true, isDeleting: false,
  isStarred: false, isEditing: false, renameDraft: '', sessions: [session('a'), session('b')],
  initialSessionsLoaded: true, isLoadingMoreSessions: false, currentTime: new Date('2027-01-01T10:00:00Z'),
  sessionRenameId: null, sessionRenameDraft: '', tasksEnabled: false, mcpServerStatus: null,
  onRenameDraftChange: noop, onToggleProject: noop, onProjectSelect: noop, onToggleStarProject: noop,
  onStartEditingProject: noop, onCancelEditingProject: noop, onSaveProjectName: noop, onDeleteProject: noop,
  onSessionSelect: noop, onArchiveSession: noop, onDeleteSession: noop, onLoadMoreSessions: noop,
  activeSessions: NONE, backgroundSessionIds: NONE, attentionSessionIds: NONE, onNewSession: noop,
  onStartEditingSession: noop, onCancelEditingSession: noop, onSaveEditingSession: noop,
  selectedSessionIds: null, onSetSessionSelection: noop, onToggleSessionSelected: noop,
  onCancelSessionSelection: noop, onDeleteSelectedSessions: noop,
  t: ((key: string) => key) as ComponentProps<typeof KvnProjectItemType>['t'],
};

const openMenu = () => fireEvent.click(screen.getByRole('button', { name: 'Options for Repo' }));

test('the project menu keeps rename, favourite, select and delete', () => {
  const calls = { rename: vi.fn(), star: vi.fn(), select: vi.fn(), remove: vi.fn() };
  render(
    <KvnProjectItem
      {...BASE}
      onStartEditingProject={calls.rename}
      onToggleStarProject={calls.star}
      onSetSessionSelection={calls.select}
      onDeleteProject={calls.remove}
    />,
  );
  for (const label of ['tooltips.renameProject', 'tooltips.addToFavorites', 'Select sessions to delete', 'tooltips.deleteProject']) {
    openMenu();
    fireEvent.click(screen.getByText(label));
  }
  assert.deepEqual(calls.rename.mock.calls, [[PROJECT]]);
  assert.deepEqual(calls.star.mock.calls, [['p1']]);
  const selection = calls.select.mock.calls[0][0] as SidebarSessionSelection;
  assert.equal(selection.projectId, 'p1');
  assert.equal(selection.sessionIds.size, 0, 'selecting starts with nothing ticked');
  assert.deepEqual(calls.remove.mock.calls, [[PROJECT]]);
});

test('selecting is not offered while every session is running', () => {
  render(<KvnProjectItem {...BASE} activeSessions={new Set(['a', 'b'])} />);
  openMenu();
  assert.equal(screen.queryByText('Select sessions to delete'), null);
});

test('the plus starts a session in its own project', () => {
  const start = vi.fn();
  render(<KvnProjectItem {...BASE} onNewSession={start} />);
  fireEvent.click(screen.getByRole('button', { name: 'sessions.newSession: Repo' }));
  assert.deepEqual(start.mock.calls, [[PROJECT]]);
});

test('renaming one session does not render the other rows again', () => {
  const { rerender } = render(<KvnProjectItem {...BASE} sessionRenameId="a" sessionRenameDraft="N" />);
  rowRenders.length = 0;
  rerender(<KvnProjectItem {...BASE} sessionRenameId="a" sessionRenameDraft="Ne" />);
  assert.deepEqual([...new Set(rowRenders)], ['a']);
});
