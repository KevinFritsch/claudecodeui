/** HTTP surface of the Agents tab, mounted at /api/project-agents. */

import express from 'express';
import type { Request, Response } from 'express';

import { agentNotificationsDb, agentRunsDb } from '@/modules/database/index.js';
import { getWorkSources } from '@/modules/work/index.js';
import { AppError, asyncHandler, createApiSuccessResponse } from '@/shared/utils.js';

import { draftAgent } from './services/agent-draft.service.js';
import { agentFiles } from './services/agent-files.service.js';
import { enqueueRun, readRunLog, stopRun } from './services/agent-runner.service.js';
import { checkTriggers } from './services/agent-scheduler.service.js';
import { getAgentsOverview, getAgentsSummary, openRunAsChat, setAgentEnabled } from './services/agents-overview.service.js';
import { systemd } from './services/systemd.service.js';

const invalid = (message: string) => new AppError(message, { code: 'INVALID_REQUEST', statusCode: 400 });

function readProjectPath(value: unknown): string {
  if (typeof value !== 'string' || !value.startsWith('/')) throw invalid('projectPath is required.');
  return value.replace(/(.)\/+$/, '$1');
}

function readBody(req: Request): Record<string, unknown> {
  return (req.body ?? {}) as Record<string, unknown>;
}

function readSettings(body: Record<string, unknown>): Record<string, unknown> {
  if (!body.agent || typeof body.agent !== 'object' || Array.isArray(body.agent)) throw invalid('agent is required.');
  return body.agent as Record<string, unknown>;
}

function requireAgent(projectPath: string, id: string) {
  const agent = agentFiles.get(projectPath, id);
  if (!agent) throw new AppError('This agent no longer exists.', { code: 'AGENT_NOT_FOUND', statusCode: 404 });
  return agent;
}

function requireRun(id: string) {
  const run = agentRunsDb.get(id);
  if (!run) throw new AppError('Unknown run.', { code: 'RUN_NOT_FOUND', statusCode: 404 });
  return run;
}

export const projectAgentsRoutes = express.Router();
const router = projectAgentsRoutes;

router.get('/', asyncHandler(async (req: Request, res: Response) => {
  res.json(createApiSuccessResponse(await getAgentsOverview(readProjectPath(req.query.projectPath))));
}));

router.get('/summary', asyncHandler(async (_req: Request, res: Response) => {
  res.json(createApiSuccessResponse(await getAgentsSummary()));
}));

router.get('/notifications', (_req: Request, res: Response) => {
  res.json(createApiSuccessResponse({ notifications: agentNotificationsDb.list(50) }));
});

/** `{ id }` marks one as read, `{ id: null }` all of them. */
router.post('/notifications/read', (req: Request, res: Response) => {
  const { id } = readBody(req);
  if (id !== null && typeof id !== 'string') throw invalid('id must be a notification id, or null for all.');
  if (id === null) {
    // The same runs carry a red count in the Agents tab; clear both together.
    for (const { runId, sessionId, readAt } of agentNotificationsDb.list(1000)) {
      if (runId && !sessionId && readAt === null) agentRunsDb.acknowledge(runId);
    }
  }
  agentNotificationsDb.markRead(id, Date.now());
  res.json(createApiSuccessResponse({ read: true }));
});

router.post('/', asyncHandler(async (req: Request, res: Response) => {
  const body = readBody(req);
  const agent = agentFiles.create(readProjectPath(body.projectPath), readSettings(body));
  await checkTriggers();
  res.json(createApiSuccessResponse(agent));
}));

router.post('/draft', asyncHandler(async (req: Request, res: Response) => {
  const body = readBody(req);
  const projectPath = readProjectPath(body.projectPath);
  if (typeof body.request !== 'string' || !body.request.trim()) throw invalid('Describe what the agent should do.');
  res.json(createApiSuccessResponse(await draftAgent(body.request.slice(0, 8_000), getWorkSources(projectPath), agentFiles.list(projectPath).agents)));
}));

router.put('/layout', (req: Request, res: Response) => {
  const body = readBody(req);
  const projectPath = readProjectPath(body.projectPath);
  if (body.positions === null) {
    agentRunsDb.clearLayout(projectPath);
  } else {
    const positions = Object.entries((body.positions ?? {}) as Record<string, { x?: unknown; y?: unknown }>)
      .filter(([id, at]) => id.length < 200 && Number.isFinite(at?.x) && Number.isFinite(at?.y))
      .slice(0, 500);
    agentRunsDb.saveLayout(projectPath, Object.fromEntries(positions) as Record<string, { x: number; y: number }>);
  }
  res.json(createApiSuccessResponse({ saved: true }));
});

router.get('/runs', (req: Request, res: Response) => {
  const projectPath = readProjectPath(req.query.projectPath);
  const agentId = typeof req.query.agentId === 'string' ? req.query.agentId : null;
  res.json(createApiSuccessResponse({ runs: agentId ? agentRunsDb.listForAgent(projectPath, agentId, 50) : agentRunsDb.listForProject(projectPath, 100) }));
});

router.get('/runs/:runId', (req: Request, res: Response) => {
  const run = requireRun(String(req.params.runId));
  res.json(createApiSuccessResponse({ run, log: readRunLog(run.id), sessions: agentNotificationsDb.listSessionsOfRun(run.id) }));
});

router.post('/runs/:runId/stop', asyncHandler(async (req: Request, res: Response) => {
  await stopRun(String(req.params.runId));
  res.json(createApiSuccessResponse({ stopped: true }));
}));

router.post('/runs/:runId/acknowledge', (req: Request, res: Response) => {
  const run = requireRun(String(req.params.runId));
  agentRunsDb.acknowledge(run.id);
  agentNotificationsDb.markRunRead(run.id, Date.now());
  res.json(createApiSuccessResponse({ acknowledged: true }));
});

router.post('/runs/:runId/open', asyncHandler(async (req: Request, res: Response) => {
  res.json(createApiSuccessResponse({ sessionId: await openRunAsChat(requireRun(String(req.params.runId))) }));
}));

router.put('/:id', asyncHandler(async (req: Request, res: Response) => {
  const body = readBody(req);
  const agent = agentFiles.update(readProjectPath(body.projectPath), String(req.params.id), readSettings(body));
  await checkTriggers();
  res.json(createApiSuccessResponse(agent));
}));

router.post('/:id/enabled', asyncHandler(async (req: Request, res: Response) => {
  const body = readBody(req);
  if (typeof body.enabled !== 'boolean') throw invalid('enabled must be true or false.');
  const projectPath = readProjectPath(body.projectPath);
  await setAgentEnabled(projectPath, requireAgent(projectPath, String(req.params.id)), body.enabled);
  await checkTriggers();
  res.json(createApiSuccessResponse({ enabled: body.enabled }));
}));

router.delete('/:id', (req: Request, res: Response) => {
  agentFiles.remove(readProjectPath(req.query.projectPath), String(req.params.id));
  res.json(createApiSuccessResponse({ deleted: true }));
});

router.post('/:id/run', asyncHandler(async (req: Request, res: Response) => {
  const body = readBody(req);
  const projectPath = readProjectPath(body.projectPath);
  const agent = requireAgent(projectPath, String(req.params.id));
  if (agent.unit) {
    await systemd.startJob(agent.unit);
    res.json(createApiSuccessResponse({ run: null }));
    return;
  }
  const input = typeof body.note === 'string' ? body.note.trim() : '';
  res.json(createApiSuccessResponse({ run: enqueueRun({ projectPath, agent, cause: 'manual', causeLabel: 'you', input }) }));
}));
