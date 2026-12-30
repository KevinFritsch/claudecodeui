/**
 * HTTP surface of the Work dashboard, mounted at /api/work.
 *
 * Every route takes the project's path (`projectPath`) and only works for
 * projects that have an entry in ~/.config/kvn-work/projects.json.
 */

import express from 'express';
import type { Request, Response } from 'express';

import { AppError, asyncHandler, createApiSuccessResponse } from '@/shared/utils.js';

import { transitionIssue, type JiraTask } from './services/jira.service.js';
import { linksService, type WorkItemType } from './services/links.service.js';
import { autoLinkPullRequests } from './services/pr-autolink.service.js';
import { assetsForLinks, type WorkAsset } from './services/session-assets.service.js';
import { resolvedService } from './services/resolved.service.js';
import { draftsInSlack, latestSessionDraft, type SessionSlackDraft } from './services/session-slack-drafts.service.js';
import { seenService } from './services/seen.service.js';
import type { RemoteSnapshot } from './services/snapshot.service.js';
import { draftSlackReply } from './services/ai-reply.service.js';
import { deliverMessage, prepareMessage, type ComposeTarget } from './services/slack-compose.service.js';
import { isDraftRemoved, removeSlackDrafts, resumeDraftRemovals } from './services/slack-draft-cleanup.service.js';
import { cancelSend, dismissSend, getSend, listSends, scheduleSend } from './services/pending-sends.service.js';
import { OPEN_REACTIONS, forgetAnswered, isReactionName, listCustomEmoji, markAnsweredLocally, markDone, postReply, readThread, unmarkDone, type SlackMention } from './services/slack.service.js';
import { getSnapshot, markStale, patchSnapshot, warmAllProjects } from './services/snapshot.service.js';
import { todosService, type TodoStatus } from './services/todos.service.js';
import { getProjectConfig, readSecrets, type WorkProjectConfig } from './services/work-config.service.js';

function readProjectPath(value: unknown): string {
  if (typeof value !== 'string' || !value.trim()) {
    throw new AppError('projectPath is required.', { code: 'INVALID_REQUEST', statusCode: 400 });
  }
  return value;
}

function requireConfig(projectPath: string): WorkProjectConfig {
  const config = getProjectConfig(projectPath);
  if (!config) {
    throw new AppError('Work is not set up for this project.', { code: 'WORK_NOT_CONFIGURED', statusCode: 404 });
  }
  return config;
}

const router = express.Router();

warmAllProjects();
resumeDraftRemovals();

/** Which Work sources a project has; `enabled: false` hides the Work tab. */
router.get('/config', (req: Request, res: Response) => {
  const projectPath = typeof req.query.projectPath === 'string' ? req.query.projectPath : '';
  const config = getProjectConfig(projectPath);
  res.json(createApiSuccessResponse({
    enabled: Boolean(config),
    name: config?.name ?? null,
    jira: config?.jira
      ? {
          projectKey: config.jira.projectKey,
          statuses: config.jira.statuses,
          collapsedStatuses: config.jira.collapsedStatuses ?? [],
          actions: config.jira.actions,
        }
      : null,
    bitbucket: config?.bitbucket ? { workspace: config.bitbucket.workspace, repos: config.bitbucket.repos } : null,
    slack: config?.slack ? { lookbackDays: config.slack.lookbackDays ?? 7 } : null,
    todos: Boolean(config?.todos),
  }));
});

/** Everything the dashboard shows. Remote sources are cached for a minute; `refresh=1` skips the cache. */
/** Keys of what can be "new": open Slack mentions (not resolved here) and Jira tasks in the listed statuses. */
function attentionKeys(projectPath: string, config: WorkProjectConfig, snapshot: RemoteSnapshot): string[] {
  const resolvedSlack = resolvedService.keys(projectPath, 'slack');
  const listed = new Set((config.jira?.statuses ?? []).map((s) => s.toLowerCase()));
  return [
    ...(snapshot.slack?.items ?? []).filter((m) => !resolvedSlack.has(m.id)).map((m) => `slack:${m.id}`),
    ...(snapshot.jira?.items ?? []).filter((t) => listed.has(t.status.toLowerCase())).map((t) => `jira:${t.key}`),
  ];
}

