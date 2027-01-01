import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { Shimmer } from '@/shared/ui';
import type { SessionActivity } from '@/shared/types';
import { describeBackgroundTask, ownBackgroundTasks } from '@/modules/chat/utils/backgroundTasks';

type KvnActivityIndicatorProps = {
  activity: SessionActivity | null;
  onAbort?: () => void;
};

const ACTIONS = ['Thinking', 'Processing', 'Analyzing', 'Working', 'Computing', 'Reasoning'];

/**
 * Rendered by chat's ChatComposer just above the message box while a reply is
 * on its way: one quiet line with what is happening, for how long, and Stop.
 * When only background work is left it names that work and has no Stop. Used
 * instead of upstream's ActivityIndicator, which stays untouched next to it.
 */
export default function KvnActivityIndicator({ activity, onAbort }: KvnActivityIndicatorProps) {
  const { t } = useTranslation('chat');
  const startedAt = activity?.startedAt ?? null;
  // Ticks once a second so the elapsed time moves.
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (startedAt === null) return;
    const update = () => setNow(Date.now());
    update();
    const timer = setInterval(update, 1000);
    return () => clearInterval(timer);
  }, [startedAt]);

  if (!activity || startedAt === null) return null;

  const elapsed = Math.max(0, Math.floor((now - startedAt) / 1000));
  const action = ACTIONS[Math.floor(elapsed / 4) % ACTIONS.length];
  const isBackground = Boolean(activity.background);
  const label = isBackground
    ? t('claudeStatus.backgroundWork', 'Background work')
    : (activity.statusText || t(`claudeStatus.actions.${action.toLowerCase()}`, { defaultValue: action })).replace(/\.+$/, '');
  const tasks = isBackground ? ownBackgroundTasks(activity.tasks ?? []) : [];
  const detail = !isBackground ? '' : tasks.length === 1
    ? describeBackgroundTask(tasks[0], t)
    : t('claudeStatus.backgroundTask.count', { count: tasks.length, defaultValue: '{{count}} tasks' });
  const minutes = Math.floor(elapsed / 60);
  const seconds = elapsed % 60;
  const stopLabel = t('claudeStatus.stop', { defaultValue: 'Stop' });

  return (
    // Fades the transcript out behind the line, so it needs no box of its own.
    <div className="pointer-events-none bg-gradient-to-t from-background from-70% to-transparent pt-4">
      <div className="flex h-9 items-center justify-between gap-3 pl-4 pr-1 text-[13px]">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className={isBackground ? 'kvn-dot kvn-dot-background' : 'kvn-spinner'} aria-hidden />
          <Shimmer className="shrink-0 font-medium">{`${label}…`}</Shimmer>
          {detail && <span className="min-w-0 truncate text-muted-foreground" title={detail}>{detail}</span>}
          <span className="shrink-0 tabular-nums text-muted-foreground/70">
            {minutes < 1
              ? t('claudeStatus.elapsed.seconds', { count: seconds, defaultValue: '{{count}}s' })
              : t('claudeStatus.elapsed.minutesSeconds', { minutes, seconds, defaultValue: '{{minutes}}m {{seconds}}s' })}
          </span>
        </div>

        {activity.canInterrupt && onAbort && (
          <button
            type="button"
            onClick={onAbort}
            aria-label={stopLabel}
            className="pointer-events-auto flex h-7 shrink-0 items-center gap-2 rounded-lg px-2.5 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {stopLabel}
            <kbd className="hidden text-[11px] text-muted-foreground/60 sm:inline">Esc</kbd>
          </button>
        )}
      </div>
    </div>
  );
}
