import { describe, expect, it } from 'vitest';

import type { Agent, AgentConnection } from '@/modules/project-agents/api';
import { JIRA_NODE, REPOSITORIES_NODE, SLACK_NODE, connectionEdges, placeNodes, sourceEdges, toolNodes } from '@/modules/project-agents/utils/mapLayout';
import { describeCron, parseCron, relativeTime, toCron } from '@/modules/project-agents/utils/schedule';

const agent = (id: string, links: string[] = [], triggers: Agent['triggers'] = [], uses: AgentConnection[] = []) => ({
  id, triggers, uses, links: links.map((to) => ({ to, when: 'handoff' })),
}) as unknown as Agent;

const sources = { slack: true, jiraStatuses: ['To Do'] };

describe('agent map layout', () => {
  it('puts each agent to the right of the ones that start it', () => {
    const at = placeNodes([agent('c'), agent('b', ['c']), agent('a', ['b', 'c'])], sources, {});
    expect(at[SLACK_NODE].x).toBeLessThan(at.a.x);
    expect(at.a.x).toBeLessThan(at.b.x);
    expect(at.b.x).toBeLessThan(at.c.x);
  });

  it('copes with agents that link to each other, and with a link to a deleted agent', () => {
    const at = placeNodes([agent('a', ['b', 'gone']), agent('b', ['a'])], sources, {});
    expect(Object.keys(at).sort()).toEqual(['a', 'b', JIRA_NODE, SLACK_NODE].sort());
  });

  it('keeps dragged positions', () => {
    expect(placeNodes([agent('a')], sources, { a: { x: 7, y: 9 } }).a).toEqual({ x: 7, y: 9 });
  });

  it('draws an arrow from Slack and Jira to the agents they start', () => {
    expect(sourceEdges([agent('a', [], [{ type: 'slack', contains: [], channels: [] }]), agent('b', [], [{ type: 'jira', statuses: [] }])]))
      .toEqual([{ from: SLACK_NODE, to: 'a' }, { from: JIRA_NODE, to: 'b' }]);
  });
});

describe('what agents use', () => {
  const managebook = agent('managebook', [], [], [
    { name: 'Repositories', access: 'reads', via: 'local-repository', bySessions: false, repositories: ['api'] },
    { name: 'Jira', access: 'reads', via: 'cloud-mcp', bySessions: false, repositories: [] },
    { name: 'ManageBook', access: 'writes', via: 'local-script', bySessions: false, repositories: [] },
  ]);

  it('reuses the Jira box and puts the other tools right of every agent', () => {
    const at = placeNodes([managebook, agent('b', ['c']), agent('c')], { slack: false, jiraStatuses: null }, {});
    expect(at[JIRA_NODE].x).toBeLessThan(at.managebook.x);
    expect(at['tool:managebook'].x).toBeGreaterThan(at.c.x);
    expect(at[REPOSITORIES_NODE].y).toBeGreaterThan(at['tool:managebook'].y);
    expect(at[SLACK_NODE]).toBeUndefined();
  });

  it('says how each one is reached, once per box', () => {
    expect(connectionEdges([managebook]).map(({ node, reads, writes, label }) => [node, reads, writes, label])).toEqual([
      [REPOSITORIES_NODE, true, false, 'reads, local repository'],
      [JIRA_NODE, true, false, 'reads, cloud MCP'],
      ['tool:managebook', false, true, 'writes, local script'],
    ]);
    const twice = agent('a', [], [], [{ name: 'Slack', access: 'reads', via: 'cloud-mcp', bySessions: false, repositories: [] }, { name: 'slack', access: 'writes', via: 'local-script', bySessions: false, repositories: [] }]);
    expect(connectionEdges([twice])).toEqual([{ agentId: 'a', node: SLACK_NODE, reads: true, writes: true, label: 'reads, cloud MCP / writes, local script' }]);
  });

  it('says when its sessions use it rather than the agent', () => {
    const triage = agent('t', [], [], [{ name: 'GolfN database', access: 'reads', via: 'local-mcp', bySessions: true, repositories: [] }]);
    expect(connectionEdges([triage])[0].label).toBe('its sessions read, local MCP');
  });

  it('draws one box for a tool two agents share', () => {
    expect(toolNodes([managebook, { ...managebook, id: 'other' }]).map((tool) => tool.name)).toEqual(['ManageBook', 'Repositories']);
  });
});

describe('schedules', () => {
  it.each([
    ['*/15 * * * *', 'Every 15 min'], ['0 * * * *', 'Every hour'], ['30 23 * * *', 'Every day at 23:30'],
    ['0 9 * * 1-5', 'Weekdays at 09:00'], ['5 8 * * 1', 'Mondays at 08:05'], ['0 9 1 * *', 'Cron 0 9 1 * *'],
  ])('%s reads as "%s" and survives the form', (cron, label) => {
    expect(describeCron(cron)).toBe(label);
    expect(toCron(parseCron(cron))).toBe(cron);
  });

  it('says how long ago or until', () => {
    expect(relativeTime(3 * 3_600_000, 0)).toBe('in 3h');
    expect(relativeTime(0, 120_000)).toBe('2m ago');
  });
});