/** How many items are new since the user last opened the Work tab; polled by the tab badge. */
router.get('/badge', asyncHandler(async (req: Request, res: Response) => {
  const projectPath = readProjectPath(req.query.projectPath);
  const config = requireConfig(projectPath);
  const { snapshot } = await getSnapshot(projectPath, config);
  res.json(createApiSuccessResponse({ count: seenService.unseen(projectPath, attentionKeys(projectPath, config, snapshot)).length }));
}));

/** Records items as seen (the Work tab was open while they were listed). */
router.post('/seen', asyncHandler(async (req: Request, res: Response) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const projectPath = readProjectPath(body.projectPath);
  requireConfig(projectPath);
  const keys = Array.isArray(body.keys) ? body.keys.filter((k): k is string => typeof k === 'string' && k.length < 200).slice(0, 1000) : [];
  if (keys.length > 0) seenService.markSeen(projectPath, keys);
  res.json(createApiSuccessResponse({ count: keys.length }));
}));

router.get('/items', asyncHandler(async (req: Request, res: Response) => {
  const projectPath = readProjectPath(req.query.projectPath);
  const config = requireConfig(projectPath);
  const { snapshot, fetchedAt, refreshing } = await getSnapshot(projectPath, config, { force: req.query.refresh === '1' });
  // Resolved Slack mentions are hidden from the open list but kept, so they can be brought back.
  const resolvedSlack = resolvedService.keys(projectPath, 'slack');
  const slack = snapshot.slack
    ? { ...snapshot.slack, items: snapshot.slack.items.filter((m) => !resolvedSlack.has(m.id)) }
    : null;
  const currentKeys = attentionKeys(projectPath, config, snapshot);
  // Attach PRs to the sessions that opened them (throttled, incremental).
  try {
    autoLinkPullRequests(projectPath, (snapshot.pullRequests?.items ?? []).filter((pr) => pr.isMine));
  } catch (error) {
    console.warn('[work] PR auto-link failed', (error as Error).message);
  }
  const links = linksService.list(projectPath);
  // Files the linked sessions produced (screenshots, PDFs, docs), shown on the item.
  let assets: Record<string, WorkAsset[]> = {};
  try {
    assets = assetsForLinks(links);
  } catch (error) {
    console.warn('[work] session assets failed', (error as Error).message);
  }
  res.json(createApiSuccessResponse({
    todos: config.todos ? todosService.list(projectPath) : null,
    links,
    assets,
    ...snapshot,
    slack,
    slackResolved: snapshot.slack ? snapshot.slack.items.filter((m) => resolvedSlack.has(m.id)) : [],
    fetchedAt,
    refreshing,
    /** Items not seen before this load ("slack:<id>", "jira:<key>"); the panel marks them and then calls /seen. */
    newKeys: seenService.unseen(projectPath, currentKeys),
    currentKeys,
  }));
}));

router.post('/todos', asyncHandler(async (req: Request, res: Response) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const projectPath = readProjectPath(body.projectPath);
  requireConfig(projectPath);
  const text = typeof body.text === 'string' ? body.text.trim() : '';
  if (!text) throw new AppError('text is required.', { code: 'INVALID_REQUEST', statusCode: 400 });
  res.status(201).json(createApiSuccessResponse(todosService.create(projectPath, text.slice(0, 2000))));
}));

router.patch('/todos/:id', asyncHandler(async (req: Request, res: Response) => {
  const id = Number(req.params.id);
  const body = (req.body ?? {}) as Record<string, unknown>;
  const status = body.status;
  if (status !== undefined && !['open', 'done', 'cancelled'].includes(status as string)) {
    throw new AppError('status must be open, done or cancelled.', { code: 'INVALID_REQUEST', statusCode: 400 });
  }
  const text = typeof body.text === 'string' && body.text.trim() ? body.text.trim().slice(0, 2000) : undefined;
  const updated = todosService.update(id, { status: status as TodoStatus | undefined, text });
  if (!updated) throw new AppError('To-do not found.', { code: 'NOT_FOUND', statusCode: 404 });
  res.json(createApiSuccessResponse(updated));
}));

