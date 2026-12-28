import { describe, expect, it } from 'vitest';

import type { Agent } from '@/modules/project-agents/api';
import { JIRA_NODE, SLACK_NODE, placeNodes, sourceEdges } from '@/modules/project-agents/utils/mapLayout';
import { describeCron, parseCron, relativeTime, toCron } from '@/modules/project-agents/utils/schedule';

const agent = (id: string, links: string[] = [], triggers: Agent['triggers'] = []) => ({
  id, triggers, links: links.map((to) => ({ to, when: 'handoff' })),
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
