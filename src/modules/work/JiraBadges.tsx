// Kvn: Jira status and sprint badges, shared by the Work panel and the session bar's quick actions.
import { ChevronDown, ChevronUp, ChevronsDown, ChevronsUp, Equal, Flame } from 'lucide-react';

import { cn } from '@/shared/utils';
import type { JiraTask } from '@/modules/work/api';

export const STATUS_STYLES: Record<string, string> = {
  'in progress': 'bg-blue-500/10 text-blue-600 dark:text-blue-400',
  'change requested': 'bg-amber-500/15 text-amber-700 dark:text-amber-400',
  'to do': 'bg-muted text-muted-foreground',
  'pull request': 'bg-violet-500/10 text-violet-600 dark:text-violet-400',
  'pending information': 'bg-muted text-muted-foreground',
  qa: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400',
  'qa app': 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400',
  done: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400',
};

export function StatusBadge({ status }: { status: string }) {
  return (
    <span className={cn('inline-flex shrink-0 items-center rounded px-1.5 py-px text-[10px] font-medium uppercase tracking-wide', STATUS_STYLES[status.toLowerCase()] ?? 'bg-muted text-muted-foreground')}>
      {status}
    </span>
  );
}

/** "GOL Sprint 87" → "Sprint 87": the project prefix is noise inside the project's own dashboard. */
function shortSprintName(name: string): string {
  const match = name.match(/sprint\s*\d+/i);
  return match ? match[0].replace(/^sprint/i, 'Sprint') : name;
}

export function SprintBadge({ task }: { task: JiraTask }) {
  if (!task.sprint) {
    return (
      <span className="inline-flex shrink-0 items-center rounded border border-dashed border-muted-foreground/40 px-1.5 py-px text-[10px] font-medium text-muted-foreground" title="Not in a sprint">
        Backlog
      </span>
    );
  }
  const isActive = task.sprint.state === 'active';
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center rounded px-1.5 py-px text-[10px] font-medium',
        isActive ? 'bg-sky-500/15 text-sky-700 dark:text-sky-300' : 'bg-muted text-muted-foreground',
      )}
      title={isActive ? `In the current sprint (${task.sprint.name})` : `Planned for ${task.sprint.name}`}
    >
      {isActive ? '● ' : ''}{shortSprintName(task.sprint.name)}{isActive ? '' : ' (next)'}
    </span>
  );
}

const STATUS_DOTS: Record<string, string> = {
  'in progress': 'bg-blue-500',
  'change requested': 'bg-amber-500',
  'to do': 'bg-muted-foreground/50',
  'pull request': 'bg-violet-500',
  'pending information': 'bg-muted-foreground/50',
  qa: 'bg-emerald-500',
  'qa app': 'bg-emerald-500',
  done: 'bg-emerald-600',
};

/** Dot color for a status on a session chip; null when the task is off the board. */
export function statusDotClass(status: string | null | undefined): string | null {
  return status ? STATUS_DOTS[status.toLowerCase()] ?? 'bg-muted-foreground/50' : null;
}

// Kvn: Jira priorities, most urgent first. Unknown names fall back to plain text.
const PRIORITY_STYLES: Record<string, { icon: typeof ChevronUp; className: string }> = {
  'ludicrous high': { icon: Flame, className: 'bg-red-500/15 text-red-600 dark:text-red-400 font-semibold' },
  highest: { icon: ChevronsUp, className: 'bg-red-500/10 text-red-600 dark:text-red-400' },
  high: { icon: ChevronUp, className: 'bg-orange-500/10 text-orange-600 dark:text-orange-400' },
  medium: { icon: Equal, className: 'text-muted-foreground' },
  low: { icon: ChevronDown, className: 'text-sky-600 dark:text-sky-400' },
  lowest: { icon: ChevronsDown, className: 'text-sky-600/80 dark:text-sky-400/80' },
};

export function PriorityBadge({ priority }: { priority: string | null }) {
  if (!priority) return null;
  const style = PRIORITY_STYLES[priority.toLowerCase()];
  const Icon = style?.icon;
  return (
    <span
      className={cn('inline-flex shrink-0 items-center gap-0.5 rounded px-1 py-px text-[11px]', style?.className ?? 'text-muted-foreground')}
      title={`Priority: ${priority}`}
    >
      {Icon && <Icon className="h-3 w-3" aria-hidden />}
      {priority}
    </span>
  );
}

/** Lower is more urgent; tasks without a known priority sort with Medium-ish ones at the end of known ranks. */
export function priorityRankOf(task: Pick<JiraTask, 'priorityRank'>): number {
  return task.priorityRank ?? Number.MAX_SAFE_INTEGER;
}