router.delete('/todos/:id', asyncHandler(async (req: Request, res: Response) => {
  if (!todosService.remove(Number(req.params.id))) {
    throw new AppError('To-do not found.', { code: 'NOT_FOUND', statusCode: 404 });
  }
  res.json(createApiSuccessResponse({ deleted: true }));
}));

function readLinkBody(body: Record<string, unknown>): { projectPath: string; itemType: WorkItemType; itemKey: string; sessionId: string } {
  const projectPath = readProjectPath(body.projectPath);
  requireConfig(projectPath);
  const itemType = body.itemType;
  if (itemType !== 'jira' && itemType !== 'todo' && itemType !== 'slack' && itemType !== 'pr') {
    throw new AppError('itemType must be jira, todo, slack or pr.', { code: 'INVALID_REQUEST', statusCode: 400 });
  }
  const itemKey = typeof body.itemKey === 'string' || typeof body.itemKey === 'number' ? String(body.itemKey).trim() : '';
  const sessionId = typeof body.sessionId === 'string' ? body.sessionId.trim() : '';
  if (!itemKey || !sessionId) {
    throw new AppError('itemKey and sessionId are required.', { code: 'INVALID_REQUEST', statusCode: 400 });
  }
  return { projectPath, itemType, itemKey, sessionId };
}

type SessionLinkView = {
  itemType: WorkItemType;
  itemKey: string;
  /** Short chip text, e.g. "GOL-3581", "PR #365", "to-do". */
  label: string;
  title: string;
  url: string | null;
  status: string | null;
  /** True when implied (a PR carrying the Jira key of a linked task) rather than stored. */
  derived: boolean;
  /** Kvn: the task itself (when still on the board), for the session's quick actions. */
  jira?: JiraTask | null;
  /**
   * Kvn: the linked message plus the open messages of its channel (the client
   * groups them into the conversation), and whether it is still waiting.
   */
  slack?: { messages: SlackMention[]; waiting: boolean; draft?: SessionSlackDraft | null } | null;
};

