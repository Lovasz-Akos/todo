#!/usr/bin/env node
// One-time import from the Microsoft To Do desktop app's local SQLite database.
// Usage: node scripts/import-mstodo.mjs [--url http://localhost:8080] [--db <todosqlite.db>] [--include-completed] [--dry-run]

import { DatabaseSync } from 'node:sqlite';
import { copyFileSync, existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const SOURCE = 'mstodo';

// PowerShell drops the `--` in `npm run import:mstodo -- --url X`, so npm keeps the flags as its own config
// and passes only the bare values; read them back from npm's environment and accept a bare URL.
function parseArgs(argv) {
  const env = process.env;
  const args = {
    url: env.npm_config_url ?? 'http://localhost:8080',
    db: env.npm_config_db ?? null,
    includeCompleted: env.npm_config_include_completed === 'true',
    dryRun: env.npm_config_dry_run === 'true',
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--url') args.url = argv[++i];
    else if (/^https?:\/\//.test(a)) args.url = a;
    else if (a === '--db') args.db = argv[++i];
    else if (a === '--include-completed') args.includeCompleted = true;
    else if (a === '--dry-run') args.dryRun = true;
    else if (a === '--help' || a === '-h') {
      console.log('node scripts/import-mstodo.mjs [--url http://localhost:8080] [--db <todosqlite.db>] [--include-completed] [--dry-run]');
      process.exit(0);
    } else throw new Error(`Unknown argument ${a}`);
  }
  args.url = args.url.replace(/\/+$/, '');
  return args;
}

function findDatabase() {
  const root = join(process.env.LOCALAPPDATA ?? '', 'Packages', 'Microsoft.Todos_8wekyb3d8bbwe', 'LocalState', 'AccountsRoot');
  if (!existsSync(root)) throw new Error(`No To Do data at ${root}; pass --db`);
  const found = readdirSync(root)
    .map((d) => join(root, d, 'todosqlite.db'))
    .filter(existsSync);
  if (found.length !== 1) throw new Error(`Found ${found.length} To Do databases under ${root}; pass --db\n${found.join('\n')}`);
  return found[0];
}

// The original is never opened: the database and its WAL/SHM side files are copied and only the copy is read.
function copyToTemp(dbPath) {
  const dir = mkdtempSync(join(tmpdir(), 'todo-import-'));
  const target = join(dir, 'todosqlite.db');
  copyFileSync(dbPath, target);
  for (const suffix of ['-wal', '-shm']) {
    if (existsSync(dbPath + suffix)) copyFileSync(dbPath + suffix, target + suffix);
  }
  return { dir, target };
}

const live = (alias) => `coalesce(${alias}.deleted, 0) = 0 AND coalesce(${alias}.delete_after_sync, 0) = 0`;
const byPosition = (a, b) => (a.position ?? '').localeCompare(b.position ?? '') || a._id - b._id;
const normaliseNote = (s) => (s ?? '').replace(/\r\n?/g, '\n');
const isCompleted = (status) => status === 'Completed';
const SORTS = { STORED_POSITION: 'manual', BY_IMPORTANCE: 'importance', BY_DUE_DATE: 'due', ALPHABETICALLY: 'title', BY_CREATION_DATE: 'created' };

function dateOnly(value) {
  const m = /^(\d{4}-\d{2}-\d{2})/.exec(value ?? '');
  return m ? m[1] : null;
}

function isoOrNull(value) {
  if (!value) return null;
  return /^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T00:00:00.000Z` : value;
}

function readSource(db, includeCompleted) {
  const groups = db.prepare(`SELECT * FROM groups g WHERE ${live('g')}`).all().sort(byPosition);
  const folders = db
    .prepare(`SELECT * FROM task_folders f WHERE ${live('f')}`)
    .all()
    .sort((a, b) => (b.is_default ?? 0) - (a.is_default ?? 0) || byPosition(a, b));
  const folderIds = new Set(folders.map((f) => f.local_id));
  const groupIds = new Set(groups.map((g) => g.local_id));

  const tasks = db
    .prepare(`SELECT * FROM tasks t WHERE ${live('t')}`)
    .all()
    .filter((t) => folderIds.has(t.task_folder_local_id) && (includeCompleted || !isCompleted(t.status)));
  const taskIds = new Set(tasks.map((t) => t.local_id));
  const steps = db
    .prepare(`SELECT * FROM steps s WHERE ${live('s')}`)
    .all()
    .filter((s) => taskIds.has(s.task_local_id));

  const stepsByTask = new Map();
  for (const s of steps.sort(byPosition)) {
    const list = stepsByTask.get(s.task_local_id) ?? [];
    list.push(s);
    stepsByTask.set(s.task_local_id, list);
  }

  const tasksByFolder = new Map();
  for (const t of tasks.sort(byPosition)) {
    const list = tasksByFolder.get(t.task_folder_local_id) ?? [];
    list.push(t);
    tasksByFolder.set(t.task_folder_local_id, list);
  }

  return {
    source: SOURCE,
    groups: groups.map((g, i) => ({ externalId: g.local_id, name: g.name, position: i + 1, collapsed: g.is_expanded === 0 })),
    lists: folders.map((f, i) => ({
      externalId: f.local_id,
      groupExternalId: groupIds.has(f.group_local_id) ? f.group_local_id : null,
      name: f.name,
      position: i + 1,
      showCompleted: !!f.show_completed_tasks,
      sortBy: SORTS[f.sorting_order] ?? 'manual',
    })),
    tasks: folders.flatMap((f) =>
      (tasksByFolder.get(f.local_id) ?? []).map((t, i) => ({
        externalId: t.local_id,
        listExternalId: f.local_id,
        title: t.subject ?? '',
        note: normaliseNote(t.original_body_content),
        important: t.importance === 100,
        dueDate: dateOnly(t.due_date),
        completed: isCompleted(t.status),
        completedAt: isCompleted(t.status) ? isoOrNull(t.completed_datetime) : null,
        createdAt: isoOrNull(t.created_datetime),
        position: i + 1,
        steps: (stepsByTask.get(t.local_id) ?? []).map((s, j) => ({
          externalId: s.local_id,
          title: s.subject ?? '',
          completed: !!s.completed,
          position: j + 1,
          createdAt: isoOrNull(s.created_datetime),
        })),
      })),
    ),
  };
}

// Counted straight from the source with SQL, independently of the payload built above.
function sourceCounts(db, includeCompleted) {
  const rows = db
    .prepare(
      `SELECT f.local_id AS id,
         sum(CASE WHEN t.status != 'Completed' THEN 1 ELSE 0 END) AS open,
         sum(CASE WHEN t.status = 'Completed' THEN 1 ELSE 0 END) AS completed
       FROM task_folders f JOIN tasks t ON t.task_folder_local_id = f.local_id AND ${live('t')}
       WHERE ${live('f')} GROUP BY f.local_id`,
    )
    .all();
  const steps = db
    .prepare(
      `SELECT t.task_folder_local_id AS id, count(*) AS steps, sum(CASE WHEN s.completed = 1 THEN 1 ELSE 0 END) AS done
       FROM steps s JOIN tasks t ON t.local_id = s.task_local_id AND ${live('t')}
       JOIN task_folders f ON f.local_id = t.task_folder_local_id AND ${live('f')}
       WHERE ${live('s')} ${includeCompleted ? '' : "AND t.status != 'Completed'"}
       GROUP BY t.task_folder_local_id`,
    )
    .all();
  const counts = new Map(rows.map((r) => [r.id, { open: r.open, completed: includeCompleted ? r.completed : 0, steps: 0, stepsDone: 0 }]));
  for (const s of steps) {
    const c = counts.get(s.id) ?? { open: 0, completed: 0, steps: 0, stepsDone: 0 };
    c.steps = s.steps;
    c.stepsDone = s.done;
    counts.set(s.id, c);
  }
  return counts;
}

async function call(method, url, body) {
  const res = await fetch(url, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${url} failed: ${res.status} ${text}`);
  return JSON.parse(text);
}

function compareTasks(payload, snapshot) {
  const problems = [];
  const byId = new Map(snapshot.map((t) => [t.externalId, t]));
  for (const t of payload.tasks) {
    const got = byId.get(t.externalId);
    if (!got) {
      problems.push(`missing task "${t.title}"`);
      continue;
    }
    for (const key of ['listExternalId', 'title', 'note', 'important', 'dueDate', 'completed']) {
      if (got[key] !== t[key]) problems.push(`"${t.title}": ${key} differs (${JSON.stringify(got[key])} vs ${JSON.stringify(t[key])})`);
    }
    const want = t.steps.map((s) => `${s.externalId}|${s.title}|${s.completed}`).join('\n');
    const have = got.steps.map((s) => `${s.externalId}|${s.title}|${s.completed}`).join('\n');
    if (want !== have) problems.push(`"${t.title}": steps differ`);
  }
  return problems;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const original = args.db ?? findDatabase();
  const { dir, target } = copyToTemp(original);
  console.log(`Copied ${original}\n    -> ${target} (opened read-only)`);

  try {
    const db = new DatabaseSync(target, { readOnly: true });
    const payload = readSource(db, args.includeCompleted);
    const counts = sourceCounts(db, args.includeCompleted);
    db.close();

    const stepTotal = payload.tasks.reduce((n, t) => n + t.steps.length, 0);
    console.log(
      `Source: ${payload.groups.length} groups, ${payload.lists.length} lists, ${payload.tasks.length} tasks` +
        ` (${args.includeCompleted ? 'including' : 'excluding'} completed), ${stepTotal} steps`,
    );
    console.log(`Target: ${args.url}`);

    if (args.dryRun) {
      for (const l of payload.lists) {
        const c = counts.get(l.externalId) ?? { open: 0, completed: 0, steps: 0 };
        console.log(`  ${l.name}: ${c.open} open${args.includeCompleted ? `, ${c.completed} completed` : ''}, ${c.steps} steps`);
      }
      console.log('Dry run: nothing was sent.');
      return;
    }

    const result = await call('POST', `${args.url}/api/import`, payload);
    console.log(`Created ${JSON.stringify(result.created)}; already present ${JSON.stringify(result.skipped)}`);

    const snapshot = await call('GET', `${args.url}/api/import/snapshot?source=${SOURCE}`);
    const got = new Map();
    for (const t of snapshot) {
      const c = got.get(t.listExternalId) ?? { open: 0, completed: 0, steps: 0, stepsDone: 0 };
      if (t.completed) c.completed++;
      else c.open++;
      c.steps += t.steps.length;
      c.stepsDone += t.steps.filter((s) => s.completed).length;
      got.set(t.listExternalId, c);
    }

    const rows = payload.lists.map((l) => {
      const want = counts.get(l.externalId) ?? { open: 0, completed: 0, steps: 0, stepsDone: 0 };
      const have = got.get(l.externalId) ?? { open: 0, completed: 0, steps: 0, stepsDone: 0 };
      if (!args.includeCompleted) have.completed = 0;
      const group = payload.groups.find((g) => g.externalId === l.groupExternalId);
      const ok = ['open', 'completed', 'steps', 'stepsDone'].every((k) => want[k] === have[k]);
      return {
        list: group ? `${group.name} / ${l.name}` : l.name,
        open: `${have.open}/${want.open}`,
        ...(args.includeCompleted ? { completed: `${have.completed}/${want.completed}` } : {}),
        steps: `${have.steps}/${want.steps}`,
        'steps done': `${have.stepsDone}/${want.stepsDone}`,
        match: ok ? 'yes' : 'NO',
      };
    });
    console.log('\nPer-list counts (imported / source):');
    console.table(rows);

    const problems = compareTasks(payload, snapshot);
    const countsOk = rows.every((r) => r.match === 'yes');
    if (problems.length) {
      console.log(`${problems.length} field mismatches:`);
      for (const p of problems.slice(0, 30)) console.log(`  ${p}`);
    }
    if (countsOk && !problems.length) {
      console.log('Verified: every list matches the source, and every task\'s title, note, star, due date, status and steps match.');
    } else {
      process.exitCode = 1;
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(err.message ?? err);
  process.exit(1);
});
