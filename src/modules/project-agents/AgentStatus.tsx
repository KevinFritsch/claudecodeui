import { Loader2 } from 'lucide-react';

import type { RunStatus } from '@/modules/project-agents/api';

const STATUS: Record<RunStatus, { label: string; className: string }> = {
  queued: { label: 'Waiting', className: 'bg-sky-500/15 text-sky-700 dark:text-sky-300' },
  running: { label: 'Running', className: 'bg-sky-500/15 text-sky-700 dark:text-sky-300' },
  done: { label: 'Done', className: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300' },
  nothing_to_do: { label: 'Nothing to do', className: 'bg-muted text-muted-foreground' },
  needs_you: { label: 'Needs you', className: 'bg-amber-500/20 text-amber-700 dark:text-amber-300' },
  failed: { label: 'Failed', className: 'bg-red-500/15 text-red-700 dark:text-red-300' },
  stopped: { label: 'Stopped', className: 'bg-muted text-muted-foreground' },
  skipped: { label: 'Not started', className: 'bg-muted text-muted-foreground' },
};

/** Used by the map cards and the activity list to show how a run went. */
export function AgentStatus({ status }: { status: RunStatus }) {
  const { label, className } = STATUS[status];
  return (
    <span className={`inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium ${className}`}>
      {status === 'running' && <Loader2 className="h-3 w-3 animate-spin" />}
      {label}
    </span>
  );
}