/** What a session is attached to, resolved for display in its session bar. */
router.get('/session-links', asyncHandler(async (req: Request, res: Response) => {
  const projectPath = readProjectPath(req.query.projectPath);
  const config = requireConfig(projectPath);
  const sessionId = typeof req.query.sessionId === 'string' ? req.query.sessionId : '';
  if (!sessionId) throw new AppError('sessionId is required.', { code: 'INVALID_REQUEST', statusCode: 400 });
  const { snapshot } = await getSnapshot(projectPath, config);
  const tasks = snapshot.jira?.items ?? [];
  const prs = snapshot.pullRequests?.items ?? [];
  const mentions = snapshot.slack?.items ?? [];
  const jiraSite = tasks[0]?.url.replace(/\/browse\/.*$/, '') ?? null;
  const workspace = config.bitbucket?.workspace ?? 'thespider';

  try {
    autoLinkPullRequests(projectPath, prs.filter((pr) => pr.isMine));
  } catch {
    /* best effort */
  }

  const views: SessionLinkView[] = [];
  const seen = new Set<string>();
  for (const link of linksService.listForSession(projectPath, sessionId)) {
    const id = `${link.itemType}:${link.itemKey}`;
    if (seen.has(id)) continue;
    seen.add(id);
    if (link.itemType === 'jira') {
      const task = tasks.find((t) => t.key === link.itemKey);
      views.push({
        itemType: 'jira', itemKey: link.itemKey, label: link.itemKey, title: task?.summary ?? link.itemKey,
        url: task?.url ?? (jiraSite ? `${jiraSite}/browse/${link.itemKey}` : null), status: task?.status ?? null, derived: false,
        jira: task ?? null,
      });
    } else if (link.itemType === 'pr') {
      const [repo, number] = link.itemKey.split('#');
      const pr = prs.find((p) => p.repo === repo && String(p.id) === number);
      views.push({
        itemType: 'pr', itemKey: link.itemKey, label: `PR #${number}`, title: pr ? `${repo}: ${pr.title}` : `${repo} #${number}`,
        url: pr?.url ?? `https://bitbucket.org/${workspace}/${repo}/pull-requests/${number}`, status: pr ? 'open' : 'closed', derived: false,
      });
    } else if (link.itemType === 'todo') {
      const todo = todosService.get(Number(link.itemKey));
      views.push({
        itemType: 'todo', itemKey: link.itemKey, label: 'to-do', title: todo?.text ?? 'Deleted to-do', url: null,
        status: todo?.status ?? null, derived: false,
      });
    } else {
      const open = mentions.find((m) => m.id === link.itemKey);
      const mention = open ?? linksService.meta<SlackMention>(projectPath, 'slack', link.itemKey);
      const waiting = Boolean(open) && !resolvedService.keys(projectPath, 'slack').has(link.itemKey);
      views.push({
        itemType: 'slack', itemKey: link.itemKey, label: mention ? `@${mention.author}` : 'Slack', title: mention?.text.slice(0, 200) ?? 'Slack message',
        url: mention?.permalink ?? null, status: waiting ? 'waiting' : 'answered', derived: false,
        slack: mention
          ? (() => {
            const messages = [mention, ...mentions.filter((m) => m.channelId === mention.channelId && m.id !== mention.id)];
            let draft: (SessionSlackDraft & { inSlack: boolean }) | null = null;
            try {
              const latest = latestSessionDraft(sessionId, mention.channelId, messages.flatMap((m) => [m.ts, m.threadTs]));
              draft = latest && { ...latest, inSlack: !latest.isNewer && Boolean(latest.draftId) && !isDraftRemoved(latest.draftId!) };
            } catch (error) {
              console.warn('[work] session draft scan failed', (error as Error).message);
            }
            return { messages, waiting, draft };
          })()
          : null,
      });
    }
  }
  res.json(createApiSuccessResponse({ links: views }));
}));

/** Attaches a chat session to a Jira task or to-do. */
router.post('/links', asyncHandler(async (req: Request, res: Response) => {
  const link = readLinkBody((req.body ?? {}) as Record<string, unknown>);
  let meta: unknown;
  if (link.itemType === 'slack') {
    // Keep the message with the link: once answered it leaves the open list.
    const config = getProjectConfig(link.projectPath);
    const snapshot = config ? (await getSnapshot(link.projectPath, config).catch(() => null))?.snapshot : null;
    meta = snapshot?.slack?.items.find((m) => m.id === link.itemKey);
  }
  linksService.add(link.projectPath, link.itemType, link.itemKey, link.sessionId, meta);
  res.status(201).json(createApiSuccessResponse({ linked: true }));
}));

router.delete('/links', asyncHandler(async (req: Request, res: Response) => {
  const link = readLinkBody((req.body ?? {}) as Record<string, unknown>);
  linksService.remove(link.projectPath, link.itemType, link.itemKey, link.sessionId);
  res.json(createApiSuccessResponse({ linked: false }));
}));

/** Kvn: optional list of Slack message ids ("C123:1700000000.000100"), as sent by grouped conversations. */
function readIdList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((id): id is string => typeof id === 'string' && /^[A-Z0-9]+:\d+\.\d+$/.test(id)).slice(0, 200);
}

function readSlackId(body: Record<string, unknown>): { projectPath: string; id: string } {
  const projectPath = readProjectPath(body.projectPath);
  const config = requireConfig(projectPath);
  if (!config.slack) throw new AppError('Slack is not set up for this project.', { code: 'WORK_NOT_CONFIGURED', statusCode: 404 });
  const id = typeof body.id === 'string' ? body.id : '';
  if (!/^[A-Z0-9]+:\d+\.\d+$/.test(id)) throw new AppError('Invalid Slack message id.', { code: 'INVALID_REQUEST', statusCode: 400 });
  return { projectPath, id };
}

function readDelay(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.min(15_000, value)) : 0;
}

async function slackAction<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    throw new AppError((error as Error).message, { code: 'SLACK_ACTION_FAILED', statusCode: 502 });
  }
}

