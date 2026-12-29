import '@xyflow/react/dist/style.css';

import {
  Background, Controls, Handle, MarkerType, Panel, Position, ReactFlow, useNodesState,
  type ReactFlowInstance,
  type Connection, type Edge, type Node, type NodeProps,
} from '@xyflow/react';
import { Bot, ChevronDown, Clock, Cog, FolderGit2, Hash, Loader2, Ticket, Wrench } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';

import type { Agent, AgentRepository, AgentsOverview, LinkCondition } from '@/modules/project-agents/api';
import { AgentStatus } from '@/modules/project-agents/AgentStatus';
import { JIRA_NODE, REPOSITORIES_NODE, SLACK_NODE, connectionEdges, placeNodes, sourceEdges, toolNodes } from '@/modules/project-agents/utils/mapLayout';
import { describeCron, relativeTime } from '@/modules/project-agents/utils/schedule';
import { useTheme } from '@/shared/context/ThemeContext';

type AgentNode = Node<{ agent: Agent }, 'agent'>;
type SourceNode = Node<{ label: string; detail: string; icon: 'slack' | 'jira'; canStart: boolean }, 'source'>;
type ToolNode = Node<{ label: string; repositories: AgentRepository[] }, 'tool'>;
type MapNode = AgentNode | SourceNode | ToolNode;

type AgentMapProps = {
  overview: AgentsOverview;
  /** The side panel is open; the map re-centres when this changes, since its width does. */
  isPanelOpen: boolean;
  selectedAgentId: string | null;
  selectedLink: { from: string; to: string } | null;
  onSelectAgent: (id: string | null) => void;
  onSelectLink: (link: { from: string; to: string } | null) => void;
  /** An arrow was drawn from an agent (or the Slack/Jira box) to an agent. */
  onConnect: (from: string, to: string) => void;
  onMove: (positions: AgentsOverview['layout']) => void;
};

const LINK_LABEL: Record<LinkCondition, string> = { handoff: 'hands off', success: 'when done', always: 'always' };
const HANDLE = '!h-3 !w-3 !border-2 !border-background !bg-primary';

/** Ends of the dashed lines. Not draggable: what an agent uses is set in its settings. */
function UsesHandle({ side, top = '75%' }: { side: 'left' | 'right'; top?: string }) {
  return (
    <Handle
      id={side === 'left' ? 'uses-in' : 'uses-out'}
      type={side === 'left' ? 'target' : 'source'}
      position={side === 'left' ? Position.Left : Position.Right}
      isConnectable={false}
      style={{ top }}
      className="!pointer-events-none !opacity-0"
    />
  );
}

function AgentCard({ data: { agent }, selected }: NodeProps<AgentNode>) {
  const schedules = agent.triggers.flatMap((trigger) => (trigger.type === 'schedule' ? [describeCron(trigger.cron)] : []));
  const attention = agent.lastRun && !agent.lastRun.acknowledged && (agent.lastRun.status === 'needs_you' || agent.lastRun.status === 'failed');
  const border = agent.running ? 'border-sky-500' : attention ? 'border-amber-500' : selected ? 'border-primary' : 'border-border';
  const Icon = agent.unit ? Cog : Bot;
  return (
    <div className={`w-64 rounded-xl border bg-card p-3 text-left shadow-sm ${border} ${selected ? 'ring-2 ring-primary/40' : ''} ${agent.enabled ? '' : 'border-dashed'}`}>
      {/* A systemd job keeps its own timer, so nothing can be linked into it. */}
      {!agent.unit && <Handle type="target" position={Position.Left} className={HANDLE} />}
      <div className={agent.enabled ? '' : 'opacity-60'}>
        <div className="flex items-center gap-2">
          {agent.running ? <Loader2 className="h-4 w-4 shrink-0 animate-spin text-sky-500" /> : <Icon className="h-4 w-4 shrink-0 text-primary" />}
          <span className="truncate text-sm font-semibold text-foreground">{agent.name}</span>
          {!agent.enabled && <span className="ml-auto shrink-0 text-[11px] text-muted-foreground">Paused</span>}
        </div>
        {agent.description && <p className="mt-1 line-clamp-2 text-xs leading-snug text-muted-foreground">{agent.description}</p>}
        {(schedules.length > 0 || agent.nextRunAt) && (
          <p className="mt-2 flex items-center gap-1 text-[11px] text-muted-foreground">
            <Clock className="h-3 w-3 shrink-0" />
            <span className="truncate">{[...schedules, agent.nextRunAt ? `next ${relativeTime(agent.nextRunAt)}` : ''].filter(Boolean).join(', ')}</span>
          </p>
        )}
        <div className="mt-2 flex items-center gap-2 text-[11px] text-muted-foreground">
          {agent.lastRun ? <><AgentStatus status={agent.lastRun.status} />{relativeTime(agent.lastRun.finishedAt ?? agent.lastRun.createdAt)}</> : 'Never ran'}
        </div>
      </div>
      <Handle type="source" position={Position.Right} className={HANDLE} />
      <UsesHandle side="left" />
      <UsesHandle side="right" />
    </div>
  );
}

