import Fastify from 'fastify';
import fastifyStatic from '@fastify/static';
import { createReadStream, existsSync, mkdirSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { openDb } from './db.ts';
import { Igdb } from './igdb.ts';
import { HttpError, Repo } from './repo.ts';
import type { ImportPayload } from '../shared/types.ts';

const dataDir = resolve(process.env.DATA_DIR ?? 'data');
const port = Number(process.env.PORT ?? 8080);
const webDir = resolve(import.meta.dirname, '../web');

const db = openDb(dataDir);
const { IGDB_CLIENT_ID, IGDB_CLIENT_SECRET } = process.env;
const igdb = IGDB_CLIENT_ID && IGDB_CLIENT_SECRET ? new Igdb(IGDB_CLIENT_ID, IGDB_CLIENT_SECRET) : null;
const repo = new Repo(db, igdb !== null);
const app = Fastify({ logger: { level: process.env.LOG_LEVEL ?? 'info' }, bodyLimit: 20 * 1024 * 1024 });

// Single user until stage 2 adds accounts; every repo call is already scoped by user id.
const USER_ID = 1;

type IdParams = { id: string };
type Body = Record<string, unknown>;
const id = (params: IdParams) => Number(params.id);

app.setErrorHandler((err, _req, reply) => {
  if (err instanceof HttpError) return reply.status(err.status).send({ error: err.message });
  app.log.error(err);
  const status = (err as { statusCode?: number }).statusCode ?? 500;
  return reply.status(status).send({ error: status === 500 ? 'Internal error' : (err as Error).message });
});

app.get('/api/health', { logLevel: 'warn' }, async () => ({ ok: true }));
type TodayQuery = { Querystring: { today?: string } };
// The client's local date, so the day rolls over at the user's midnight rather than the server's.
const today = (q: { today?: string }) => {
  if (!q.today || !/^\d{4}-\d{2}-\d{2}$/.test(q.today)) throw new HttpError(400, 'today=YYYY-MM-DD is required');
  return q.today;
};

app.get<TodayQuery>('/api/state', async (req) => repo.getState(USER_ID, req.query.today ?? null));
app.get('/api/settings', async () => repo.getSettings(USER_ID));
app.put<{ Body: unknown }>('/api/settings', async (req) => repo.saveSettings(USER_ID, req.body));

app.post<{ Body: Body }>('/api/groups', async (req) => repo.createGroup(USER_ID, req.body ?? {}));
app.patch<{ Params: IdParams; Body: Body }>('/api/groups/:id', async (req) => repo.updateGroup(USER_ID, id(req.params), req.body ?? {}));
app.delete<{ Params: IdParams }>('/api/groups/:id', async (req, reply) => {
  repo.deleteGroup(USER_ID, id(req.params));
  return reply.status(204).send();
});

app.post<{ Body: Body }>('/api/lists', async (req) => repo.createList(USER_ID, req.body ?? {}));
app.put<{ Body: Body }>('/api/sidebar', async (req, reply) => {
  repo.reorderSidebar(USER_ID, req.body ?? {});
  return reply.status(204).send();
});
app.patch<{ Params: IdParams; Body: Body }>('/api/lists/:id', async (req) => repo.updateList(USER_ID, id(req.params), req.body ?? {}));
app.delete<{ Params: IdParams }>('/api/lists/:id', async (req, reply) => {
  repo.deleteList(USER_ID, id(req.params));
  return reply.status(204).send();
});
app.get<{ Params: IdParams }>('/api/lists/:id/tasks', async (req) => repo.listTasks(USER_ID, id(req.params)));
app.post<{ Params: IdParams; Body: Body }>('/api/lists/:id/tasks', async (req) => repo.createTask(USER_ID, id(req.params), req.body ?? {}));
app.delete<{ Params: IdParams }>('/api/lists/:id/completed', async (req) => repo.clearCompleted(USER_ID, id(req.params)));

app.get('/api/views/important', async () => repo.importantTasks(USER_ID));
app.get('/api/views/planned', async () => repo.plannedTasks(USER_ID));
app.get<TodayQuery>('/api/views/myday', async (req) => repo.myDayTasks(USER_ID, today(req.query)));
app.get<TodayQuery>('/api/views/myday/suggestions', async (req) => repo.myDaySuggestions(USER_ID, today(req.query)));
app.get<{ Querystring: { q?: string } }>('/api/search', async (req) => repo.searchTasks(USER_ID, req.query.q ?? ''));

app.get<{ Params: IdParams }>('/api/tasks/:id', async (req) => repo.getTask(USER_ID, id(req.params)));
app.patch<{ Params: IdParams; Body: Body }>('/api/tasks/:id', async (req) => repo.updateTask(USER_ID, id(req.params), req.body ?? {}));
app.delete<{ Params: IdParams }>('/api/tasks/:id', async (req, reply) => {
  repo.deleteTask(USER_ID, id(req.params));
  return reply.status(204).send();
});
app.post<{ Params: IdParams }>('/api/tasks/:id/game-length', async (req) => {
  if (!igdb) throw new HttpError(503, 'Game lookup needs IGDB_CLIENT_ID and IGDB_CLIENT_SECRET');
  const task = repo.getTask(USER_ID, id(req.params));
  if (task.note.trim()) return task;
  try {
    return repo.fillEmptyNote(USER_ID, task.id, await igdb.lengthNote(task.title));
  } catch (err) {
    req.log.warn(`Game lookup: ${(err as Error).message}`);
    throw err;
  }
});
app.post<{ Params: IdParams; Body: Body }>('/api/tasks/:id/steps', async (req) => repo.addStep(USER_ID, id(req.params), req.body ?? {}));
app.patch<{ Params: IdParams; Body: Body }>('/api/steps/:id', async (req) => repo.updateStep(USER_ID, id(req.params), req.body ?? {}));
app.delete<{ Params: IdParams }>('/api/steps/:id', async (req, reply) => {
  repo.deleteStep(USER_ID, id(req.params));
  return reply.status(204).send();
});

app.post<{ Body: ImportPayload }>('/api/import', async (req) => repo.importData(USER_ID, req.body));
app.get<{ Querystring: { source?: string } }>('/api/import/snapshot', async (req) =>
  repo.importedSnapshot(USER_ID, req.query.source ?? 'mstodo'),
);

app.get('/api/backup', async (_req, reply) => {
  const dir = join(dataDir, 'backups');
  mkdirSync(dir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const file = join(dir, `todo-${stamp}.db`);
  db.exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`);
  const stream = createReadStream(file);
  stream.on('close', () => rmSync(file, { force: true }));
  return reply
    .header('Content-Type', 'application/vnd.sqlite3')
    .header('Content-Disposition', `attachment; filename="todo-${stamp}.db"`)
    .send(stream);
});

if (existsSync(join(webDir, 'index.html'))) {
  await app.register(fastifyStatic, {
    root: webDir,
    setHeaders: (res, path) => {
      if (/(sw\.js|index\.html|\.webmanifest)$/.test(path)) res.header('Cache-Control', 'no-cache');
      else if (/[\\/]assets[\\/]/.test(path)) res.header('Cache-Control', 'public, max-age=31536000, immutable');
    },
  });
  app.setNotFoundHandler((req, reply) => {
    if (req.url.startsWith('/api/')) return reply.status(404).send({ error: 'Not found' });
    return reply.sendFile('index.html');
  });
}

const shutdown = async () => {
  await app.close();
  db.close();
  process.exit(0);
};
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

await app.listen({ port, host: '0.0.0.0' });