/** Hides items from the dashboard (or brings them back) without touching Slack or Jira. */
router.post('/resolve', asyncHandler(async (req: Request, res: Response) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const projectPath = readProjectPath(body.projectPath);
  requireConfig(projectPath);
  const itemType = body.itemType;
  if (itemType !== 'slack' && itemType !== 'jira' && itemType !== 'todo') {
    throw new AppError('itemType must be slack, jira or todo.', { code: 'INVALID_REQUEST', statusCode: 400 });
  }
  const keys = Array.isArray(body.itemKeys) ? body.itemKeys.filter((k): k is string => typeof k === 'string' && k.length > 0 && k.length < 200) : [];
  if (keys.length === 0 || keys.length > 500) throw new AppError('itemKeys is required.', { code: 'INVALID_REQUEST', statusCode: 400 });
  resolvedService.set(projectPath, itemType, keys, body.resolved !== false);
  res.json(createApiSuccessResponse({ count: keys.length, resolved: body.resolved !== false }));
}));

/**
 * Kvn: the drafts sessions saved in Slack for a conversation that is now being
 * answered. Read before the answer goes out, while the messages are still in
 * the open list. `sentTo` is the thread a reply went to ('' = the conversation).
 */
async function draftsToRemove(projectPath: string, ids: string[], sentTo?: string): Promise<string[]> {
  try {
    const channelId = ids[0].split(':')[0];
    const { snapshot } = await getSnapshot(projectPath, requireConfig(projectPath));
    const threads = new Set<string>(sentTo === undefined ? [] : [sentTo]);
    for (const id of ids) {
      const message = snapshot.slack?.items.find((m) => m.id === id) ?? linksService.meta<SlackMention>(projectPath, 'slack', id);
      threads.add(id.split(':')[1]);
      if (message?.threadTs) threads.add(message.threadTs);
      // In a channel, a draft outside the threads may be about something else.
      if (message?.channelKind === 'dm' || message?.channelKind === 'group') threads.add('');
    }
    const sessions = linksService.list(projectPath).filter((link) => link.itemType === 'slack' && link.itemKey.startsWith(`${channelId}:`)).map((link) => link.sessionId);
    return draftsInSlack([...new Set(sessions)], channelId, threads);
  } catch (error) {
    console.warn('[work] could not look for drafts to remove', (error as Error).message);
    return [];
  }
}

/** ✅ a Slack message as the user (or undo it with done=false). */
router.post('/slack/done', asyncHandler(async (req: Request, res: Response) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const { projectPath, id } = readSlackId(body);
  if (body.emoji !== undefined && !isReactionName(body.emoji)) throw new AppError('Invalid emoji name.', { code: 'INVALID_REQUEST', statusCode: 400 });
  const emoji = (body.emoji as string | undefined) ?? 'white_check_mark';
  // Kvn: the other messages of the same grouped conversation, closed along with it.
  const alsoIds = readIdList(body.alsoIds);
  const secrets = readSecrets();
  const drafts = body.done === false || OPEN_REACTIONS.has(emoji) ? [] : await draftsToRemove(projectPath, [id, ...alsoIds]);
  await slackAction(() => (body.done === false ? unmarkDone(secrets, id, emoji) : markDone(secrets, id, emoji)));
  if (body.done === false) {
    forgetAnswered(alsoIds);
    markStale(projectPath);
  } else {
    if (!OPEN_REACTIONS.has(emoji)) markAnsweredLocally(alsoIds);
    const closing = new Set([id, ...alsoIds]);
    patchSnapshot(projectPath, (snap) => {
      if (!snap.slack) return;
      snap.slack.items = OPEN_REACTIONS.has(emoji)
        ? snap.slack.items.map((m) => (m.id === id ? { ...m, myReactions: [...new Set([...m.myReactions, emoji])] } : m))
        : snap.slack.items.filter((m) => !closing.has(m.id));
    });
    removeSlackDrafts(projectPath, drafts);
  }
  res.json(createApiSuccessResponse({ id, done: body.done !== false, emoji }));
}));

