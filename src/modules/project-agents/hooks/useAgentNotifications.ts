import { agentsApi, type AgentNotification } from '@/modules/project-agents/api';
import { createPolledStore } from '@/modules/project-agents/utils/polledStore';

const store = createPolledStore<AgentNotification[]>(() => agentsApi.notifications().then((data) => data.notifications), []);

/** Re-reads the notifications now; called after one is read. */
export const refreshAgentNotifications = store.refresh;

/** What agents want the user to see, from every project: unread first, newest first. */
export function useAgentNotifications(): AgentNotification[] {
  return store.use();
}

/** How many are unread; used by the bell and by the mobile menu button's dot. */
export function useUnreadAgentNotifications(): number {
  return store.use().filter((notification) => notification.readAt === null).length;
}