function SourceCard({ data }: NodeProps<SourceNode>) {
  const Icon = data.icon === 'slack' ? Hash : Ticket;
  return (
    <div className="flex w-52 items-center gap-2 rounded-xl border border-border bg-muted/60 px-3 py-2.5">
      <Icon className="h-4 w-4 shrink-0 text-muted-foreground" />
      <div className="min-w-0">
        <div className="text-sm font-medium text-foreground">{data.label}</div>
        <div className="text-[11px] leading-snug text-muted-foreground">{data.detail}</div>
      </div>
      {data.canStart && <Handle type="source" position={Position.Right} className={HANDLE} />}
      <UsesHandle side="right" />
    </div>
  );
}

const REPOSITORY_STATE: Record<AgentRepository['state'], (checkedAt: number | null) => string> = {
  ok: (checkedAt) => `updated ${relativeTime(checkedAt ?? 0)}`,
  failed: (checkedAt) => `update failed ${relativeTime(checkedAt ?? 0)}`,
  never: () => 'never updated',
  missing: () => 'not on this server',
};

const hasProblem = ({ state }: AgentRepository) => state === 'failed' || state === 'missing';

function ToolCard({ id, data: { label, repositories } }: NodeProps<ToolNode>) {
  // Whether the list of repositories is unfolded.
  const [isOpen, setIsOpen] = useState(false);
  const problems = repositories.filter(hasProblem).length;
  const Icon = id === REPOSITORIES_NODE ? FolderGit2 : Wrench;
  return (
    <div className={`w-60 rounded-xl border bg-muted/60 px-3 py-2.5 ${problems > 0 ? 'border-red-500' : 'border-border'}`}>
      <div className="flex items-center gap-2">
        <Icon className="h-4 w-4 shrink-0 text-muted-foreground" />
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-medium text-foreground">{label}</div>
          {id === REPOSITORIES_NODE && (
            <div className={`text-[11px] leading-snug ${problems > 0 ? 'text-red-600 dark:text-red-400' : 'text-muted-foreground'}`}>
              {problems > 0 ? `${problems} of ${repositories.length} not up to date` : `${repositories.length} on this server`}
            </div>
          )}
        </div>
        {repositories.length > 0 && (
          <button type="button" aria-expanded={isOpen} aria-label={isOpen ? 'Hide the repositories' : 'Show the repositories'} onClick={() => setIsOpen(!isOpen)} className="nodrag rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground">
            <ChevronDown className={`h-4 w-4 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
          </button>
        )}
      </div>
      {isOpen && (
        <ul className="mt-2 space-y-1.5 border-t border-border pt-2">
          {repositories.map((repository) => (
            <li key={repository.path} title={repository.path}>
              <div className="truncate text-xs text-foreground">{repository.path === '.' ? 'This project' : repository.path.split('/').pop()}</div>
              <div className={`text-[11px] ${hasProblem(repository) ? 'text-red-600 dark:text-red-400' : 'text-muted-foreground'}`}>{REPOSITORY_STATE[repository.state](repository.checkedAt)}</div>
            </li>
          ))}
        </ul>
      )}
      {/* Fixed, so the line stays at the title when the list unfolds. */}
      <UsesHandle side="left" top="1.5rem" />
    </div>
  );
}

/** Below this the cards can't be read, so a wider map is panned instead of shrunk further. */
const READABLE_ZOOM = 0.75;
const FIT = { padding: '6%', minZoom: READABLE_ZOOM, maxZoom: 1 } as const;
const NODE_TYPES = { agent: AgentCard, source: SourceCard, tool: ToolCard };

function buildNodes({ agents, sources, layout, repositories }: AgentsOverview, selectedAgentId: string | null): MapNode[] {
  const positions = placeNodes(agents, sources, layout);
  const nodes: MapNode[] = agents.map((agent) => ({
    id: agent.id, type: 'agent', position: positions[agent.id], data: { agent }, selected: agent.id === selectedAgentId, deletable: false,
  }));
  if (positions[SLACK_NODE]) {
    nodes.push({ id: SLACK_NODE, type: 'source', position: positions[SLACK_NODE], data: { label: 'Slack', detail: sources.slack ? 'Messages that need you' : 'Used by your agents', icon: 'slack', canStart: sources.slack }, selectable: false, deletable: false });
  }
  if (positions[JIRA_NODE]) {
    nodes.push({ id: JIRA_NODE, type: 'source', position: positions[JIRA_NODE], data: { label: 'Jira', detail: sources.jiraStatuses ? 'Tasks assigned to you' : 'Used by your agents', icon: 'jira', canStart: Boolean(sources.jiraStatuses) }, selectable: false, deletable: false });
  }
  const usedRepositories = new Set(agents.flatMap((agent) => agent.uses.flatMap((connection) => connection.repositories)));
  for (const { id, name } of toolNodes(agents)) {
    nodes.push({
      id, type: 'tool', position: positions[id], selectable: false, deletable: false,
      data: { label: name, repositories: id === REPOSITORIES_NODE ? repositories.filter((repository) => usedRepositories.has(repository.path)) : [] },
    });
  }
  return nodes;
}

/** Rendered by AgentsPanel: agents as cards, what starts them on the left, solid arrows for what starts what, dashed lines for what each one uses. */
export function AgentMap({ overview, isPanelOpen, selectedAgentId, selectedLink, onSelectAgent, onSelectLink, onConnect, onMove }: AgentMapProps) {
  const { isDarkMode } = useTheme();
  // Held locally so a card follows the pointer while it is dragged; every refresh rebuilds it.
  const [nodes, setNodes, onNodesChange] = useNodesState<MapNode>(buildNodes(overview, selectedAgentId));
  const flow = useRef<ReactFlowInstance<MapNode, Edge> | null>(null);

  useEffect(() => {
    setNodes((current) => {
      const dragging = new Map(current.filter((node) => node.dragging).map((node) => [node.id, node]));
      const sizes = new Map(current.map((node) => [node.id, node.measured]));
      return buildNodes(overview, selectedAgentId).map((node) => dragging.get(node.id) ?? ({ ...node, measured: sizes.get(node.id) } as MapNode));
    });
  }, [overview, selectedAgentId, setNodes]);

  const cardCount = overview.agents.length + toolNodes(overview.agents).length;
  useEffect(() => {
    // After the new width and any new card have been measured.
    const timer = window.setTimeout(async () => {
      const instance = flow.current;
      if (!instance) return;
      await instance.fitView(FIT);
      const selected = selectedAgentId ? instance.getNode(selectedAgentId) : undefined;
      // The map may be wider than the view at that zoom: keep the selected card in sight.
      if (selected && instance.getZoom() <= READABLE_ZOOM) {
        const { width = 0, height = 0 } = selected.measured ?? {};
        await instance.setCenter(selected.position.x + width / 2, selected.position.y + height / 2, { zoom: READABLE_ZOOM });
      }
    }, 80);
    return () => window.clearTimeout(timer);
    // Only when the panel opens or closes: picking another card must not move the map.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [isPanelOpen, cardCount]);

  const edges = useMemo<Edge[]>(() => {
    const known = new Set(overview.agents.map((agent) => agent.id));
    const running = new Set(overview.agents.filter((agent) => agent.running).map((agent) => agent.id));
    const arrow = { type: MarkerType.ArrowClosed, width: 18, height: 18 };
    return [
      ...sourceEdges(overview.agents).map(({ from, to }) => ({
        id: `${from}>${to}`, source: from, target: to, markerEnd: arrow, animated: running.has(to), selectable: false, deletable: false,
      })),
      ...overview.agents.flatMap((agent) => agent.links.filter((link) => known.has(link.to)).map((link) => ({
        id: `${agent.id}>${link.to}`, source: agent.id, target: link.to, markerEnd: arrow, animated: running.has(link.to),
        label: LINK_LABEL[link.when], interactionWidth: 28, deletable: false,
        selected: selectedLink?.from === agent.id && selectedLink.to === link.to,
      }))),
      ...connectionEdges(overview.agents).map(({ agentId, node, reads, writes, label }) => {
        // Slack and Jira sit left of the agents, everything else right. The arrowhead follows the data.
        const isLeft = node.startsWith('source:');
        const intoAgent = reads ? arrow : undefined;
        const intoTool = writes ? arrow : undefined;
        return {
          id: `uses:${agentId}>${node}`, label, selectable: false, deletable: false,
          source: isLeft ? node : agentId, sourceHandle: 'uses-out', markerStart: isLeft ? intoTool : intoAgent,
          target: isLeft ? agentId : node, targetHandle: 'uses-in', markerEnd: isLeft ? intoAgent : intoTool,
          style: { strokeDasharray: '5 5' },
        };
      }),
    ];
  }, [overview.agents, selectedLink]);

  return (
    <ReactFlow
      nodes={nodes}
      edges={edges}
      nodeTypes={NODE_TYPES}
      onNodesChange={onNodesChange}
      onNodeClick={(_, node) => { if (node.type === 'agent') onSelectAgent(node.id); }}
      onEdgeClick={(_, edge) => { if (!edge.source.startsWith('source:') && !edge.id.startsWith('uses:')) onSelectLink({ from: edge.source, to: edge.target }); }}
      onPaneClick={() => { onSelectAgent(null); onSelectLink(null); }}
      onConnect={({ source, target }: Connection) => { if (source && target && source !== target) onConnect(source, target); }}
      onNodeDragStop={(_, node) => onMove({ [node.id]: node.position })}
      forceColorMode={isDarkMode ? 'dark' : 'light'}
      connectionRadius={40}
      minZoom={0.3}
      maxZoom={1.5}
      fitView
      fitViewOptions={FIT}
      onInit={(instance) => { flow.current = instance; }}
      style={{ background: 'transparent' }}
    >
      <Background gap={20} />
      <Controls showInteractive={false} />
      {overview.agents.some((agent) => agent.uses.length > 0) && (
        <Panel position="top-left" className="flex gap-3 rounded-lg border border-border bg-background/90 px-2.5 py-1.5 text-[11px] text-muted-foreground">
          <span className="flex items-center gap-1.5"><span className="w-5 border-t-2 border-muted-foreground" />Starts</span>
          <span className="flex items-center gap-1.5"><span className="w-5 border-t-2 border-dashed border-muted-foreground" />Uses</span>
        </Panel>
      )}
    </ReactFlow>
  );
}
