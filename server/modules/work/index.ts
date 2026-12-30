// The Work dashboard (Jira tasks, pull requests, personal to-dos) per project, mounted at /api/work.
export { default as workRoutes } from './work.routes.js';
// Kvn: Work items per session, shown on the sessions overview cards.
export { workItemsBySession, type SessionWorkItem } from './services/session-items.service.js';
// Kvn: what is waiting in Slack and Jira, polled by Project Agents to fire their triggers.
export { getWorkFeed, getWorkSources, describeWorkItems, describeSessionSources, linkWorkItem } from './services/work-feed.service.js';
