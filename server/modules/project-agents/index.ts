// The Agents tab (unattended Claude agents per project), mounted at /api/project-agents.
export { projectAgentsRoutes } from './project-agents.routes.js';
// Started and stopped with the server: fires triggers and runs agents.
export { closeProjectAgents, initializeProjectAgents } from './services/agent-scheduler.service.js';
// Kvn: lets other modules start a chat session with a first message.
export { startChatSession } from './services/agent-sessions.service.js';