/** Custom workspace emoji for the reaction picker (null when the token can't list them). */
router.get('/slack/emoji', asyncHandler(async (_req: Request, res: Response) => {
  res.json(createApiSuccessResponse({ custom: await listCustomEmoji(readSecrets()) }));
}));

/** Drafts a reply in the user's voice for them to edit; nothing is sent. */
router.post('/slack/ai-reply', asyncHandler(async (req: Request, res: Response) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const { projectPath, id } = readSlackId(body);
  const config = requireConfig(projectPath);
  const threadTs = typeof body.threadTs === 'string' ? body.threadTs : '';
  const instruction = typeof body.instruction === 'string' ? body.instruction.slice(0, 2000) : '';
  const author = typeof body.author === 'string' ? body.author.slice(0, 100) : 'them';
  // Kvn: a grouped conversation sends its messages ("Name: text" lines) as the context.
  const context = Array.isArray(body.context)
    ? body.context.filter((line): line is string => typeof line === 'string').slice(-60).map((line) => line.slice(0, 2000))
    : [];
  const text = await slackAction(async () => draftSlackReply({
    thread: context.length > 0 ? context : await readThread(readSecrets(), id, threadTs),
    instruction,
    author,
    voiceGuideFile: config.slack?.voiceGuideFile,
    model: config.slack?.replyModel,
  }));
  res.json(createApiSuccessResponse({ text }));
}));

function requireSlack(projectPath: string) {
  const config = requireConfig(projectPath);
  if (!config.slack) throw new AppError('Slack is not set up for this project.', { code: 'WORK_NOT_CONFIGURED', statusCode: 404 });
  return config.slack;
}

/** Compose step 1: understand a plain-words request into recipient, thread options and message text. Nothing is sent. */
router.post('/slack/compose/prepare', asyncHandler(async (req: Request, res: Response) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const projectPath = readProjectPath(body.projectPath);
  const slack = requireSlack(projectPath);
  const instruction = typeof body.instruction === 'string' ? body.instruction.trim().slice(0, 3000) : '';
  if (!instruction) throw new AppError('Write what to send and to whom.', { code: 'INVALID_REQUEST', statusCode: 400 });
  const preview = await slackAction(() => prepareMessage(readSecrets(), {
    me: slack.userId,
    instruction,
    voiceGuideFile: slack.voiceGuideFile,
    model: slack.replyModel,
  }));
  res.json(createApiSuccessResponse(preview));
}));

/** Compose step 2: save the reviewed message as a Slack draft, or send it as the user. */
router.post('/slack/compose/deliver', asyncHandler(async (req: Request, res: Response) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const projectPath = readProjectPath(body.projectPath);
  requireSlack(projectPath);
  const mode = body.mode === 'send' ? 'send' : body.mode === 'draft' ? 'draft' : null;
  const target = body.target as ComposeTarget | undefined;
  const text = typeof body.text === 'string' ? body.text.trim() : '';
  const threadTs = typeof body.threadTs === 'string' && /^\d+\.\d+$/.test(body.threadTs) ? body.threadTs : null;
  if (!mode || !text || !target || (target.kind !== 'dm' && target.kind !== 'channel') || !/^[A-Z0-9]+$/.test(String(target.id))) {
    throw new AppError('mode, target and text are required.', { code: 'INVALID_REQUEST', statusCode: 400 });
  }
  const run = async () => {
    const result = await deliverMessage(readSecrets(), { mode, target, threadTs, text: text.slice(0, 4000) });
    return { ...result, note: result.via === 'connector' ? 'first DM with them, so Slack shows "Sent using Claude"' : null };
  };
  const delayMs = readDelay(body.delayMs);
  if (mode === 'send' && delayMs > 0) {
    const label = typeof body.label === 'string' && body.label ? body.label : String((target as { label?: unknown }).label ?? 'Slack message');
    res.json(createApiSuccessResponse({ mode, pending: scheduleSend({ projectPath, label, delayMs }, run) }));
    return;
  }
  const result = await slackAction(run);
  res.json(createApiSuccessResponse({ mode, ...result }));
}));

