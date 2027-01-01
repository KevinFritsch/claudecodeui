import { Bell, CheckCheck, CircleAlert, CircleCheck, MessageCircleQuestion, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLocation } from 'react-router-dom';

import { openAgentRun, openAgentSession } from '@/modules/project-agents/agentNavigation';
import { agentsApi, type AgentNotification } from '@/modules/project-agents/api';
import { refreshAgentNotifications, useAgentNotifications } from '@/modules/project-agents/hooks/useAgentNotifications';
import { refreshAgentsSummary } from '@/modules/project-agents/hooks/useAgentsSummary';
import { relativeTime } from '@/modules/project-agents/utils/schedule';
import { cn } from '@/shared/utils';

const KINDS = {
  needs_you: { label: 'Needs you', icon: MessageCircleQuestion, color: 'text-amber-600 dark:text-amber-400' },
  ready: { label: 'Ready for you', icon: CircleCheck, color: 'text-emerald-600 dark:text-emerald-400' },
  failed: { label: 'Did not work', icon: CircleAlert, color: 'text-red-600 dark:text-red-400' },
} as const;
const WIDTH = 360;

async function markRead(change: Promise<unknown>) {
  await change.catch(() => undefined);
  refreshAgentNotifications();
  refreshAgentsSummary();
}

function NotificationList({ anchor, onClose }: { anchor: HTMLElement; onClose: () => void }) {
  const notifications = useAgentNotifications();
  const boxRef = useRef<HTMLDivElement>(null);
  const isPhone = window.innerWidth < 640;
  // Next to the bell, kept inside the window.
  const [position] = useState(() => {
    const rect = anchor.getBoundingClientRect();
    return { top: rect.bottom + 6, left: Math.max(8, Math.min(rect.left, window.innerWidth - WIDTH - 8)) };
  });

  useEffect(() => {
    const onDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!boxRef.current?.contains(target) && !anchor.contains(target)) onClose();
    };
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('pointerdown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointerdown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [anchor, onClose]);

  const open = (notification: AgentNotification) => {
    if (notification.sessionId) {
      void markRead(agentsApi.readNotification(notification.id));
      openAgentSession(notification.sessionId);
    } else {
      // Also clears the red count of the run in the Agents tab.
      void markRead(notification.runId ? agentsApi.acknowledge(notification.runId) : agentsApi.readNotification(notification.id));
      openAgentRun(notification.projectPath, notification.agentId, notification.runId);
    }
    onClose();
  };

  return createPortal(
    <div
      ref={boxRef}
      role="dialog"
      aria-label="Notifications"
      style={isPhone ? undefined : { ...position, width: WIDTH }}
      className={cn('fixed z-[60] flex flex-col overflow-hidden border border-border bg-popover text-popover-foreground shadow-xl', isPhone ? 'inset-x-0 bottom-0 max-h-[75vh] rounded-t-2xl pb-[env(safe-area-inset-bottom)]' : 'max-h-[70vh] rounded-xl')}
    >
      <div className="flex items-center gap-1 border-b border-border px-3 py-2">
        <h2 className="flex-1 text-sm font-semibold">Notifications</h2>
        {notifications.some((notification) => notification.readAt === null) && (
          <button type="button" onClick={() => void markRead(agentsApi.readNotification(null))} className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs text-muted-foreground hover:bg-accent hover:text-foreground"><CheckCheck className="h-3.5 w-3.5" />Mark all read</button>
        )}
        <button type="button" onClick={onClose} aria-label="Close" className="rounded-md p-1 text-muted-foreground hover:bg-accent hover:text-foreground"><X className="h-4 w-4" /></button>
      </div>
      {notifications.length === 0 && <p className="p-4 text-sm text-muted-foreground">Nothing yet. You will see here when an agent needs you or has something ready.</p>}
      <ul className="min-h-0 overflow-y-auto">
        {notifications.map((notification) => {
          const { label, icon: Icon, color } = KINDS[notification.kind];
          return (
            <li key={notification.id} className="border-b border-border last:border-0">
              <button type="button" onClick={() => open(notification)} className={cn('flex w-full gap-2.5 px-3 py-2.5 text-left hover:bg-accent', notification.readAt !== null && 'opacity-60')}>
                <Icon className={cn('mt-0.5 h-4 w-4 shrink-0', color)} />
                <span className="min-w-0 flex-1">
                  <span className="flex items-baseline gap-2 text-[11px] text-muted-foreground">
                    <span className={cn('font-medium', color)}>{label}</span>
                    <span className="min-w-0 flex-1 truncate">{notification.projectPath.split('/').pop()}</span>
                    <span className="shrink-0">{relativeTime(notification.createdAt)}</span>
                  </span>
                  <span className="block truncate text-sm font-medium">{notification.title}</span>
                  <span className="line-clamp-3 break-words text-xs text-muted-foreground">{notification.body.replace(/[*_`#]/g, '')}</span>
                </span>
                {notification.readAt === null && <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-signal" aria-label="Unread" />}
              </button>
            </li>
          );
        })}
      </ul>
    </div>,
    document.body,
  );
}

/** Used by the sidebar header, the collapsed rail and the phone's top bar: notifications from the agents of every project. */
export function NotificationBell({ className, iconClassName = 'h-3.5 w-3.5' }: { className?: string; iconClassName?: string }) {
  const notifications = useAgentNotifications();
  const unread = notifications.filter((notification) => notification.readAt === null).length;
  // The button the list hangs from while it is open.
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const { pathname } = useLocation();

  // Looking at the session is reading its notification, however the user got there.
  const seen = notifications.find((notification) => notification.readAt === null && notification.sessionId !== null && pathname === `/session/${notification.sessionId}`);
  useEffect(() => {
    if (seen && document.visibilityState === 'visible') void markRead(agentsApi.readNotification(seen.id));
  }, [seen]);

  const label = unread > 0 ? `Notifications, ${unread} unread` : 'Notifications';
  return (
    <>
      <button type="button" onClick={(event) => setAnchor(anchor ? null : event.currentTarget)} aria-label={label} aria-expanded={anchor !== null} title={label} className={cn('relative flex h-7 w-7 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent/80 hover:text-foreground', className)}>
        <Bell className={iconClassName} />
        {unread > 0 && <span className="absolute -right-0.5 -top-0.5 min-w-[14px] rounded-full bg-signal px-1 text-center text-[9px] font-semibold leading-[14px] text-signal-foreground">{unread > 9 ? '9+' : unread}</span>}
      </button>
      {anchor && <NotificationList anchor={anchor} onClose={() => setAnchor(null)} />}
    </>
  );
}
