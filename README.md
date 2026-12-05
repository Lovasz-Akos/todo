# Todo

A self-hosted personal to-do app: groups → lists → tasks, with steps, notes, stars and due dates. It's a Node/TypeScript server with SQLite and a React PWA, so Windows and Android install it from the browser as an app.

- **Big checkbox target:** the left 60 px of every task row ticks the task. Clicking anywhere else on the row opens it.
- **Side-panel details:** clicking a task opens its details beside the list, never in a modal, and the list stays usable. On a phone the panel docks to the bottom half of the screen.
- **Editing in the panel only:** a task title is never edited inline in the list. Title, steps, due date, list and note are edited in the panel, and the note autosaves.
- **My Day:** the opening page. It holds the tasks you pick for today and starts empty each morning, at your local midnight. Unfinished tasks stay in their own lists and show up the next day under Suggestions, next to tasks that are due today, overdue or due this week.
- **Sidebar:** My Day, Important and Planned views, search, lists and collapsible groups. Drag lists and groups to reorder them, and drop a list on a group to move it in. With a mouse, just drag; on a touchscreen, press and hold first.
- **Settings (gear button):** theme, accent colour, animation level, confetti and completion sounds. They're stored on the server, so every device shares them.
- **List options (`⋯` menu):** show or hide completed tasks, sort by importance, due date, title or newest first, rename, move to a group, delete.

## Run locally

```powershell
docker compose up -d --build
```

Open http://localhost:8080. Data lives in the `todo-data` Docker volume, which survives rebuilds. Set `TODO_PORT` to use a port other than 8080.

To develop without Docker (Node 22.13+), run `npm install` and then `npm run dev`. This starts the API on :8080 and Vite on :5173, and the API keeps its data in `./data`.

## Deploy on the server (Dockge)

Every push to `main` makes GitHub Actions build an amd64 + arm64 image and publish it to `ghcr.io/lovasz-akos/todo:latest`. A `v1.2.3` tag also publishes `1.2.3` and `1.2` tags.

1. In Dockge, create a stack from [deploy/compose.yaml](deploy/compose.yaml).
2. If the GitHub repo is private, its image is private too. Either make the package public (GitHub → Packages → todo → Package settings), or run `docker login ghcr.io` once on the server with a personal access token that has `read:packages`.
3. Point Caddy at it:

   ```
   todo.example.com {
       reverse_proxy localhost:8080
   }
   ```

To update, press **Update** in Dockge: it pulls the newest `:latest` and recreates the container. The volume keeps the data.

Android only offers "Install app" over HTTPS, which Caddy provides. On Windows, open the site in Edge or Chrome and choose *Install*.

> There are no accounts yet (stage 2), so anyone who can reach the port can use the app, including `/api/backup`. Keep it behind the VPN.

## Import from Microsoft To Do

Run the import on the Windows PC that has the To Do desktop app. It finds the app's database under `%LOCALAPPDATA%\Packages\Microsoft.Todos_8wekyb3d8bbwe\…\todosqlite.db` and copies it, with any `-wal`/`-shm` files, to a temp folder. It opens only that copy, read-only, so the original is never touched.

```powershell
npm install
node scripts/import-mstodo.mjs --dry-run
node scripts/import-mstodo.mjs --url https://todo.example.com
```

`npm run import:mstodo -- --url …` works too.

- Without `--url` it targets `http://localhost:8080`.
- `--include-completed` also imports completed tasks. It's off by default.
- `--db <path>` picks a specific database if there's more than one account.

It imports groups, lists (with their sort order and show-completed setting), and open tasks with their title, star, due date and note. Each task's steps come with their done state. Notes come from `original_body_content`, and their Windows line endings are converted to `\n`.

After the import it reads everything back. It prints per-list counts against the source and checks every task's title, note, star, due date, status and steps. Re-running is safe: anything already imported is skipped, so you can run it again later with `--include-completed`.

Not imported: reminders, recurrence (one weekly task), My Day and list sharing. Those features come in later stages.

## Backup

The database is one SQLite file, `/data/todo.db`, in the volume. `/api/backup` returns a consistent snapshot (made with `VACUUM INTO`), so a backup is one request:

```powershell
curl.exe -o todo-backup.db https://todo.example.com/api/backup
```

To restore, stop the stack, copy the file into the volume as `todo.db`, and start the stack again:

```powershell
docker compose stop
docker compose cp todo-backup.db todo:/data/todo.db
docker compose run --rm --user root todo chown node:node /data/todo.db
docker compose start
```

## Layout

| Path | What |
| --- | --- |
| `src/server/` | Fastify API. `db.ts` holds the schema and migrations (`PRAGMA user_version`), and `repo.ts` the queries. |
| `src/web/` | React PWA |
| `src/shared/types.ts` | Types shared by API and UI |
| `public/` | Manifest, service worker, icons (`node scripts/make-icons.mjs` regenerates the PNGs) |
| `scripts/import-mstodo.mjs` | The To Do importer |

The schema is ready for stage 2. It already has a `users` table, `owner_id` on groups and lists, `created_by` on tasks, and a `list_members` table for shared lists. Every query is scoped to a user, which is hard-coded to user 1 until accounts exist.