/** Replies in the message's thread, as the user. */
router.post('/slack/reply', asyncHandler(async (req: Request, res: Response) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const { projectPath, id } = readSlackId(body);
  const text = typeof body.text === 'string' ? body.text.trim() : '';
  const threadTs = typeof body.threadTs === 'string' ? body.threadTs : '';
  if (!text) throw new AppError('text is required.', { code: 'INVALID_REQUEST', statusCode: 400 });
  const alsoIds = readIdList(body.alsoIds);
  const run = async () => {
    const drafts = await draftsToRemove(projectPath, [id, ...alsoIds], threadTs);
    const result = await postReply(readSecrets(), id, threadTs, text.slice(0, 4000));
    removeSlackDrafts(projectPath, drafts);
    markAnsweredLocally(alsoIds);
    const closing = new Set([id, ...alsoIds]);
    patchSnapshot(projectPath, (snap) => {
      if (snap.slack) snap.slack.items = snap.slack.items.filter((m) => !closing.has(m.id));
    });
    return result;
  };
  const delayMs = readDelay(body.delayMs);
  if (delayMs > 0) {
    const label = typeof body.label === 'string' && body.label ? body.label : 'Slack reply';
    res.json(createApiSuccessResponse({ id, pending: scheduleSend({ projectPath, label, itemId: id, delayMs }, run) }));
    return;
  }
  const result = await slackAction(run);
  res.json(createApiSuccessResponse({ id, ...result }));
}));

/** Sends waiting to go out (or that failed) for the project, so the UI can show them after a reload. */
router.get('/slack/pending', asyncHandler(async (req: Request, res: Response) => {
  const projectPath = readProjectPath(req.query.projectPath);
  res.json(createApiSuccessResponse({ sends: listSends(projectPath) }));
}));

router.get('/slack/pending/:id', asyncHandler(async (req: Request, res: Response) => {
  const send = getSend(String(req.params.id));
  if (!send) throw new AppError('Unknown send.', { code: 'NOT_FOUND', statusCode: 404 });
  res.json(createApiSuccessResponse(send));
}));

/** Pulls back a send that has not gone out yet (answers with its state: 'cancelled', or 'sent' if too late). */
router.post('/slack/pending/:id/cancel', asyncHandler(async (req: Request, res: Response) => {
  const send = cancelSend(String(req.params.id));
  if (!send) throw new AppError('Unknown send.', { code: 'NOT_FOUND', statusCode: 404 });
  res.json(createApiSuccessResponse(send));
}));

router.post('/slack/pending/:id/dismiss', asyncHandler(async (req: Request, res: Response) => {
  res.json(createApiSuccessResponse({ dismissed: dismissSend(String(req.params.id)) }));
}));

/** Moves a Jira issue to another status by name; answers with the status it came from so the UI can undo. */
router.post('/jira/:key/transition', asyncHandler(async (req: Request, res: Response) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const projectPath = readProjectPath(body.projectPath);
  const config = requireConfig(projectPath);
  if (!config.jira) throw new AppError('Jira is not set up for this project.', { code: 'WORK_NOT_CONFIGURED', statusCode: 404 });
  const to = typeof body.to === 'string' ? body.to : '';
  if (!to) throw new AppError('to is required.', { code: 'INVALID_REQUEST', statusCode: 400 });
  const key = String(req.params.key).toUpperCase();
  if (!key.startsWith(`${config.jira.projectKey}-`)) {
    throw new AppError(`Only ${config.jira.projectKey} issues can be moved here.`, { code: 'INVALID_REQUEST', statusCode: 400 });
  }
  try {
    const result = await transitionIssue(readSecrets(), key, to);
    patchSnapshot(projectPath, (snap) => {
      const task = snap.jira?.items.find((t) => t.key === key);
      if (task) {
        task.status = result.to;
        task.updated = new Date().toISOString();
      }
    });
    res.json(createApiSuccessResponse({ key, ...result }));
  } catch (error) {
    throw new AppError((error as Error).message, { code: 'JIRA_TRANSITION_FAILED', statusCode: 502 });
  }
}));

export default router;
