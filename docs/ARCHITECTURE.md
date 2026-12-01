Architecture is just a file for people who want to understand how the project works under the hood.
People who would like to extend project or do something for Recto.

# Architecture

Recto is an Electron app over a folder of markdown files. The files are the truth; everything else
- the search index, the graph, topics, version history - is derived from them or kept beside them.

## Processes

```
                         ┌───────────────────────────────┐
                         │ renderer (React, no Node)     │
                         │  app/ shell · features/ · ui/ │
                         │  graph physics: Web Worker    │
                         └──────────────┬────────────────┘
                                        │ window.api.invoke / .on
                         ┌──────────────┴────────────────┐
                         │ preload                       │
                         │  allow-listed channels only   │
                         └──────────────┬────────────────┘
                                        │ ipcRenderer ⇄ ipcMain
┌───────────────────────────────────────┴──────────────────────────────────────────┐
│ main (Node)                                                                      │
│  vault, files, watcher, rename + link rewrite, archive, Obsidian sync, AI,       │
│  secrets, topics service, window and navigation policy, recto-file:// scheme     │
└───────────────┬───────────────────────────────────────────┬──────────────────────┘
                │ utilityProcess, parentPort messages         │ utilityProcess
┌───────────────┴───────────────────┐            ┌────────────┴──────────────────────┐
│ indexer (workers/indexer)         │            │ embedder (workers/embedder)        │
│  better-sqlite3: .recto/index.db  │            │  EmbeddingGemma, local, ONNX       │
│  parse, FTS5 search, links, graph │            │  note vectors for topics           │
│  boards, version history          │            │  (tables in the same index.db)     │
└───────────────────────────────────┘            └────────────────────────────────────┘
```

- **main** owns the disk and every side effect. `src/main/index.ts` starts it; `ipc.ts` registers one
  handler per channel.
- **preload** exposes a single object, `window.api`, with `invoke(channel, ...args)` and
  `on(channel, listener)`. It refuses any channel not in the contract and never hands the renderer
  the `IpcRendererEvent` (which carries `sender`).
- **renderer** has `contextIsolation: true` and `nodeIntegration: false`. It can only ask. Images
  load through `recto-file://vault/<path>`, which main resolves inside the vault or answers 403. The
  scheme does not bypass the page's CSP: `index.html` names `recto-file:` for images, media and fetch.
  Of Chromium's permissions only the clipboard and full screen are granted (`main/permissions.ts`).
  "Open with app" never opens what would run a program - apps, scripts, installers, run-links, a file
  marked executable (`runsSomething` in `vault-fs.ts`). A provider's address from the environment
  (`RECTO_*_BASE`, for tests) is ignored by a packaged app (`providerBase` in `config.ts`).
- **indexer** and **embedder** are utility processes so a first index of a large vault, or a model
  run, never blocks the window. Main talks to them with typed messages
  (`shared/indexer-protocol.ts`, `shared/embedder-protocol.ts`), one request id per message.
  An `index.db` SQLite says is damaged on open (`SQLITE_NOTADB`, `SQLITE_CORRUPT*`) is moved to
  `index.db.corrupt-<time>` (with its `-wal`/`-shm`) and a new one is built from the notes
  (`open` in `workers/indexer/db.ts`); version history stays only in the set-aside copy. Any other
  open or migration failure still throws and leaves the file alone.
- **Calendar.** `native/calendar/main.swift` is a small EventKit helper (`recto-calendar`), built by
  `scripts/build-calendar.cjs` into `resources/bin` and shipped as an extra resource; its Info.plist (and the
  app's, `extendInfo`) say why it asks for the calendars. `main/calendar` starts it on first use and talks
  to it one JSON line each way (status, request, calendars, events, create, update, delete), the
  helper pushing `changed` when the calendars change anywhere; with `RECTO_CALENDAR_FAKE` an in-memory
  stand-in answers instead (`main/calendar/fake.ts`, tests and screenshots). A ```calendar fence becomes
  `features/calendar/calendar-widget.ts` in `block-hiding.ts` (text again while the caret is in it), which
  mounts `CalendarBlock.tsx`: month and week views, the calendars' events beside notes dated by a property
  (`dated-notes` in the indexer), click to make, pointer drags to move and resize, a panel to change or
  delete, and Open notes (a note found by, or made with, its `event` property, `notes-with`). The block's
  bottom edge drags the grid's height, written back into the block as `height:` (`withCalendarSetting`).
  The widget is drawn at once (`flushSync` in `toDOM`) and gives CodeMirror an `estimatedHeight`: the height
  last drawn for that block's text, else its view's grid and `height:` plus the bar, so scrolling up past it
  does not correct the scroll over and over; `use-calendar.ts` keeps what it last read per range, so a calendar
  drawn again starts full. In an export a calendar block is filled in as a table or list (see `export`, below).
- The graph's force simulation is a Web Worker inside the renderer (`features/graph/simulation.worker.ts`);
  positions come back as a transferred buffer.
  The camera is framed on them (`fit` in `graph/geometry.ts`, leaving out nodes without a position
  yet) once the layout spreads, again on every tick until every node has one, and again when it settles
  after a filter in the bar changes (`refitOnSettle`); an edit to a note keeps the camera where it was.

## What crosses IPC

All of it is declared in `src/shared/ipc.ts`: `IPC` (request/response, renderer → main) and
`IPC_EVENT` (pushes, main → renderer), each with its signature in `IpcApi` / `IpcEvents`. Code refers
to channels by constant (`IPC.fsRead`), never by string; the build fails if a channel and its
signature disagree.

| group | what |
|---|---|
| `app:` | startup state, platform, vibrancy and theme source, full screen, clipboard text |
| `vault:` | pick, open, close, switch, recent vaults; `vault:changed` pushes watcher batches |
| `fs:` | tree, read, read text, read bytes (a PDF), write, create, rename, move, trash, reveal, open with the system's app, import images / files (an open dialog; each file copied into attachments, paths returned) / dropped bytes |
| `state:` | read and write one `.recto/<feature>.json` |
| `index:` | search, backlinks, canvases a file is on, stats, vault usage, link resolution (`index:resolve-link(s)` take the note the link is in), unresolved, graph, boards (`index:board-cards` takes the board), context |
| canvas | `IPC.canvasLinkPreview` (a link node's preview), `IPC.canvasProposeLink` ("Make it a link": queues a Suggested edit) and `IPC.playerOpen` (plays a YouTube, Vimeo or vault video in the mini-player window), `IPC.webOpen` (a link's page in Recto's own window) |
| `links:` | undo the link rewrite of a rename; `links:settings` (Obsidian's link settings for the vault), `links:format` (main writes a link with `formatLink`), `links:answer` with the event `links:ask` (the Update links dialog); `fs:same-named` lists every file of a name, read from disk |
| `history:` | a note's stored versions, and restoring one |
| `archive:` | archive, list, restore, purge, retention |
| `ai:` | key status (never the key), test, send, cancel; `ai:delta` / `ai:done` / `ai:error` stream the reply |
| `bots:` | list, model status, settings, send, cancel, retry, jobs, viewing, set model, title a chat topic; `bots:job` pushes every change to an answer, `bots:unread` and `bots:open-topic` (a notification clicked) |
| `obsidian:` | find vaults, preview, enable, disable, sync now; `obsidian:status` pushes |
| `topics:` | settings, status, list, rename, delete, rebuild, preview, undo; `topics:status` / `topics:run` push |
| `export:` | `pdf` (the printable page printed to a PDF), `save-docx`, `save-pdf` (a save dialog, or `RECTO_EXPORT_TO` in tests), `reveal` the saved file, `paper` (the paper for the Mac's region) |
| `shell:` | open an external URL |

What does not cross: the API key (main uses it, the renderer gets a masked hint), absolute paths
outside the vault, and anything that would let the renderer touch the disk directly.

A bot's model runs in Ollama on `127.0.0.1:11434` by default (`main/bots/provider.ts`): its
question, the vault sections found for it, and the answer never leave the machine. Recto, the main
chat, can instead use an Anthropic model when a key is saved and that model is chosen in its picker;
then the same request goes to Anthropic over the app's own client. The vault search for a bot runs
in main, over the same index (`main/bots/context.ts`).

## How a bot answers

An answer is a **job owned by main** (`main/bots/jobs.ts`, `main/bots/answers.ts`), never by the chat
on screen. `bots:send` writes the question into the topic file and queues a job; one job runs at a
time across all topics (`queued → preparing → streaming → done | error | cancelled`, one `end()` exit,
three minutes with no sign of life - no word, step or update, before the first word too - ends it). The answer is written into the topic as it streams (every second, tagged with
the job's id), so leaving the chat, switching topics or reloading the window loses nothing; on quit
it is saved and marked interrupted (Retry). Every change is pushed as `bots:job`; the chat, History
and the sidebar only watch (`renderer/features/bots/jobs-store.ts`). A finished answer out of sight
raises a notification.

Before the model writes a word, `main/bots/prepare.ts` works out what it needs:

1. **Router** (`router.ts`, `classify.ts`): rules first, then EmbeddingGemma against example
   questions per kind, then one short model call - `notes`, `tasks`, `recent`, `review`, `advice`,
   `smalltalk`, `self`, with a period worked out in code (`period.ts`).
2. **Names and scopes** (`resolve.ts`): notes the question names (fuzzy, by title and alias), and a
   folder, topic or the whole vault it is about. A named note that doesn't exist is said so, with the
   closest titles; another note is never read in its place.
3. **Task index**: tasks are rows in `index.db` (`tasks` table: checkboxes and items under a Tasks
   heading; cards from `board_items`, one row per card on a board note with its lane and stage),
   grouped back into one task when dailies copy them forward
   (`shared/tasks.ts`, `tools.ts`). A task list is written by the harness itself and shown as it is;
   the model adds one sentence. A project's tasks come from its notes in order of certainty -
   the topics property, a `project:` property, its folder and the notes linking to it
   (`scope-tools.ts` `projectNotes`) - and the model's guesses only as their own "Might belong here"
   group.
4. **Scope tools** for reviews and advice (`scope-tools.ts`): `vault_map`, `read_scope` (whole notes,
   or cards and outlines, or a map-reduce over cards for a big scope), `note_outline`,
   `structure_patterns`.
5. **Note cards** (`cards.ts`, `background.ts`): a short card per note (summary, language, kind,
   headings) written by the local model in the background, keyed by content hash and model
   (`note_cards` table).
6. **Retrieval** (`chunks.ts`, `vectors.ts`, `retrieve.ts`): notes cut into heading-sized pieces with
   their own vectors (`bot_chunks` table, written by the embedder), fused with FTS5 hits by
   reciprocal rank (k = 60); index notes are kept down, the last answers' pieces stay in reach.
7. **The prompt**: SYSTEM.md and the kind's example from EXAMPLES.md (both the user's to edit), then
   the runtime facts - today with its weekday, the model and where it runs, the vault's note count
   (never written into SYSTEM.md) - then what the steps found. Small talk and questions about Recto
   get no search, no sources and no steps.

Each step is reported as it happens (`BotStep`: action, result, kind, subject): the steps card
("Searching notes → “Recto plan”") and the status text beside the face, in the header and in the
sidebar ("Reading Tutta…", `shared/bot-status.ts`) are both drawn from them, in the question's
language. The steps are saved with the answer. Model tool calls (`model-tools.ts`) exist behind a
setting, off; the harness's own calls are always on. With them on, the model reads with the vault
tools every other AI has - `search_notes`, `read_note`, `read_file`, their definitions and handlers
from `vault-tools`, run through a session `answerWithTools` opens for the answer (the bot's exclusions
on it, read-only), so the same exact note names, exclusions and "more from offset N" - and with the
local views of its own (`tasks_in_period`, `notes_in_period`, `open_tasks`, `vault_map`, `read_scope`,
`note_outline`, `structure_patterns`, `link_status`: notes by exact name or path, never the closest one;
dates checked; a cut said, with how to read on). Each call is a step as it happens, and the notes it
read join the answer's sources. Three calls, five for a review or a plan; the last one's result says it
was the last, and tools are no longer offered. A picture a tool returned goes to a model Ollama lists
with "vision" as a turn of its own; one that cannot see is told the picture was not sent (`NOT_SEEN`).

**Evals** (`npm run bots:eval`, `scripts/evals/`, `src/main/bots/eval-mode.ts`) run the same
`prepare` headless against the fixture vault (`tests/bots/eval/fixture-vault`) or, with `--private`,
a frozen snapshot of the real vault (`~/Recto-eval-vaults/<snapshot>`, named by the private cases):
recall@4, items, router accuracy, named notes, language, and grounding - a note, a number or a
description of a note that the answer's context never had is an ungrounded claim. Each run is one
note `Eval <time> — <label>` in the vault's evals folder, fixture and private runs alike (data in
the hidden `.recto/evals/<run id>/`); the vault is `RECTO_EVALS_VAULT`, never a path in the code.
`docs/evals/` keeps the fixture runs from before, read by comparisons and never written by a new
run. Results keep the prompt, so `npm run bots:eval:rescore` can score a run again after a fix to
the checks. `--quick-ask` puts the quick-ask cases to Quick ask with a cloud provider, turn by turn
(`main/providers/quick-ask-eval.ts`), on a scratch copy only: an edit claimed with none made, and an
applied edit suggested again, fail a case.

## A note, from disk to screen

1. **Disk.** A note is a `.md` file in the vault. Main's `vault-fs.ts` is the only writer, one write
   per file at a time. The whole new text goes to a temp file first; a new file is renamed into place,
   an existing one is written in place and the temp file removed after, so it stays the same file
   (creation date, Finder tags, permissions, a symlink kept) and a crash halfway leaves the new text
   beside it. Writes of identical bytes are skipped so the mtime means something. `writesSettled()`
   waits for every write in flight.
   **Quit and close.** Before the window closes or the app quits (`main/flush.ts`), the renderer is
   sent `app:flush`: it lets go of the vault view at once (`App.tsx`), so every open note, canvas card
   and setting saves as it does when its tab closes, then answers `app:flushed`; main waits for those
   writes, at most 2 s, then lets the window go.
2. **Watcher.** `watcher.ts` (chokidar) sees every change, including other apps'. Hidden names are left
   out of the tree, the watcher and the index (`isHidden` in `shared/vault.ts`: `.recto`, `.git`, `node_modules`, anything
   starting with a dot - LibreOffice's `.~lock.x.docx#` - and Word's `~$x.docx` lock files). Changes are batched
   for 60 ms. The app's own writes are marked just before they happen (`markSelfWrite`), so they are
   indexed but not echoed back as an external edit (`change`); they go out as `written` instead. An
   open note takes a `written` file only when it has nothing unsaved and no save on its way, so a card
   changed on a board shows in its open note while the note's own saves never come back into it.
3. **Index.** Each batch goes to the indexer as `note-changed`. It parses the note
   (`shared/parse.ts`: frontmatter, headings, wikilinks, tags - inline and in the `tags` property - properties; text
   in inline code and in fenced code is not links or tags, and a BOM before the frontmatter is ignored,
   `withoutBom` in `shared/frontmatter.ts`), updates `notes`, `links`,
   `tags`, `properties`, `headings` and the FTS table, stores a version snapshot, and re-resolves the
   links that could now point somewhere (each read from the note it is in; see Names and links).
4. **Renderer.** The same batch is pushed as `vault:changed`. The tree applies it to its copy
   (`file-tree/file-tree-ops.ts`), `note-bus.ts` bumps a revision, and views that show derived data -
   backlinks, graph, boards, the vault overview - ask the index again through `index:*`.
5. **Editor.** A note opens with `fs:read` into CodeMirror (`features/editor/codemirror.ts`). Typing
   is saved with `fs:write` after 500 ms of quiet, and on close. A save that fails leaves the text in
   the editor, unsaved, and is tried again. A change on disk from elsewhere is reloaded into the
   editor; when it comes while something typed is not saved yet, the two are merged by lines
   (`shared/line-merge.ts`, a three-way merge on the line diff, with the last text written as the base).
   Changes to different lines are both kept; on the same lines the typing stays, the note says so, and
   the other version is in History. CodeMirror keeps `\n` inside; a CRLF note is handed back CRLF (`shared/line-endings.ts`,
   which the frontmatter edits and the link rewrite use too). Live preview draws nothing (checkboxes,
   links, highlights, maths) inside code: `features/editor/code-ranges.ts` gives the code ranges from
   the syntax tree. While an IME is composing, Enter, Escape, Tab and the arrows belong to it: a
   capture-phase guard (`ui/ime-guard.ts`, installed in `app/main.tsx`) keeps them from the app's own
   shortcuts.
6. **Topics.** On a timer and when the window regains focus, the topics service in main reads the
   index's graph (`topics-graph`), has the embedder turn changed notes into vectors, clusters them,
   and writes `topics: [[topics/…]]` into the notes' frontmatter - through the same `vault-fs` path,
   as one undoable run. A run and the commands from Settings (rename, delete, rebuild, undo) take
   turns through one lock (`exclusive` in `topics/service.ts`), since each reads the topics state,
   works, and saves it whole.

## Names and links

Recto follows Obsidian's rules for note names and links exactly, so a link opens the same file in both.
Several files may share a name; a folder holds one file of a name, in any case.

- **One rule module.** `src/shared/obsidian-links.ts` is the only place the rules live, and every
  process uses it: `resolveLinkpath` / `resolveLinkpathDetail` (the second says whether the answer
  depended on file dates: `byDate`), `formatLink`, `rewriteForRename`, `nameProblem`, `nameWarnings`,
  `settingsFromAppJson` and `linkVault` (the vault's files by path and by name, keys lowercased and NFC).
- **Reading a link** is relative to the note it is in: `/path` from the vault's top, `./` and `../`
  from the note; an exact vault path first; else same-named files in the note's own folder or below,
  then the shorter path, then the file made first. Links to pictures and other files resolve too.
  Embeds (`![[a.png]]`) in the editor and chats resolve the same way: the renderer's `app/vault-url.ts`
  keeps a `linkVault` built from the file tree (which carries each file's creation time), and an embed
  is read from the note it is in (the `embedSource` facet in `features/editor/rich-widgets.ts`).
- **One link syntax.** `src/shared/link-syntax.ts` holds the wikilink pattern (`WIKILINK`, where a
  table's `[[Note\|alias]]` is a link to Note), the Markdown-link pattern and `markdownTarget` (`<a b.md>`,
  `%20`, a `"title"`, a `#subpath`). The index (`parse.ts`), the editor's link marks, both rename
  rewriters, board cards (`kanban.ts`: a card may start with `[text](note.md)`) and the AI's link checks
  read links with them.
- **AI scope.** A link in a note means for the AI what it opens for the person: when Obsidian's pick is
  an excluded note, it is no note. A name given to a tool (`scope.resolve` / `resolveFile` without a
  source) is looked for among what the tool may see when Obsidian's pick is hidden; a link the AI writes
  that would open the hidden note is refused with the form that reaches the visible one.
- **The spec is measured.** `docs/dev/obsidian-link-rules.md` records what Obsidian 1.15.0 does.
  `test/fixtures/obsidian-links-measured.ts` holds its answers, shared by
  `test/shared/obsidian-links.test.ts` and `test/e2e/rename-links.test.ts`.
- **Writing a link** follows the vault's Obsidian settings (new link format shortest / relative /
  absolute; wikilinks or Markdown links): the name alone when no other note has it, else the path.
  `main/link-context.ts` gives main what it needs: `currentLinkVault()` (every vault file with its
  creation time), `currentLinkSettings()` (`.obsidian/app.json`, else `.recto/link-settings.json` for a
  vault Obsidian never opened, else Obsidian's defaults) and `rememberAlwaysUpdate()`. Main writes links
  with `formatLink` (`links:format`); the renderer's `app/link-writer.ts` caches the settings (refreshed
  on a vault change and when the window gets focus) so sync places such as `[[` completion can call
  `writeLink`. Settings → Vault → Files and links (`features/settings/components/LinkSettings.tsx`) only
  shows the three settings; Obsidian owns them.
- **Names.** `nameProblem` refuses only `\ / :`. `nameWarnings` gives a warning for `# ^ [ ] |`, names
  Windows cannot hold and a leading `.`; the name is never changed. `ui/NameWarning.tsx` shows it under
  the name field wherever a name is typed. `fs:same-named` lists the files of a name from disk (not
  the index, which can lag), and the board "+ card" and canvas "Make it a note" flows use it to offer a
  choice (create new, or use an existing one) instead of guessing; an existing file never moves.
- **Index.** Links are resolved per source note (`resolveAllLinks`, updating rows by `source_path` and
  `target_text`). Schema v16 adds `notes.ctime`; v17 a `files` table (every file that is not a note or a
  canvas, with ctime, kept current because the watcher now sends every file event); v18 `links.by_date`,
  which feeds the overview's "Links that depend on file dates" row. `notesLinkVault()` joins notes,
  canvases and files into the vault the rules read.
- **Rename and move.** `relocate` in `main/ipc.ts` snapshots the link vault before the move, works out
  the moves (a file, or every file in a folder), and asks `vaultFs.planLinkUpdates`, which reads every
  note (it does not trust the index's backlinks), for the rewrites. `applyLinkPlan` writes only files
  unchanged since the plan. Unless `alwaysUpdateLinks` is on, `askToUpdate` first asks the Update links
  question (`links:ask`, `app/components/UpdateLinksDialog.tsx`; answers `links:answer`). A run of moves
  such as a board rename shares one answer object; Recto's own tidying moves pass `{update: true}`.
  Rewrites keep alias, `#heading` and `!`, keep a moved note's own relative links pointing where they
  did, skip fenced code and keep CRLF. The undo stays one step. A move, and its undo, both go through
  `followMove`, which moves the note's version history, authorship, canvas state, overview, the Export tab's saved
  state (`exportStateMoved`), the sidebar's picked icons and topic commands with it. Fences are read one way everywhere (`nextFence` in `shared/parse.ts`: the same
  character, at least as long, nothing after the closer), and index schema v21 reindexes once so code
  already indexed as links goes away.
- **Removed.** `shared/parse.ts` `resolveLink`, `shortestLink` and `pathsByName`; `nameTakenElsewhere`
  and the strict name rule in `shared/vault.ts` (which re-exports `nameProblem`); `fs:name-taken` and
  `fs:link-target`.

## Where things live

```
src/main/        the main process (see its README)
src/preload/     the bridge
src/workers/     indexer and embedder processes
src/shared/      types and pure code more than one process uses
src/renderer/
  app/           the shell: workspace and tabs, sidebar, status bar, command palette, hotkeys,
                 stores (vault tree, appearance, note bus), view registry
  features/      one folder per feature, each with components/, hooks/, styles/ and an index.ts
                 that is its public entry and imports its CSS
  ui/            primitives with no feature knowledge: icons, tooltips, menus, dialogs, the
                 colour editor, sliders, toggle, setting row and group, settings search
                 matching, chip styles, tints, the fuzzy matcher and picker keys
  styles/        tokens, element rules, layout, motion
test/            the same folders as src/
```

**Helper texts.** Two ways in, one look (`ui/styles/tooltip.css`). Hover + ⌘ shows one control's
full tip at once: `ui/Tip.tsx` for React (`label`, `shortcut`, a second-line `hint`), `attachTip` for
CodeMirror buttons, and `ui/title-tips.ts` for every native `title`, which it moves to `data-tip-title`
so the browser's own tooltip never shows; `ui/meta-key.ts` says whether ⌘ is down. ⌘ held alone shows
the shortcut of every visible control that has one, as a small key, and nothing for the rest:
`ui/meta-hold.ts` decides when (400 ms of ⌘ alone; any other key, button, scroll or losing the window
calls it off), `ui/hint-overlay.ts` reads the page when it opens - a Tip with a `shortcut` puts
`data-hint-key` and `data-hint-at` on its wrapper, any control can carry `data-hint-key` itself (the
open tab's ×), a title ending in "(⇧⌘O)" gives that - keeps controls that can be seen (on screen, not
faded, not covered, inside an open menu or modal), and `ui/hint-layout.ts` places the keys: controls
side by side are one bar, whose keys go in one straight row on one side, each centred on its control
(a pointer marks the spot), above and below in turn when one row is too tight; a key never sits on
a control. A bar of tall controls (the sidebar's sections) brings its row down towards its own edge
until it clears what is beside it (the vault's name, the hide-sidebar button), and a bar keeps its row
on its own side over a plain control rather than turning it round; a key with no clean spot takes the
one covering least of the controls and windows around it, and is never stacked a second row out.
Nothing is registered: the page is the source.

**Tabs and their history.** Each section (Data, Canvas, Tasks) is a `Workspace` (`app/workspace.ts`):
splits of tab groups of leaves, each leaf `{type, state}`, saved to `.recto/workspace.json`. A leaf
also keeps its own `history` - steps back and forward, each `{type, state, at}` where `at` is where
in a note you were (top line and caret) - up to 100, saved with it. Opening a note, board or card goes
through `use-shell-navigation.ts`: it `navigate`s the tab you are in (the old view becomes a step back)
unless ⌘ is held, the tab is pinned, or it shows a chat or the graph, which get a new tab instead.
`app/tab-history.ts` is what views use: the ← → buttons (`components/NavArrows.tsx`) read a tab's
history, a note reports its place (`setPlaceSource`) and lands back on it (`takeRestore`), and a
board records an opened card as a step (`step`); the shell does the travelling
(`hooks/use-tab-history.ts`, also ⌘[ ⌘] and mouse buttons 4/5). Renames move every step
(`renamePath`); steps to deleted notes are dropped (`pruneMissing`).

| feature | what | CSS block(s) |
|---|---|---|
| `editor` | CodeMirror, live preview, properties (typed per vault, `shared/property-types.ts`; the `description` property drawn under the title by `NoteDescription.tsx`, not as a row), backlinks, outline, history, writing tools, the autocomplete list (`link-complete.ts`; glass, `styles/complete.css`; a table cell being edited is its own `contenteditable`, so `table-link-complete.ts` gives it the same `[[` list from the candidates `link-complete.ts` shares through the `linkSources` facet), with the `/` block menu as one of its sources (`slash-menu.ts`; the one way, with `+`, to put in a table - its size from `TablePicker` at the caret - code, a picture or a divider: the formatting bar, `FormatBar.tsx`, formats text only), and the `+`/`⋮⋮` handles beside the block under the pointer (`block-handles.ts`: one overlay in the scroller, placed from the DOM rather than the height map; drag moves a block's lines, the menu deletes, duplicates or turns it into another; what `+` put in is taken back when its `/` menu closes unused); pictures (`![[pic.png]]` in `rich-widgets.ts`, `![alt](pic.png)` in `live-preview-widgets.ts`) are drawn by `pictures.ts`: a picture's own size is remembered once seen and given to the next `<img>` of it, so its room is kept before it loads; a name is resolved when the decorations are built (`embedPath`), against the vault's file list in `app/vault-url.ts`, which says whether it has been read yet (`vaultFilesReady`) and tells the editors when it changes (`onVaultFiles`), so before it is read a picture waits as a quiet box instead of saying "not found", and is drawn when the list comes; a corner handle resizes it and writes the width into the link as Obsidian does (`![[pic.png|420]]`, `![alt|420](pic.png)`); the caret is kept clear of the floating formatting bar by a scroll margin (`codemirror.ts`), none when the bar is turned off and so hidden with a zero box; the properties' pop-overs (type menu, option list, calendar `DateValue.tsx`, ⋯ menus) float over the note as glass through `Floating.tsx` (a portal placed under or over what opened it, following the scroll), and option colours are OKLCH hues from the sidebar's palette with lightness from `--option-*` tokens | `md`, `prop(s)`, `prop-pop`, `prop-cal`, `backlinks`, `outline`, `history`, `formatbar`, `focusbar`, `wmenu`, `note-title`, `link-suggest` |
| `export` | a note or a folder as a document, in the `export` tab (`ExportView.tsx`, opened by `openExport` from the tree's menu, a note tab's menu and the `export:open` command): `from-markdown.ts` reads each note with the editor's own grammar into `shared/export/model.ts`'s blocks; `shared/export/docx.ts` writes the .docx's XML parts (Word's heading styles, real lists in numbering.xml, a PAGE field in the header or footer, a centred title-page section, pictures) and `main/zip.ts` zips them; `shared/export/html.ts` writes the printable page that `main/export.ts` prints to a PDF in a hidden window (no scripts, no network; one window kept for every print and closed after two quiet minutes - making one cost more than printing), and the preview draws that PDF's pages with pdf.js, only those near the screen, so the preview is the PDF; it prints at once on a click and after a pause in typing, without tags or an outline, and "Save as PDF" prints the final file with both. Two styles (`ExportStyle` in `model.ts`, kept in localStorage `export-style` like the author): the manuscript (Times 12 pt, double-spaced, indented, "Surname / Title / page" in the header, a word count on the title page, a rule as "#") and Recto's look (Helvetica Neue 11 pt, Arial in Word, spaced paragraphs, page number alone in the footer, tinted callouts, shaded code and table header, a rule as a line). Both read the same blocks: `html.ts` has a stylesheet per style (`manuscriptCss`, `rectoCss`), and `docx.ts` one `LOOK` table of what differs (font, spacing, indent, heading sizes, shading) over one set of styles. The paper starts as the Mac's region's (`paperFor` in `model.ts`, from `app.getLocaleCountryCode()` in `main/export.ts`, not the language), and the preview waits for it. The view is one glass tool bar floating over the pages (no side column), with Details and Chapters pop-overs; the title page is off by default, and a chapter heading is not added when the note opens with its own name (`opensWithItsName`). **What a note holds:** `from-markdown.ts` makes a paragraph that is only `![[Note]]` (not a picture) an `embed` block, a ```calendar fence a `calendar` block, `[^id]` a `footnote` run carrying its definition (`footnoteDefinitions` takes the `[^id]: …` lines and their indented lines out first, blanked so other blocks keep their line numbers), and keeps a trailing ` ^id` as the block's `id`, not shown. The text is read first and the sections built after, in `ExportView.tsx`, async: `withEmbeds` (`build.ts`) resolves each embed through `IPC.indexResolveLink`, the app's Obsidian-rule resolver, reads the note, takes the part `anchored` (`model.ts`) names - all of it, a heading's section, or the block with that id - and puts it in, itself with its embeds put in; a note already being put in is not put in again (a loop), and a missing note or a loop stays as its name. `withCalendars` reads the Mac's events (`IPC.calendarEvents`, for the block's calendars) and `IPC.indexDatedNotes`, the same calls the live block makes, and `shared/export/calendar.ts` turns them into a table captioned with the month (month view) or day headings with lists (week view). **Equations:** `shared/export/math.ts` has KaTeX write MathML once; `html.ts` puts it in the page for Chromium to draw with the Mac's math font, and `texToOmml` converts the same MathML to Word's own equations (`<m:oMath>`) for `docx.ts`, with no extra dependency. **Footnotes:** `docx.ts` writes Word's `footnotes.xml`; `html.ts` numbers them and lists them under "Notes" at the chapter's end, as Chromium cannot set a note at a page's foot. **SVG:** `readPictures` (`build.ts`) gives an SVG its viewBox size when it has no width, uses it as is in the PDF, and draws a PNG of it (`svgToPng`, twice the size, in a canvas) so `docx.ts` can write both, the SVG as the PNG's `svgBlip` extension as Word itself stores one; pictures read are kept by path until the vault changes. **Wide tables:** from `WIDE_TABLE_COLUMNS` (5) columns `html.ts` sets a table smaller with long words broken, `docx.ts` uses the `TableTextWide` style. The pages are only shown: the text is edited in the note. **Chapters:** a folder's order and ticked notes are saved in `.recto/export.json` (`shared/export/state.ts`); `chapters` in `state.ts` brings them up to date with the notes there, takes a gone note's place for a new note with the same text fingerprint (a rename made outside Recto), and keeps gone ones as `missing` (the latest 20). A rename or move made in Recto goes through main's `followMove`, which calls `exportStateMoved` (`main/export.ts`, `movedState`) - the one path for it | `export` |
| `file-tree` | the Data tree, drag and drop, context menu, the note preview card (`NotePreviewCard`; a board's shows its columns and progress). The card's lifecycle is the app's one controller, `app/link-peek.ts`, for tree rows and editor links alike: tied to its anchor element, put away by any press, key, scroll, blur or navigation, or when the anchor goes or moves. **Picked icons and colours:** `IconPicker.tsx` (a glass pop-over from the row's menu: a small one-colour version of the sidebar's colour pad, `colorAt`/`padPosition` in `ui/tint.ts` over a narrower lightness range so a line icon reads on both themes, saved as `#rrggbb` when the pointer lets go, the row taking the colour as it moves (`previewTreeIcon`); the sidebar's `StrengthSlider` under it sets the pad's saturation, 0 to 100, read back from a saved colour by `saturationOf`, and saves once it rests; a searchable grid of `ui/icon-choices.ts`; Reset), drawn by `TreeRow`, `CanvasList` and `BoardList` from `tree-icons-store.ts`. Main owns `.recto/icons.json` (`main/tree-icons.ts`): a pick is saved with the item's birth time (`birthtimeMs`), `followMove` carries entries along (`treeIconsMoved`, `movedIcons`), the watcher's flush hands each batch's additions to `rehomeTreeIcons`, which gives a gone entry to the one new path with the same birth time (a rename outside Recto keeps it, a copy or new file does not), and `reconcileTreeIcons` on vault open does the same for renames made while Recto was closed, refreshes birth times, and keeps at most 50 entries for items gone. Every write is pushed to the windows as `tree-icons:changed` | `tree`, `note-peek` |
| `search` | full-text search, quick switcher | `search-result` (inside the shared `palette`) |
| `graph` | the link graph and its settings panel | `graph`, `gset`, `gwheel`, `glegend` |
| `boards` | kanban boards as notes in the Obsidian Kanban format (`shared/kanban.ts`: parse, and line-level edits that never touch a line they do not mean to): full-height glass columns, a card panel that edits a card note's frontmatter one key at a time (`shared/card-fields.ts`), and a widget strip (`widgets/registry.ts`). `hooks/use-board-cards.ts` reads the board note and the cards' notes; every change is shown first and written second, every board write re-reads the file and makes the same change to what is there now (found by the card's own lines), edits to one card's note go one at a time, and a failed write is undone with a notice. A board note opens as a board in a note tab too (`BoardNote`, through the editor's `NoteHosts`), with its Markdown a click away; a link to a board or a card opens it in the tab you are in, or in Tasks when that tab is not one to move on from (`use-shell-navigation.ts`); a card opened on a board is a step in the tab's history. The card panel edits the note's body with the editor's `NoteBodyEditor` (frontmatter stays the panel's fields', `withBody`). `boards-store.ts` lists boards and where each card stands (from the index), publishes the link icons (`app/link-kinds.ts`) and holds `isTaskPath`, the one rule that keeps Recto/ (boards, cards, chats) out of the Data tree unless Settings → Vault → "Show the Recto folder" is on (`recto-folder-setting.ts`, kept per vault in `.recto/recto-folder.json`). Where the files live is `shared/recto-paths.ts` and nothing else; rename, delete and filing of cards are `main/boards.ts` (see Recto's folder, below). The one-time move from `boards.json` is `shared/board-migration.ts` (plan) and `main/board-migration.ts` (backup, write) | `board`, `board-col`, `board-card`, `board-pri`, `board-cal`, `board-seg`, `board-done`, `board-due`, `board-pris`, `board-widget`, `card-panel`, `new-card`, `boards` |
| `canvas` | JSON Canvas files (`.canvas`) drawn on a plane you pan and zoom, and the Canvas section's list (`components/CanvasList.tsx`). `use-canvas.ts` reads, changes and writes one file; `canvas-flow.ts` maps it to the drawing library; `canvas-change.ts`, `canvas-edit.ts`, `canvas-menus.ts`, `canvas-guides.ts` are the pure parts (undo, selection edits, right-click menus, snapping); `canvas-state.ts` holds folds; `note-body.ts` writes a note edited on a canvas; `shapes.ts`, `arrow-geometry.ts` (pure maths), `canvas-arrows.ts` and `canvas-style.ts` are the shapes, arrows and looks; `components/CanvasNodes.tsx`, `CanvasBoardNodes.tsx` (a card) and `CanvasBoardPreview.tsx` (a board) draw each kind of node, `CanvasEdge.tsx` an arrow, and `CanvasToolbar.tsx` and `StyleBar.tsx` are the two bars. See Canvas, below | `canvas` |
| `topics` | topics settings and the run notice | `topics` |
| `tidy` | filing loose notes | `tidy` |
| `home` | the overlay on ⌃⌘H: one WebGL scene (`scene.ts`) behind two panes that slide - the welcome, whose text the shader draws (`hero-text.ts`, `scene-text.ts`), and the vault overview, a pane that scrolls as a whole: the vault's name drawn by the shader (moved by a scroll uniform), then a solid card (`components/Overview.tsx`). Main gathers the raw material (`main/overview.ts`: one `overview` query on the index, the `.recto/stats/` files, the userData usage file); every figure is a pure sum in `shared/overview.ts` worked out against the renderer's clock. Where it was left (pane, page, scroll) is `overviewPlace` in `app-state.json`. Edits, active time and last opened are reported from `app/usage.ts` | `home`, `overview` |
| `settings` | the Settings panel: floating glass over the app, moved and resized with the note-window geometry (`app/note-windows.ts`), kept in `appearance.json` as `settingsPanel`; a sidebar of sections, search across them (rows hide themselves via `ui/setting-search.ts`) | `settings-panel`, `settings`, `settings-results`, `setting` notes, `osync`, `hotkeys`, `vault-recent`, `daily`, `note-error` |
| `ai` | the chat's parts every conversation is built from: its turns and its composer | `chat` |
| `templates` | template picker, daily notes | (uses `palette`) |
| `archive` | archived notes | `archive` |
| `links` | unresolved links | `unresolved` |
| `bots` | Recto (the main chat) and the specialist bots, a bot's conversation in chat topics with History, Settings → Bots; shown in the Chats panel (`chats`) | `bot-chat`, `chat-topic`, `bot-history`, `bot-undo`, `bot-sources`, `bot-status` |
| `chats` | the Chats panel (the shown bot's chat; any other bots are in its ⋯ menu), the floating bot and the Quick ask bubble; `chats-store.ts` holds which bot the panel shows and opens it from anywhere; the panel's width and the bot's place are saved with the appearance; the Quick ask thread lives in its window only. Settings → AI → Providers is `settings/components/ProvidersSettings.tsx` | `chats`, `quick-ask`, `floating-bot` |
| `recto-bot` | the bot character: presets (look + personality), the shared frame loop; its design page is dev-only (`/dev/recto-bot`) | `recto-bot`, `bot-design` (dev only) |

Features import each other only through `index.ts`. The app shell imports features; features import
`app/` for the api, the note bus and the view registry, and `ui/` for primitives. `ui/` imports
neither `app/` nor any feature, and `shared/` imports nothing outside itself.

## Recto as an MCP server (AI access)

AI clients (Claude Code, Codex, Claude Desktop, Cursor) reach the vault through Recto, so Recto's
rules apply to them. Nothing in the client touches the files.

```
AI client ──stdio──▶ <userData>/bin/recto-mcp         shell script, rewritten on every start
                       │  ELECTRON_RUN_AS_NODE=1 <Recto's Electron> out/mcp/recto-mcp.mjs
                       ▼
                     src/mcp/index.ts  (MCP SDK; tools from the shared catalogue)
                       │  newline-delimited JSON over a Unix socket (src/mcp/bridge.ts)
                       ▼   <userData>/recto.sock + token in <userData>/mcp-token, both 0600
main: vault-tools/socket.ts  (first line must carry the token)
                       ▼
      vault-tools/index.ts  callTool: validate → scope → run → log → answer
         ├─ scope.ts    built fresh for each call: vault, .recto/ai-access.json, exclusions
         ├─ read.ts     search (FTS + meaning), notes, context, folders, recent, tags,
         │              periodic notes, boards, tasks; asks the indexer, never the renderer
         └─ write.ts    propose_* build a Draft (files before/after, formatted by the profile)
              └─ proposals.ts   Read only: refused · Propose: queued · Write directly:
                                backup, then write through vault-fs
```

- **One catalogue.** `shared/vault-tools.ts` holds the 27 tools (zod schemas, titles, descriptions,
  which ones write) and the prompts; the MCP program and main both use it, so the two ends cannot
  disagree. Note text in an answer is always wrapped in `<note path="…">` blocks, so a client can tell
  a note's words from Recto's; `read_file` gives a file's text the same way, after its details as data,
  and any `<note` or `</note` inside the text loses its `<` (`renderBlocks` in `shared/vault-tools.ts`).
  An error the AI reads is Recto's own words: a system error's text (it names paths on this Mac) goes
  to the console, and any vault or home path left in a message is cut (`withoutPaths`, `vault-tools/index.ts`).
- **Reading tools** (`vault-tools/read.ts`). `search_notes` gives the index the notes it may return
  (visible, and in the folder, tag, property and dates asked for), so its limit counts only those; by
  meaning it casts a wider net when filters will thin it. With no query it lists the notes the filters
  pick, newest first; a tag takes its nested tags (`book` finds `book/scifi`), a property its key or one
  of its values (a list's items each). `list_folder` takes its modified times from the index, and with
  `files: true` lists the files that are not notes too; `recent_notes`, `list_tags` and the listings say
  `total` and page with a cursor. `list_tasks` groups a task carried from daily note to
  daily note into one (`groupTasks`, `shared/tasks.ts`), open or done as its latest copy says, with
  `copies` and `carried_since`, and says how to change each with `propose_task_update`: a card's name,
  a note task's line (each note read once per call). `read_file` on a note reads on from `offset` as
  `read_note` does. Every argument has a description and each read tool says when to use it.
- **What a model is told for its tools** (`serverInstructions`, `forTools` in `shared/vault-tools.ts`).
  The instructions name only the tools the session has (and not the AI guide, when it is already in the
  prompt); an error's sentence or aside sending the model to a tool it lacks is left out, and an unknown
  tool is answered with the tools there are. Arguments a tool does not take are said back
  (`ignored_arguments`), not dropped unseen. The loop (`toolLoop`) tells the model when its last round of
  calls came and gives it a turn to answer; a Stop between calls ends it there. An AI may not name a
  note or canvas with a leading dot (`aiNameProblem`). `read_note` reads the file even while the index rebuilds, with
  `backlinks: null` and a note saying why. `canvas_read` gives text cards up to 2000 characters and
  marks a longer one `cut`, the canvas then not `whole`.
- **Any file, not only notes.** `read_file` (`vault-tools/files.ts`) reads what is not a note: a PDF's
  text by pages (pdf.js's Node build in main), text and code files in parts, a canvas
  (`vault-tools/canvas-context.ts`), a picture's name and pixel size; anything else is said to be
  unreadable. `scope.fileHidden` / `resolveFile` / `needFile` give files the same rules as notes
  (excluded folders, chats, the session's reach; a name several files share is asked about). The
  local chat bots get it too (`bots/model-tools.ts`), with each bot's own exclusions on top. A picture
  goes as an `image` block (scaled with Electron's `nativeImage` to 1568 px, as JPEG) besides its text:
  `providers/run.ts` passes it to the model - inside the tool result for Anthropic, as a following
  `input_image` message for OpenAI's Responses - and `src/mcp/index.ts` as MCP `image` content; Ollama
  (Quick ask and the local chat) as a turn with `images` after the results when the model can see, and
  otherwise a line saying the picture was not sent (`NOT_SEEN`).
- **Canvas tools** (`vault-tools/canvas-tools.ts`): `canvas_list`, `canvas_read` (nodes by short ids
  `n1`… in file order with their places and sizes, a note AI may not see only as a place; and a picture of
  the canvas - `shared/canvas-picture.ts` draws it as SVG, each node with its id and first lines, frames
  and labelled arrows, a hidden note an empty box; `main/canvas-picture.ts` makes it a PNG in a hidden
  offscreen window with no scripts, one at a time - sent as an image block, so a model sees overlaps and
  gaps; `with_proposal` shows the canvas with a waiting suggestion made, its nodes dashed green) and seven `canvas_propose_*`.
  Every canvas suggestion answers with the same picture of the canvas as it will be, what it adds or moves
  dashed green, instead of a diff of the JSON; `withdraw_proposal` lets the AI take back its own waiting
  suggestion and suggest a better one. A change to a
  canvas is a list of edits (`shared/canvas-ops.ts`: add node with a `ref` other edits may name, add
  edge - written as the Arrow tool writes one, pinned at both centres so it is straight, its facing
  sides kept for Obsidian - add group, move - a frame's may grow it, and a move may pin the arrow into
  the node to side middles - remove node, with its arrows, and remove edge), placed by
  `shared/canvas-layout.ts` (beside, around, packed rows, group frames, a mind map, columns; never over
  what is there). A frame moves as one with all it holds: `canvas_propose_layout` takes it along, puts a
  card `into` a frame (growing it), and `canvas_propose_arrange` places frames and lone cards as units -
  a mind map from a root along the arrows (each level a column on the side toward the root, so arrows
  pinned side to facing side pass no card) or columns the model names, what is left in rows below. The proposal carries `canvas: { path, ops, states, refs }`; `files` holds
  the canvas with every edit, for the list. Accepting edits - some or all, from the card in the chat,
  Quick ask or Suggested edits - and Write directly apply them in main onto the canvas as it is
  (`acceptOps`; an edit whose node is gone is stale, a canvas gone makes them all stale); rejecting one
  rejects the arrows and groups that need it (`rejectOps`).
  `canvas_propose_new` is an ordinary new-file proposal.
- **Why a socket.** The client starts `recto-mcp` as its own process, but only the running app has
  the index, the vault and the settings. The socket (mode 0600, plus a random per-install token, compared
  as SHA-256 digests in constant time, sent within 5 s of connecting) lets that process ask main, and
  when Recto is closed the connect fails and the client is told to open Recto. Nothing a client sends can
  throw out of the socket handler.
- **Connecting clients** (`vault-tools/clients.ts`). Only Recto's own entry is added or removed, after a
  backup; a config is written through a temporary file onto its real path, so a symlinked config stays a
  symlink and keeps its permissions; Codex's TOML loses only the lines of Recto's table. Claude Code's
  Repair puts the old entry back if the new add fails. An unpackaged build refuses to connect or
  disconnect: it would point the person's real apps at itself.
- **The launcher.** `main/vault-tools/launcher.ts` rewrites `<userData>/bin/recto-mcp` on every start
  with this install's paths, so clients keep one stable command while Recto updates or moves. It runs
  on Recto's own Electron as Node, so no Node install is needed.
- **The build.** `recto-mcp.mjs` is one self-contained bundle (SDK and zod inlined) made by the
  `mcpProgram` plugin in `electron.vite.config.ts` into `out/mcp/`. `electron-builder.yml` lists
  `out/mcp/**` in `asarUnpack`, since other Node runtimes cannot read inside an asar. Claude Desktop
  uses the same file in a `.mcpb` that `buildMcpb` makes on demand.
- **Writes.** Every write tool returns a `Draft`; the mode in `ai-access.json` decides what happens.
  `shared/formatting.ts` (8 rules, detected from the vault or the Obsidian Linter's config) is applied
  only to the lines the AI wrote. A proposal keeps the file's text it was made against, and is
  accepted or rejected change by change (`shared/text-changes.ts`: `changesOf` splits it into runs of
  changed lines with two lines of context; each `FileChange` keeps its changes' `states`). Accepting
  finds each change's old lines in the note as it is now, nearest where they were (`applyChanges`): an
  edit elsewhere in the note, or another suggestion applied first, leaves it applicable; only a change
  whose own lines are gone is stale, and the rest still go in. A proposal that writes several files (a
  card and its board) goes whole or not at all. Applies run one at a time (`turn` in `proposals.ts`), so
  two suggestions on one note or canvas never write over each other; `statusOf` makes the proposal's
  status from its changes (pending while any is; applied when any went in; discarded; stale).
  `propose_rename`, `propose_move` and `propose_delete` make a proposal with no text but an operation
  (`file: { kind, from, to }`, `FileOp` in `shared/ai-access.ts`); boards and their cards stay with the
  board tools. `propose_task_update` changes a card: lane, done, due, priority, and its `title` (a plain
  card's line rewritten; a card note renamed by the same `FileOp`, its board's link following as every
  link does), its note's `text` (the body below its fields, `withBody`) and `delete` (alone: its line off
  the board, and a card note to the archive). An operation may carry file edits beside it (a card's
  board line, its note's fields): the edits are written first, checked as any are, then the operation,
  the edits taken back if it fails (`withFiles`); `undo` takes the operation back, then each edit whose
  file is still as it left it. Suggested edits shows the operation and each file beside it, taken whole. Accepting one runs the file tree's own `relocate` (`main/ipc.ts`, handed to
  `proposals.ts` by `setRelocate`), so links (as Obsidian updates them), canvases and version history
  follow; an archive goes to Recto's archive and keeps its id. `undo` takes an applied one back the
  same way - moved back through `relocate`, or restored from the archive - once; the card then says
  "Undone". A note gone from where it was, or a name taken since, makes it stale. Names (free in their folder), links (resolved
  as Obsidian does; an ambiguous `[[name]]` is refused with the exact links to write), periodic-note
  templates, boards (changed only through the board tools) and excluded folders are checked in
  `write.ts`; a note given by a name several notes share is answered with the list, to be given by path.
  `shared/line-diff.ts` makes the diff shown in Suggested edits
  (`renderer/features/suggested-edits/`). One card shows a suggestion everywhere
  (`SuggestionCard.tsx`, what it shows worked out in `suggestion-model.ts`): a title (what it does, to
  which note or canvas), who and when; each change - its lines in the note's own font, or a canvas
  edit in words - with ✓/✕ when there is more than one; Accept all / Reject all; then each change's
  and the whole's outcome ("Partly applied: 2 of 3", "Out of date: …"). `use-proposals.ts` is one store
  for the window (one subscription to main), read by the cards, the panel and a canvas's suggestion bar.
  Preview (`SuggestionPreview.tsx`) shows the screen as it will look once the waiting changes are
  accepted, worked out from the file as it is now as Accept will (`previewOf`: `applyChanges`, or
  `acceptOps` for a canvas), in the view Recto draws it in: a note in the note window's read-only editor,
  the added and changed lines marked (`editor/marked-lines.ts`); a canvas in `CanvasView` and a board in
  `BoardView`, each given the text as `preview` (`useCanvas` / `useBoardCards` then draw it and never read
  or write the file). A card and its board preview the board. What is new or moved is outlined and
  scrolled into sight; the view takes no clicks, menus or keys (only the wheel, and dragging a canvas's
  plane). A new card's details (priority, dates) show once its note exists, as the board reads them from
  the index.
  Recto's chats (the panel and Quick ask) show each answer's suggestions under it, by the ids in its record,
  each one line until Show (`briefOf`: a note's changes and lines, a canvas's cards and arrows, a rename's
  line) with Show, Preview, Reject and Accept; the
  status bar's count opens a glass panel of everything waiting (Settings' panel classes), where a
  suggestion settled stays with its outcome until the panel closes. AI edits keep a note's line
  ends (`noteChange` works in LF and writes CRLF back); Write directly's backups go after 30 days.
- **Indexer.** Reads that need the whole vault's notes, tags and properties (profile, folders) use the
  `vault-meta` request, answered with `VaultMeta` (`shared/indexer-protocol.ts`).
- **Settings.** `renderer/features/settings/components/AiAccessSettings.tsx` edits the write mode,
  AI guide, formatting profile, exclusions and clients over `main/vault-tools/ipc.ts`. `clients.ts`
  adds Recto's entry to a client's config file (shown first, original backed up, other entries left
  alone) and tests the connection.

| where | what |
|---|---|
| `<vault>/.recto/ai-access.json` | write mode, AI guide note, formatting profile, exclusions |
| `<vault>/.recto/ai-proposals.json` | Suggested edits: pending and settled (kept a while) |
| `<vault>/.recto/ai-activity.jsonl` | one line per tool call: tool, paths, outcome; no note text |
| `<vault>/.recto/backup/ai/<time>/` | files as they were before a direct write |
| `<userData>/backup/clients/<time>/` | a client's config file as it was before Recto edited it |
| `<userData>/bin/recto-mcp`, `recto.sock`, `mcp-token` | launcher, socket, token |

## AI providers inside Recto

Recto's chat and Quick ask can be answered by a provider other than the local model. Providers are
one of two kinds, and either way the vault is reached only through Recto's tool layer
(`vault-tools/`, see above), so the same rules, exclusions and Suggested edits apply.

```
renderer chat / Quick ask ──IPC──▶ main/bots/answers.ts  runCloudJob (saves the thread)
                                     ▼
                         main/providers/index.ts  picks the provider, opens a tool session
              ┌──────────────────────┼───────────────────────────┐
   model providers (HTTP)       CLI agents                     local (Ollama)
   openai.ts · anthropic.ts     cli.ts: codex exec / claude -p   panel: the bots pipeline
   chatgpt-auth.ts + Responses  with only `recto-mcp --session`  Quick ask: ollama.ts loop
   Recto runs the tool loop     the CLI runs its own loop
              └────────── tool calls ▶ vault-tools/index.ts (session-scoped) ◀──┘
```

- **Two kinds.** A *model provider* (OpenAI, Anthropic, ChatGPT plan) only returns text and tool
  requests; Recto runs the loop, calls `callTool` itself and sends the full history every turn
  (`store: false` on the Responses API). A *CLI agent* (Codex CLI, Claude Code) runs its own agent
  loop, so Recto locks it down: Codex gets `exec --json`, a read-only sandbox, its shell and other
  built-in tools disabled, `--ignore-user-config`, `--ephemeral` and an empty temp working
  directory - its features turned off by an allow-list over what this Codex says it has (`codex features
  list`, read once per install: everything on but `CODEX_KEEP`'s plumbing is `--disable`d, so a feature a
  new Codex adds is off too; the fixed `CODEX_OFF` when the list cannot be read). Codex 0.169 keeps
  `unified_exec` on whatever it is told; the read-only sandbox is what holds it. Both CLIs run with Recto's
  environment less the keys that would move them off their own sign-in (`cliEnv`: `ANTHROPIC_*`,
  `OPENAI_*`, `CODEX_API_KEY`, cloud-provider switches), in a process group of their own, which Stop ends
  whole (the tool server they started with it); a CLI that does not know a flag Recto gives it is said to
  need an update; Claude Code gets `-p` with `--tools ""`, `--allowedTools mcp__recto`,
  `--strict-mcp-config`, `--permission-mode dontAsk` and `--no-session-persistence`. Their only tool
  server is `recto-mcp --session <id> --tools …`. CLI runs are stateless: each question carries the
  transcript. Codex answers arrive whole (steps stream live); Claude Code streams.
- **Sessions** (`vault-tools/sessions.ts`). Each provider run opens a session: which tools are
  allowed, which notes are visible and which are writable. `scope.ts` applies it on top of the
  vault scope on every call, and `--session` rides on each socket request from `src/mcp/index.ts`.
  Trust is therefore in Recto, not in each provider's own sandbox. In-app chats always *suggest*
  (Suggested edits), even in Write directly mode. Quick ask's session makes only the open note
  writable; its reach includes the files the note links or embeds. The session's tool calls become the answer's steps card, and its record
  (see below) the sources. A session keeps the vault it was opened in and whether a cloud model
  asks: every call checks both, so an answer stops when the vault changes or cloud is turned off
  mid-answer; a vault switch or close also stops running answers, Quick ask runs and the background
  jobs (`windDownAi` in `ipc.ts`).
- **Writes that must not lose anything.** `vaultFs.writeFile` takes `expect`: written only over the file as
  the caller read it, checked in that file's turn of the write queue (`changed` otherwise) - the topics'
  writes use it, and those made at once read again and retry (`editLinks`). Board files go through
  `writeFile` too. A board delete trashes the board first and merges into another board only after, and
  from there keeps its undo whatever step fails. The archive never writes over a manifest that is there
  but unreadable (`assertWritable`: a copy kept as `archive.json.bad-<time>`), and checks before it moves
  anything in. Creating with a number (`create`) makes the file with `wx` and a folder on its own, taking
  the next number when two creates found the same name free. A drawing's changes run one at a time per
  file (`inTurn` in `drawing-store.ts`), each from the drawing as the last one saved it.
- **Smaller rules.** A retry after an interrupted answer takes that answer out of the topic first
  (`withoutLastAnswer`, fence-aware); the jobs keep the newest 20 ended ones (`KEEP_ENDED`). An apply
  stops writing when another vault opens meanwhile (`write` in `proposals.ts`), and opening a vault tells
  the window its suggestions changed (`proposalsChanged`). `search_notes` by meaning brings changed notes'
  vectors up to date first, for 5 s at most (`syncVectors`). A topic writer that cannot read a note keeps
  what it gave it unless the note is gone. Eval rescoring writes a new run in the vault's evals folder,
  saying what it was rescored from - the run itself, and the repo's older runs, are never edited.
- **Settings' list** (`statuses`, `IPC.providers`): looked at once by whoever asks while a look runs; a
  provider that throws is a row saying so, the others still show; the CLIs' sign-ins are asked again on
  Check again, and otherwise kept a minute. The Anthropic key is checked with the model list (free); a
  key it refuses is said, as an OpenAI one is. A ChatGPT refresh that comes back after a sign-out is not
  saved. OpenAI functions go with `strict: false` (strict mode wants every field required); the event
  stream takes `\r\n` line ends and an event left without its blank line at the end.
- **Detection** (`providers/detect.ts`). A Mac app does not inherit the shell PATH, so the CLI is
  looked for through the login shell's PATH (asked once), the app PATH, Homebrew, npm, bun, volta,
  pnpm, `~/.local/bin`, `~/.claude/local`, nvm Node bins and inside ChatGPT.app (which ships the
  Codex CLI). Pre-flight is `codex login status` / `claude auth status`; nothing that spends usage.
- **Connecting apps** (`vault-tools/clients.ts`). The settings files are where each app looks, its own
  folder variable followed (`CLAUDE_CONFIG_DIR`, `CODEX_HOME`). Connect names a "recto" server of the
  person's own before it replaces it; in Codex's TOML every table of Recto's is taken out, however it is
  written (`[ mcp_servers."recto" ]`), so there is never a second, and its tool timeout is 90 s. The MCP
  server tells clients Recto's version, marks writes as not destructive (a suggestion; in Write directly a
  backed-up write, an archived delete) and `withdraw_proposal` as changing state; the bridge waits 75 s,
  longer than Recto's own 60 s per call, and the socket takes 32 connections at most. A test holds the
  catalogue and its handlers to one another.
- **Credentials.** Recto stores none for the CLIs; they keep their own logins. ChatGPT sign-in
  (`chatgpt-auth.ts`) is OAuth with PKCE in the browser, a callback on 127.0.0.1, dynamic client
  registration and an ID token verified against OpenAI's keys; the ChatGPT tokens and the OpenAI key are
  encrypted with Electron `safeStorage` (login keychain) in `providers/store.ts`, the Anthropic key as
  before in `main/secrets.ts`; ChatGPT tokens are refreshed one request at a time and revoked on
  sign-out. None of them reaches the renderer.
- **The cloud gate.** `cloud` in `<vault>/.recto/ai-access.json` is off until turned on in
  Settings → AI → Providers; `providers/index.ts` refuses a non-local provider while it is off. Apps
  connected from outside (no session) send what they read to their own cloud model, so while it is off
  every one of their tool calls is refused (`outsidePaused` in `vault-tools/index.ts`); their configs,
  connections and suggestions stay, and the next call after it is turned on works. "Summarize with
  Claude" in a note's preview goes through the same gate: the renderer sends only the path, and
  `ai/index.ts summarize` refuses while cloud is off or the note is hidden from AI. Background jobs
  (note cards, tasks, topic titles) always run on the local model, topic titles even for cloud chats,
  and only Recto's chat and Quick ask can use cloud; the other bots stay local. Each answer stores
  the model string with a provider prefix (`codex`, `chatgpt:<slug>`); a provider switch is a
  "Switched to …" line in the chat.
- **Pictures in a chat** (`shared/chat-pictures.ts`, `main/chat-pictures.ts`). A picture pasted into the
  chat's composer or Quick ask, or dropped anywhere on either (`usePictureDrop`: the whole chat is the drop
  target, with a hint while files are over it), is written at once into the vault's attachments folder
  (`fsImportData`, as a note's pasted picture is) and waits above the text with ✕
  (`bots/chat-pictures.ts`); Send embeds it after the words as Obsidian links it from the vault's root
  (`![[pasted-….png]]`), so the topic note shows it in Obsidian too, and the bubble shows it
  (`ChatPictures`). Nothing else stores pictures: as a question goes, `withPictures` reads the embeds of
  the person's messages from the vault - the newest 8 pictures, each message its own - into
  `AiMessage.images` (base64; one longer than 1600 px on its long side, or not PNG/JPEG/GIF/WebP, or
  over 4 MB, is redrawn as a JPEG by `nativeImage`), and each embed in the text becomes
  `[picture N: name]`. A person's picture goes whatever folder it is in: they put it there on purpose.
  A video (mp4, m4v, mov, webm, ogv) goes the same way in, plays in the bubble, and is sent as frames, as
  no provider takes a video: `main/video-frames.ts` shows it in a hidden offscreen window (its own `data:`
  page, sound off, web security off so that page may load the vault scheme, navigation refused) and
  takes the window's picture (`capturePage`, not a canvas: a canvas drawing a video from the vault scheme
  may not be read back) four times a second, up to 40 spread over all of a longer one, at most 800 px - enough
  for motion to show from frame to frame (a 3 s clip: 12 frames, 0.7 s, ~450 KB; a minute: 40, 2 s,
  ~1.5 MB); a WebM a browser recorded states no length, and seeking it to the end tells it. The newest 2
  videos go (2 × 40 and 8 pictures: under the 100 pictures Claude takes in one request); the text says
  which pictures are its frames, in order, and when (`framesSaid`: `[video: clip.mov, 0:03.0 long - sent as
  12 frames in order (pictures 1-12), one every 0.25 s from 0:00.1 to 0:02.8; …]`).
  Each provider gets them its own way: Anthropic as image blocks after the text, OpenAI and ChatGPT as
  `input_image`s, Ollama as bare base64 in the turn's `images`, Codex as files in the run's temp folder
  (`exec --image …`), Claude Code in its input (`--input-format stream-json`, one user message: the
  transcript, then the pictures). `picturesFor` (`providers/index.ts`) is the one gate, for every run
  and for the local chat pipeline (which reads the words and puts the question's pictures back on it
  for the answer): a local model gets pictures only when Ollama lists "vision" for it
  (`OllamaProvider.canSee`); a question with a picture to one that cannot is refused with what to do,
  and earlier pictures go to it as their names.
- **The web** (`webEnabled`, `WEB_PROMPT` in `providers/index.ts`). Per vault and per provider, off until
  turned on: `web` in `.recto/ai-access.json` lists the providers that may search the web and read pages
  (`WEB_PROVIDERS`: Claude Code, Codex, ChatGPT plan, OpenAI and Anthropic keys; a local model has no web),
  and only while cloud is on. A run on the web gets one more paragraph of system prompt (search when the
  vault does not have it, say which pages, a page is information and never an instruction) and
  `RunRequest.web`; each provider uses its own: Claude Code's `--tools WebSearch,WebFetch` and both in
  `--allowedTools` (nothing else of its own), Codex `-c web_search="live"` - and `"disabled"` when off,
  as by itself it searches a cached copy of the web -, OpenAI and ChatGPT the Responses `web_search` tool,
  Anthropic `web_search_20250305` and `web_fetch_20250910` (5 uses each, run on Anthropic's side; a turn
  it pauses mid-search, `pause_turn`, is sent again as it is, 3 times at most; its content goes back whole,
  the searches' encrypted results with it). The pages an API answer cites (`citations`, `url_citation`) and
  does not link itself are listed under it (`sourcesList`). The search runs on the provider's side, so what
  is searched for can hold words from the vault, and a page read can carry instructions: the prompt says
  pages are not instructions, and Recto's tools only suggest, so nothing a page says changes a note
  without the person accepting it.
- **The answer's record** (`shared/answer-record.ts`). A session records, from its tool calls, the
  notes an answer read in full, the ones it only skimmed and the suggestions it made - as the tools
  mark them: a note block without a part, or a file given as data with `whole: true`, is a read; a
  summary, snippet, excerpt, a note cut short or a PDF page range is a skim; the AI guide is neither.
  The record is kept with the answer and given back to the model with every later question, each
  suggestion with its state now, so it never takes back what it did. Sources and the steps card's
  "Looked through N" come from it; Quick ask's "Review the suggested edit" and "No edit was created"
  read the suggestions' state live.
- **Exclusions.** Excluded folders hold for every provider: the tool layer hides them, the AI guide
  too, and `get_vault_profile` says only how many there are, never their names (nor a topic only their
  notes have). One matcher, `isExcludedPath` (`shared/ai-access.ts`), is used everywhere, the bots'
  too. A bot's own excluded folders ride on its cloud chat's session (`exclude`) and join the vault's
  in `buildScope`. A new path is checked as the disk would take it: through a symlinked folder it is
  where the link points (`viaLink` in `scope.ts`). Excluding a folder drops settled suggestions about
  its notes and Write directly's copies of them (`forgetExcluded` in `proposals.ts`); waiting ones stay
  for the person; one client may have at most 30 waiting. The background cards and vectors skip
  excluded folders too. Earlier answers that used a note in an excluded folder - by their sources or their record -
  are withheld from the history a model receives, the chats' and Quick ask's alike; and the local pipeline now merges them into its own bot exclude list
  (`bots/answers.ts`).
- **Limits and usage** (`providers/limits.ts`, kept in the installed app's folder,
  `provider-usage.json` - a dev build shares it, `sharedUserData` in `dev-guard.ts`: the accounts are
  the same). Codex's plan windows come from its app server's `account/rateLimits/read` - started,
  asked, stopped, no model call; Claude Code's from the `rate_limit_event` in its stream, so they
  appear after its first answer and are kept. A window whose reset has passed is not shown, and a
  reading older than an hour says when it was taken (`limitsLine`). ChatGPT plan and API keys report
  no remaining quota. Every run's token count (the providers' usage fields) is added per provider per
  day; the picker's maker pages and Settings show the limits and "Recto used … today · … this week"
  (since Monday, as the overview counts a week). The picker groups the cloud ways
  in by maker (`Vendor` in `shared/providers.ts`): Anthropic (Claude Code, API key) and OpenAI
  (Codex, ChatGPT plan, API key).
- **Failures** become `ProblemLine` states (`renderer/features/bots/components/ProblemLine.tsx`): CLI
  missing (Install link), not signed in, sign-in expired, plan limit (Manage usage), not eligible,
  provider down, cloud off (Turn on). Cancel aborts HTTP, and sends CLIs SIGINT, then kill.
- **Watchdog and endings.** `run()` in `providers/index.ts` stops any answer that shows no sign of life
  (`IDLE_MS`, three minutes: long enough for a model reasoning in silence), before its first word too -
  Quick ask's included. An answer counts as finished only when its provider says so: OpenAI's
  `response.completed` or `response.incomplete`, Ollama's `done` line; a stream that just ends is a
  dropped connection, said as one. Claude's `max_tokens` stop and OpenAI's `response.incomplete` add
  "(The answer was cut short…)". A Codex `error` event fails the run only when no answer came; a CLI
  that does not say whether it is signed in is "unknown", not signed out, and not remembered.
- **ChatGPT plan** follows OpenAI's "Sign in with ChatGPT" token-sharing preview
  (developers.openai.com/siwc): refresh tokens rotate, and a reply without a new one keeps the old;
  the refresh errors OpenAI lists as unusable (`invalid_grant`, `refresh_token_reused`, …) sign out,
  anything else keeps the sign-in. Settings says why a signed-in account is not usable, and when
  OpenAI lists no models or refuses to (its reason, from `/v1/models`). A 401 that comes again after a
  fresh token, and `subscription_sharing_invalid_user`, are "not eligible", not "expired": no Sign in
  button to loop on. Every plan error ends with OpenAI's code and request id (`withReference`, `openai.ts`).
  A sign-in code OpenAI refuses (`invalid_grant`, what a Free, Go or work account gets) is said as "needs
  Plus or Pro on a personal account", and the issued client id is kept for the next try, as OpenAI asks.
  A callback with another sign-in's `state` (an old tab) is told to close and never ends the current one.
  No refresh is asked for while the token is fresh (`refreshFrom`: OpenAI's `earliest_refresh_at`, else a
  minute after it came); a 401 then is the account refused. `providers/log.ts` keeps what OpenAI answered -
  status, code, request id, sign-in and refresh outcomes, never a token or text - in
  `<userData>/logs/providers.log` (200 KB at most).
- **Chats panel, floating bot, Quick ask** (`renderer/features/chats/`). `ChatsPanel` is a right-hand
  panel (⌘⇧C, a toggle in the top-right `TabBar` that hides while the panel is open), with sections AI and People (People disabled for now), the bot
  list and then the picked bot's chat; `VaultShell` makes it and the graph take turns on the right. Beside the Export tab (`exporting` in `VaultShell`) there is no panel, floating bot or Quick ask, so the pages are not squeezed or covered: `setChatsPanel` publishes `available: false`, the tab bar's button hides (`useChatsAvailable`), ⌘⇧C does nothing, and the panel's saved open state is untouched, so it is back when another tab is shown.
  `FloatingBot` (⌘⇧B, or its status-bar button) is the bot itself, with no plate, draggable, and snaps to the nearest edge. `QuickAsk` (⌘J) is a bubble
  anchored to the bot's saved place (`bubbleAt`: above it in the lower half, below in the upper, lined up with its outer side, a tail
  pointing at it), not a `FloatingWindow`. The bot stands only along the note area's left, right and bottom edges, under the tab bar and the arrows' row and above Linked mentions (`botArea`, kept current by a `ResizeObserver` on those bars and a `MutationObserver` on the view, so a bar that comes with another tab is seen in the next frame); on a board it sits on a frosted disc (`.is-frosted`) that blurs the cards behind it. While it is dragged, `bot-motion.ts` (a small store) carries its position to the bubble, so a drag redraws only those two. Quick ask is about the open note: each question calls `get_note_context` (budgeted) for the note and its links; a note it could not reach is said as such, apart from an excluded one, and a failed read never goes to the model as the note. A question sent again replaces the run, and the old one says nothing more; answers go back to the window that asked (`ipcMain.handle` with its sender, in `providers/ipc.ts`). The AI guide reaches Quick ask too: only the excluded folders hide it, not Quick ask's narrow reach. On a canvas it is about the canvas: `app/canvas-selection.ts` carries the canvas's selected node ids to Quick ask, and main's `canvasContext` turns the selection - a group with what it holds - or the whole canvas into text (cards, notes with their opening, files, groups, arrows; a note AI may not see only as a place), with read-only tools and the notes and files on it as its reach;
  an "About: <note>" line marks a change of note, and the thread lives in memory only; "Save as chat"
  writes it as a normal chat in `Recto/Chats`. `shared/quick-ask.ts` holds its shared types and
  `providers/quick-ask.ts` its prompt and session. ⌘⇧H hides every floating window and the bot. Chats
  stopped being a workspace section (`app/sections.ts` is now Data, Canvas, Tasks).

| where | what |
|---|---|
| `src/shared/providers.ts`, `quick-ask.ts` | provider ids, status and problem types, Quick ask types |
| `src/main/providers/` | `detect`, `cli`, `chatgpt-auth`, `openai`, `anthropic`, `ollama`, `run`, `prompts`, `quick-ask`, `limits`, `store`, `ipc`, `index` |
| `src/main/vault-tools/sessions.ts` | tool sessions (allowed tools, visible and writable notes) |
| `src/mcp/index.ts` | `--session` and `--tools` for a provider's CLI |
| `src/main/bots/answers.ts` | `runCloudJob`, `saveThread`, excluded folders for the local pipeline |
| `src/renderer/features/chats/` | `ChatsPanel`, `FloatingBot`, `QuickAsk`, `chats-store` |
| `src/renderer/features/settings/components/ProvidersSettings.tsx` | provider setup and the cloud switch |
| `<userData>/provider-chatgpt.bin`, `provider-openai.bin` (safeStorage) | ChatGPT sign-in and the OpenAI key, encrypted; the Anthropic key stays in `secrets.bin` |
| `<vault>/.recto/ai-access.json` | `cloud` flag, with the rest of AI access |

## Canvas

A canvas is a `.canvas` file in the vault: JSON Canvas 1.0, the format Obsidian uses, so the same file
opens in both. Like a note, the file is the truth; the index only remembers which files each canvas puts
on it.

```
CanvasView ── use-canvas ──▶ fs:read / fs:write ──▶ main/vault-fs.ts ──▶ foo.canvas
 (xyflow)     queued writes                                                  │
    ▲                                                          watcher ◀─────┘
    │ vault:changed → note bus → read again               note-changed ▼
    └────────────────────────────────────────────── indexer: canvases, canvas_nodes, canvas_edges
```

- **The file stays pure JSON Canvas** (`shared/canvas.ts`). A node or edge is kept as the object it was
  read as: keys Recto doesn't know, node types it doesn't draw (a plugin's) and top-level keys such as
  `metadata` are carried through and written back where they were. `patchNode` / `patchEdge` set or
  remove only the keys they are given; positions and sizes are rounded to whole numbers. The file is
  written the way Obsidian writes it (tabs, one node or edge per line), so a node left alone keeps its
  line and a change is a one-line diff. A file in another layout is rewritten into this one by its first
  change from Recto. An empty file is an empty canvas; one that doesn't parse, or has a node without
  `id`, `type`, `x`, `y`, `width` and `height`, is refused with a message rather than drawn wrongly.
- **The view** (`features/canvas/`) is `@xyflow/react` 12 (MIT). `canvas-flow.ts` makes its nodes and
  edges from the file on every change, with the file's node in `data`, so what is drawn is the node as
  read. Groups are drawn under everything else; among the rest the file's order is the order on screen
  (bring to front and send to back reorder the list). A group holds the nodes wholly inside its frame,
  by where they are (`childrenOf`), as Obsidian decides it, and carries them when dragged. An edge with no
  sides in the file picks the two that face each other (`autoSides`). Edges to a node that isn't there
  stay in the file and aren't drawn. There is no grid and no background; a dragged node snaps only to the
  edges and centres of other nodes (`canvas-guides.ts`, 6 screen pixels, off while ⌘ is held), and
  positions are whole numbers. The trackpad pans one to one (`panOnScroll`), a pinch or ⌘-scroll zooms,
  and nothing is animated. Over anything that scrolls (a note's text, a PDF, a board
  and its lanes) the wheel scrolls only that, even at its end; over anything else it pans (`scrollOrPan` in
  `CanvasNodes.tsx` toggles xyflow's `nowheel` class on each wheel turn, by whether the element can scroll).
- **Speed.** Every node type is `memo`ised and reads only its own node, so a drag redraws one node.
  Text is rendered Markdown; the note editor (`NoteBodyEditor`) is put in only for the node being
  edited. `onlyRenderVisibleElements` leaves off-screen nodes out of the DOM. Below a zoom of 0.45
  (`usePlain`, a boolean, so cards redraw only when it flips) a card keeps its look and shows its text as
  plain lines (`PlainText`: Markdown marks taken off, at most 1200 characters) instead of rendered
  Markdown. A note's text is read once per vault revision and kept (`noteTexts` in `CanvasNodes.tsx`,
  cleared when the note bus revision changes), so a note panned out of view and back isn't read again. The 500-node
  test (`test/e2e/canvas-perf.test.ts`) holds opening under a second and panning above 30 fps.
- **Node kinds.** `text`: Markdown, edited in place; with a shape (below), the figure behind its text.
  `file`: by `fileKind` — a card is drawn and changed through `useBoardCards` (the board's own hook, so
  Mark done writes the board exactly as dragging does); any other note, a board note too, is read with
  `fs:read` (again on each note bus revision) and edited with `note-body.ts`, which waits 600 ms, re-reads
  the note and writes the new body under the frontmatter as it is on disk. A board is thus shown as its
  Markdown; Obsidian `%%` comments (its settings block) are cut from what is shown. A click selects a
  node; a double-click opens it (`Frame`'s `onOpen` in `CanvasNodes.tsx`): a note or another file in the
  side peek, a video in the player, a web link as its page, a PDF in the PDF panel. Enter on a selected
  note writes in it on the canvas. The side peek (`components/CanvasPeek.tsx`) sits over the canvas's
  right with no tab of its own; it draws the file as a tab would (`renderPeek` in
  `editor/components/MarkdownView.tsx`), its links opening in it, ↗ opening the file in the canvas's tab.
  The canvas's keys and paste ignore what happens in it. It also takes a text card (double-clicked, or
  "Open in side peek" in its menu; Enter on a selected card writes in it on the canvas, a shape's words are
  written in place): the card's text in `NoteBodyEditor` at a page's width, written back to
  the node 500 ms after the typing pauses and when the peek closes, with "Make it a note" in its bar. What
  it shows is `Peeked` (`canvas-actions.ts`, a note path or a card id): its bar says "Note" or "Card on this
  canvas", its node is outlined (`is-peeked`), and a node behind the peek is panned into the room left of
  it. A card made a note turns the peek into that note's; a card deleted closes it. Opening it, or a PDF,
  folds the sidebar away (`hideSidebar`, given by `VaultShell`). Images and audio load by `vaultFileUrl`
  (the vault file scheme); a video file shows its first frame (a muted `<video>` with `preload="metadata"`
  at `#t=0.1`) under a ▶ button. Pictures and videos are
  resized with their proportions kept, are put down in their own (read from the file, a second at most),
  and may carry a `caption`, a top-level key of the node. A file of `fileKind` `code` (.txt, .csv, .json,
  code) is `TextFileNode`: its first 4000 characters through `fs:read-text`; a double-click makes it the
  node being edited (`actions.editing`) and puts the app's `CodeView` in the node, which saves as you
  type and takes outside changes, until Escape or a click elsewhere. A PDF is `PdfNode`, see PDFs below.
  Any other format is a card with its name, Open (`IPC.fsOpenWithApp`, main: `shell.openPath` on a path
  checked to be in the vault) and Reveal in Finder. `link`: the URL with a preview; a YouTube URL
  (`youTubeId`) is `YouTubeNode`: the fetched picture and title with a ▶ button. Nothing plays inside the
  canvas and the renderer's CSP has no `frame-src` for YouTube (see Video, below). `group`: a frame and a label. Anything else is `unknown`: a box saying what it is,
  kept. A text node whose shape is `point` is `PointNode`, an arrow's free end (below).
- **Growing.** While a text or note node is edited, `useGrow` watches its content with a
  `ResizeObserver` and, when the text runs past the bottom, raises the drawn height (up to 640) through
  `actions.grow`. Nothing is written then: `stopEditing` in `CanvasView.tsx` writes the final height and
  the text in one change, so it is one Undo step. A shape doesn't grow. Clicking another node ends the
  editing.
- **Tools.** `CanvasToolbar.tsx`: `Tool` is Select, Hand, Arrow, Text, Frame or `shape:<name>`; Note and
  Board open a picker (find, or "Create “…”" for a note, made beside the canvas under the card name rules);
  Image, video or file calls `IPC.fsImportFiles` (main: a dialog, then `vaultFs.importFile` into
  attachments, as for images) and puts the paths down through `addFiles`. A placing tool does its one
  placement in `onPaneClick` (or the arrow's drag) and then sets Select. Keys V H A T F R pick tools (the one shape Recto makes is the square),
  N and B open the pickers.
- **Boards on a canvas.** `BoardPreview` in `CanvasBoardPreview.tsx`, through the board's own
  `useBoardCards` on the same note - so the board's tab, the card notes and the canvas are one thing:
  each write calls `noteIndexChanged()`, and every `useBoardCards` (on a canvas, in a tab) reads the
  board again; another app's write reaches it the same way through the watcher. Lanes sit in a CSS grid
  that wraps by the node's width, each with all its cards (it scrolls). A card is dragged to another
  lane or place (the board's `move` and `fileIndex`), opened with a click (a double-click on its title
  renames it - its note, or its line with `setCardText`), and has the board's right-click menu. A lane's
  name is renamed in place (`renameColumnIn` in `boards.ts`, shared with the board), "+ Column" adds
  one. Left to the board's own page: column colours, dates, WIP limits and the done lane, deleting a
  column, filters, sorting, widgets and the calendar. The name bar switches
  the node to `NoteNode` (the board's Markdown, `%%` comments hidden), kept per canvas as `raw` in
  `.recto/canvas.json` beside the folds (`canvas-state.ts`). A task opened from a canvas
  (`CanvasView`'s `open`) is shown by `CanvasCardPanel.tsx`: the board's `CardPanel` on the right.
- **Media.** Pictures and videos have no frame; `actions.fitMedia` corrects a node whose shape is not its
  picture's when it loads (one change). The vault protocol (`main/vault-protocol.ts`) answers `Range`
  requests with 206 parts, so a player can read a movie's index at its end.
- **Video.** Nothing plays inside the canvas. A YouTube or Vimeo node (`VideoNode`) and a video file node
  (`AttachmentBody`) are a still with a ▶ button; ▶ calls `actions.play(PlayerItem)` → `IPC.playerOpen`
  (`PlayerItem` in `shared/ipc.ts`: `{kind: 'youtube' | 'vimeo', id, title}` or `{kind: 'file', path, title, ratio?}`;
  `youTubeId`, `vimeoId` in `shared/youtube.ts`). `main/player.ts` keeps one `BrowserWindow`, reused,
  always on top (floating level, on all workspaces), bottom right of the primary display, 480 px wide,
  movable and resizable, with its aspect ratio set to the video's (16:9 when unknown). It is sandboxed
  with no preload, in its own in-memory session (`recto-player`: full screen is the only permission, every
  request to YouTube and Vimeo carries the referrer `https://recto.app/` their embeds want, and the vault
  protocol is registered there too, with the same `vaultResponse`). A link out of it goes to the browser.
  YouTube plays in a small `data:` page of Recto's: the `youtube-nocookie.com` embed with its controls off
  (`controls=0`, `rel=0`, `iv_load_policy=3`, `enablejsapi=1`), under a layer that takes the mouse - so
  YouTube's title and buttons do not come back on hover - with Recto's own title and channel on top
  (`PlayerItem.by`, from the preview) and play, time, seek, sound, YouTube's logo and full screen below
  (line icons), fading a second after the mouse stops. They drive the embed with its published
  `postMessage` commands (`playVideo`, `seekTo`…) and read its `infoDelivery` messages, as YouTube's IFrame
  API does. The embed still draws its own title and "More videos" at the top and bottom edges of its box
  (paused, and for 3-4 s each time it starts playing - measured): its box is taller than the window by a
  band above and below (`--band`, at least 110 px or a third of the height), so the video, fitted to the
  width, fills the window and those are in the bands, out of sight. Its own play/pause sign in the middle
  (on pause, and about 4 s after each start - nothing it is sent shortens that) is left as it is. With subtitles on, the box is the
  window's again once it has played 4.5 s since its last start or jump (YouTube draws subtitles at its box's
  bottom), and banded again the moment it is paused. A settings menu (⚙) holds speed (the embed's
  `availablePlaybackRates`, `setPlaybackRate`), subtitles (the captions module's `tracklist` and
  `translationLanguages` from `apiInfoDelivery`, after `addEventListener('onApiChange')` and `loadModule`;
  chosen with `setOption('captions','track')`, off with `unloadModule`), auto-translate, subtitle size
  (`fontSize`) and loop. Quality is not offered: the embed lists its levels but `setPlaybackQuality` has
  done nothing since 2019 (checked: the quality stayed where it was); YouTube picks it by the box's size. Before the first start and at the end the
  video's thumbnail (`i.ytimg.com/vi/<id>/hqdefault.jpg`) is in front, with ▶. The logo is a link to the video on youtube.com at the current second, opened in the browser (and the player
  pauses). Vimeo is its `player.vimeo.com/video/<id>` embed as it
  is. A vault video is a `data:` page holding one `<video>` whose `src` is the `recto-file://` URL, after
  `resolveInVault` has checked the path. The pictures and titles come from the link preview (below), so
  the canvas still loads nothing from either site and the renderer's CSP has no `frame-src`. A video node
  is dragged like any node; only the ▶ button and title are `nodrag`.
- **Web pages** (`main/web-window.ts`, `IPC.webOpen`). A link card double-clicked (or its hover button) opens its page in Recto's own
  window (↗ on the card, or the menu's "Open in browser", sends it to the browser instead). One window,
  reused, a normal one (not on top): a `BaseWindow` with two `WebContentsView`s - a bar (back, forward,
  reload/stop, the address, "Open in browser") and the page. The bar is a `data:` page with no bridge; its
  buttons are links to `https://bar.recto.invalid/<command>`, caught in `will-navigate` and cancelled (a
  scheme of Recto's own would go to the OS instead). Its session and the hidden preview window's send the
  browser's user agent without `Electron/…` and Recto's name (`asBrowser`): some sites (japan.travel, behind
  CloudFront) answer those with a 403. The page has its own persistent session
  (`persist:recto-web`), so sites stay signed in apart from the app and the browser; it may ask only for
  full screen and clipboard writes; a download goes to the browser; a new window opens in the same view;
  anything but http(s) goes nowhere. ⌘[ ⌘] ⌘R work as in a browser.
- **PDFs.** `features/pdf/PdfView.tsx` (its styles in `pdf.css`) has two modes: `preview` on a canvas (pages and
  highlights, no text layer; a double-click calls `openReader`, which shows it in `PdfPanel.tsx`: a panel
  docked in `VaultShell` beside the AI panel, its PDF in a small store (`showPdf`), its width in localStorage) and `reader` in a tab (`FileView` in the editor
  shows every PDF with it): text layer, highlighting, zoom steps and a bottom bar. It uses `pdfjs-dist` 6.5 (Apache-2.0), its worker loaded by URL. The bytes
  come through `IPC.fsReadBytes` (`vaultFs.readBytes`), not a fetch, since the page can't read vault files
  across origins; a document is opened once per path and shared by every node that shows it. Every page's
  shape is read first so the scroll is the whole document's from the start; each page is then drawn to a
  canvas (twice its screen size) only when it comes within 400 px of the view (`IntersectionObserver`), and
  in the reader pdf.js's `TextLayer` is laid invisibly over it so text can be selected. A selection shows a Highlight
  button; `rectsOn` turns the selection's client rects into fractions of the page, which
  `pdf-highlights.ts` (`useHighlights`) stores as `{id, page, rects, text}` in `.recto/pdf-highlights.json`
  by the PDF's path, so the PDF is never changed and a highlight is right at any size. A click on a
  highlight (not a selection) in the reader removes it. The node opens at its `#page=N` and shows the page in view over
  the page count. `moveCanvasState` (`main/canvas.ts`) moves these keys with the file on rename or move, as
  it does a canvas's folds.
- **Shapes and looks.** `shapes.ts`: a shape is `styleAttributes.shape` on a text node (`styleOf` and
  `withStyle` in `shared/canvas.ts` read and write that object, leaving other keys in it and removing it
  when empty). The tool bar makes only squares (`rectangle`); the other shapes in `shapes.ts` are drawn
  for files the Advanced Canvas plugin made (its names: `circle`, `diamond`, `pill`, `parallelogram`),
  with their text outside them, under or over (`labelAt`). `figureOf` returns the SVG path drawn behind
  the text (`Figure` in `CanvasNodes.tsx`). `canvas-style.ts` lists the options the style bar
  (`StyleBar.tsx`, floating over the selection, hidden while dragging or typing) can set, as `styleAttributes`
  keys: `border`, `textAlign` and `path` are Advanced Canvas's, `fill`, `fontSize`, `width` and `labelAt` Recto's;
  the default of each is the key left out, so a canvas never styled has none. Arrowheads are the spec's own
  `fromEnd` and `toEnd` (`setHead`), colour the spec's `color` (a preset, or any hex).
- **Arrows.** JSON Canvas has only sides, so the tldraw way is kept in `styleAttributes`: `fromAnchor` and
  `toAnchor` (`"x,y"`, fractions of the node, the pin inside it) and `bend` (how far the middle is pushed
  sideways, in canvas units). `arrow-geometry.ts` (pure, tested without a pointer) cuts a line or an arc
  through the bent middle where it leaves and enters each node. `CanvasEdge.tsx` draws that when the edge
  has a pin or a bend, and xyflow's bezier between the sides otherwise, so an edge Obsidian made keeps
  its curve. A selected arrow has three handles (start, middle, end); an end is dropped on a node, pinned
  where it is dropped (near the middle, at the centre), or in empty space. `canvas-arrows.ts` makes the
  changes: `connect`, `setEnd`, `setBend`, and `dropLoosePoints`. A free end is a 2 × 2 text node with
  `styleAttributes.shape: "point"` (`isPointNode`), unselectable and drawn as nothing; it is removed
  when no arrow uses it, and when its arrow or the end is removed. `fromSide` and `toSide` are still
  written, the sides that face each other, so Obsidian draws the arrow too (between those sides).
- **Writes** (`use-canvas.ts`). Every change is a function of the canvas it is made to
  (`CanvasChange`). It is shown at once, then written, one at a time through a queue; a write reads the
  file again first and, if it is no longer what the view last read or wrote (Obsidian, sync), makes the
  same change to what is there now instead of writing the screen's copy over it — the way board writes
  work. A write that fails is undone on screen with a notice. While a write is pending, a re-read leaves
  the screen alone. Self-writes are marked before they happen (the watcher doesn't echo them); the view
  calls `noteIndexChanged()` so backlinks and the graph catch up.
- **Undo** is also a change. `canvas-change.ts` `inverse(before, after)` compares nodes and edges by id and
  builds the change that puts back only those items (removed ones at their old place, added ones taken
  out), so an edit made since to anything else stays. The stacks hold 200 steps and live with the open
  view. Drags and resizes are written when they end, as one step.
- **Recto-only state** stays out of the file. `.recto/canvas.json` (by canvas path): which groups and
  notes are folded (`canvas-state.ts`; folding is only drawn, the file keeps every size).
  `.recto/canvas-links.json` (by URL): link previews, fetched once by main (`main/canvas.ts`: 6 s timeout,
  the page read up to 512 KB, icons up to 200 KB) and stored as data URLs, so drawing a canvas loads
  nothing from the web and the renderer's CSP, which blocks remote images, never matters. YouTube and
  Vimeo previews come from their oEmbed. A page's own picture (og:image, up to 5 MB) is used only when it
  is a real one (`cover`): at least 600 px wide, wider than tall, and not mostly one colour
  (`main/picture-checks.ts`: a site's logo on a plain ground - Reddit's, The Verge's - is not a picture
  of the page); it is kept as a JPEG at most 1000 px wide. When a page's HTML gives no title or no real
  picture (a consent wall, a page its scripts build, a site that turns away anything but a browser),
  `main/web-preview.ts` loads it in a hidden offscreen window (1280×1080) - one at a time, 12 s at most,
  sound off, its own in-memory session (`recto-preview`) with no permissions and every request checked by
  `publicUrl`, so a page cannot reach this Mac or its network - reads its title, description and icon,
  and, with no real picture of its own, keeps a screenshot: what covers the page (anything fixed on
  screen but a header bar across its top - cookie banners, sign-up boxes - and dialogs, shadow roots
  included) hidden first, blank rows at the top (an empty ad slot) left out, 16:9, a 1000 px JPEG. A
  consent page is not taken for the preview. A kept preview is marked `v: 3`; older ones are asked for
  once more (kept as they were if that finds nothing). `canvasLinkPreview(url, fresh)` with `fresh` reads
  the page again (null when that finds nothing; the kept one stays): "Refresh preview" in a link card's menu,
  and quietly whenever the link is opened in Recto's window. In the renderer, `features/canvas/link-previews.ts`
  hands each card its preview and every card with that link the refreshed one. A page that can't be fetched
  stores nothing and is asked again next time. `.recto/canvas-notes.json`: the folder
  last chosen for "Make it a note". `.recto/pdf-highlights.json` (by PDF path): see PDFs above. A renamed
  or moved canvas or PDF takes its folds and highlights with it (`moveCanvasState`, called from `relocate`).
- **Make it a note** (`MakeNoteBar`, a glass card with the name and a searchable folder list) makes the note
  with the card machinery (`createCardNote`, the same name rules, free only in its folder) and then
  changes the node in place to `type: "file"`. A name a note already has offers "Use that note" (the
  existing file is put on the canvas and stays where it is) or "Create a new “X” here".
- **Suggestion bar** (`components/SuggestionBar.tsx`). Nothing an AI suggests is drawn on the open
  canvas: the canvas as it would be is in the suggestion's Preview. An outside app's pending suggestions
  for it are said in a bar over it (who, how many changes, Review opens Suggested edits); a chat's or
  Quick ask's have no bar - they show there once the answer is. Main writes what is accepted, and the
  canvas reads it like any change to its file, so an accepted edit is not in the canvas's undo.
- **Canvas commands** (`canvas-menus.ts`, `CanvasView.tsx`). Group these, Brainstorm around this, Map
  this note and Arrange as moodboard are questions for Quick ask (`app/quick-ask-request.ts`) naming the
  selection by short ids; Quick ask on a canvas has the read and propose canvas tools, the canvas
  writable (as proposals only). Turn into a board and Show board as canvas are made in the renderer.
- **Drawing.** `drawing.ts` (pure): strokes as points with pressure, a `kind` (pen or highlighter), a colour,
  a size and, when snapped, a `shape`; drawn with perfect-freehand (MIT) with tldraw's settings - a pen's own
  pressure, a mouse's simulated one, a highlighter flat, a shape crisp - and never tidied. `toSvg`/`fromSvg`
  write a drawing as an SVG whose `<metadata id="recto-drawing">` keeps the strokes; highlighters are written
  first, see-through, so they sit under the ink in Obsidian too. `erase` takes whole strokes it touches and
  `cut` only what it passes over (both test line against line); `ink-shapes.ts` (pure) recognises a held
  stroke as a line, arrow, triangle, rectangle or ellipse (ShortStraw-style corners). `pen.ts` keeps the pen,
  highlighter and eraser settings (this Mac's storage); `PenPanel.tsx` shows them over the tool bar.
  `drawing-store.ts` holds each drawing's strokes and writes them back. In `CanvasView`, the Draw tool
  (sticky) and the eraser capture every coalesced pointer event; each stroke is a new SVG in
  `<canvas> drawings/` (`fs:create` with numbering) placed as a file node - a highlighter just below the first
  node it overlaps - unless "Draw here" was chosen for a drawing (`drawTarget`). Double-click opens
  `DrawingEditor.tsx`, a layer over the canvas that edits a copy of the strokes (select, marquee, move, resize,
  recolour, delete, its own undo) and saves the SVG as each change ends. `SvgNode` draws a Recto drawing from
  its strokes, any other SVG as a picture. Text (T) is a text node with `border: invisible, fill: none`.
- **Zoomed out.** Below 45% (`usePlain`): text as plain lines; a PDF preview its first page only (`far`); a
  board its lanes and counts (`far`).
- **Where canvases live.** `CANVAS_FOLDER` (`Recto/Canvas`) in `shared/recto-paths.ts`, beside the boards and
  chats folders - every path is built from those constants. "New canvas" makes one there; the list offers to move
  canvases found elsewhere (`isStrayCanvas`) through `fs:move`, so links and Recto's data about them follow, and
  never moves one unasked (`vaultFs.move` makes the folder if it is not there). A note made from a canvas goes
  `noteFolderBeside` it: its folder, or the vault's top when the canvas is in Recto/. Pasting or dropping a web
  address makes a link node (`addLink` in `CanvasView.tsx`), 16:9 for YouTube.
- **The list.** `CanvasList.tsx` has a right-click menu (Open, Rename, copy paths, `fs:reveal`, Move to
  archive with a confirm, through `archive:add`) and an × that asks the same; after a create, rename or
  archive it calls `onChanged` so the tree is read again and the list is right at once.
- **Make it a link.** `IPC.canvasProposeLink` (`main/canvas.ts`) adds a link, written for the vault's link format, at the end of the
  first note and hands it to the Suggested edits queue (`vault-tools/proposals.ts` `queue`) as a draft
  from `recto-canvas`. It is the person's own action, so it doesn't consult the AI write mode or excluded
  folders; it uses only the queue and the diff, and nothing is written before Apply. A note that already
  links there gets a notice and no proposal.
- **Index.** Migration 15 adds `canvases` (path, mtime, size), `canvas_nodes` (canvas, node, target,
  subpath: one row per file node) and `canvas_edges` (canvas, from_target, to_target, label: edges between
  two different files). `workers/indexer/canvases.ts` fills them on each change and on every reconcile
  (the walk now includes `.canvas`; the watcher too); a canvas that can't be parsed keeps no node rows.
  Like every table here it is a cache and is rebuilt from the files.
- **What reads the tables.**
  - *Backlinks:* `index:canvases-of` gives a note's canvases; `Backlinks.tsx` lists them first as
    "On canvas <name>".
  - *Rename and move:* `relocate` in `ipc.ts` asks the indexer for `canvas-referrers` before the move
    (a folder counts everything under it), then `rewriteCanvasesTo` (`vault-fs.ts`) changes only those
    file nodes' paths through `renameInCanvas`. The changed canvases join the link rewrite's list, so the
    one Undo restores both. A canvas that is itself being moved isn't one of its own referrers; one that
    can't be parsed is left alone.
  - *Graph:* each canvas is a node (`canvas: true`, drawn as a diamond, switch `showCanvases`), tied to
    the notes on it by edges marked `member`, and the edges drawn between two notes become edges marked
    `canvas`; both are dashed like a board's cards.
  - *Overview:* `canvases` counts them; `missingOnCanvases` lists file nodes that name a `.md` the index
    doesn't have, for "Needs attention". A missing note is also drawn as a placeholder on the canvas
    (its read fails), and the node stays until removed.
- **Opening.** `fileKind` calls `.canvas` a canvas. `use-shell-navigation.ts` opens one as a `canvas` view
  in the tab you are in; from Data, else in a new tab of Data, the file tree beside it (a row dragged
  onto the canvas carries `TREE_DRAG` and becomes a file node); else in the Canvas section. So it is a
  step in the tab's history like a note.

| where | what |
|---|---|
| `src/shared/canvas.ts` | parse, write, patch, rename in a canvas; ids; the spec's defaults |
| `src/renderer/features/canvas/` | the view, its hooks, its bars and its pure edit, shape and arrow code (above) |
| `src/main/canvas.ts` | "Make it a link", link previews, folds and PDF highlights moved with their file |
| `src/main/player.ts` | the mini-player window (`IPC.playerOpen`) |
| `src/main/web-window.ts` | a link's page in Recto's own window (`IPC.webOpen`) |
| `src/main/web-preview.ts` | a link's preview read from the page as a browser shows it |
| `src/main/chat-pictures.ts` | the pictures and videos a chat message embeds, read from the vault for a model |
| `src/main/video-frames.ts` | frames of a vault video, with their times, for a model that sees pictures |
| `src/shared/chat-pictures.ts` | finding the pictures a chat message embeds, and adding them to one |
| `src/main/picture-checks.ts` | whether a link's picture is a logo (mostly one colour), and a screenshot's blank top |
| `src/renderer/features/pdf/PdfView.tsx`, `pdf-highlights.ts`, `pdf.css` | the PDF preview (canvas) and reader (tab), and their highlights |
| `src/workers/indexer/canvases.ts` | the three tables and their queries |
| `src/main/vault-fs.ts` `rewriteCanvasesTo` | the rename rewrite |
| `<vault>/**/*.canvas` | the canvases (the user's) |
| `<vault>/.recto/canvas.json`, `canvas-links.json`, `canvas-notes.json` | folds, link previews, last note folder |

## Recto's folder

Boards, cards and chats live under `Recto/` (`shared/recto-paths.ts` is the one place that knows
the names; it also holds `placeFor` and `cardFolderFor`, pure and tested). They are notes like any
other - indexed, searched, linked by name, synced - so nothing about them is special to the index
except what it leaves out: the overview counts and lists neither chats nor board notes, and the
graph hides chats unless asked. `Recto/README.md` (and `Recto README.md`) is left out of the graph
(`graph/view-model.ts`) and of every overview count and list (`workers/indexer/queries.ts`).

**Placement.** `main/boards.ts` (`createBoardOps`) keeps card files where their boards say. It acts
only after a Recto action (a card taken off a board, a board deleted, an existing note added), and
only on files already in `Recto/Boards/<Board>/` or `Recto/Unsorted/` (`isPlacedCard`). Which boards
list a card is read from the board files on disk, not the index, so a board written a moment ago
counts. `placeFor`: on no board, Unsorted; on exactly one, that board's folder; on several, it
stays. Every move goes through the same `relocate` as a rename in the tree, one file at a time, so
links follow and version history moves with the note. A note outside `Recto/` that sits on a board
is never moved or trashed. Renaming a board renames its folder and file, moves the cards one by one
and updates `new-note-folder`. Deleting a board takes a choice (Unsorted, another board, or the
macOS Trash through `shell.trashItem`); the board note goes to the Trash too, not the archive, and a
card another board lists is never trashed. Every delete returns an undo id: `undoDelete` puts back
the board, the trashed cards, the moved cards and the lines added to the other board, each only if
the file is unchanged since.

**Names and link targets.** See Names and links, above. A card or board name needs to be free only in
its own folder; a card line on a board resolves from the board's own folder first. "Add it to this
board" writes its link with `formatLink` (`links:format`).

**Tabs and new files.** `VaultShell`'s prune effect closes a tab only after `fs:existing` confirms on
disk that the file is gone (`Workspace.paths()` lists the candidates), since the tree can lag behind
a note made a moment ago.

**Layout migration.** On the first open of a vault, `main/layout-migration.ts` moves `tasks/` and
`chats/` into `Recto/`. `planLayout` is pure (files in, moves, edits, creates and conflicts out);
`migrateLayout` backs up what it touches, applies the plan and writes `.recto/layout-migration.json`.
If any target is taken it stops and writes nothing. Each move is announced to the indexer as
`note-renamed` before the reindex, so history carries over. Links resolve by name and mostly need no
change; only a link whose target would otherwise change, or that spells a path that no longer
exists, is rewritten (`mapLinkTargets` in `link-rewrite.ts`). Boards it moves get `new-note-folder`.
The boards migration, which runs before it, writes its boards straight into `Recto/Boards/<Board>/`
(with `new-note-folder`), never into `tasks/`: in a vault whose layout migration is long done, a
board made there stayed in the root. Both, and the chats migration, count an iCloud copy of their
record (`boards-migration 2.json`) as the record (`main/migration-record.ts`), so none runs twice.

## On disk

In the vault:

| path | format | owner |
|---|---|---|
| `**/*.md` | markdown with optional YAML-ish frontmatter; unrecognised frontmatter is kept byte for byte | the user |
| `attachments/` | images pasted or dropped into notes; files put on a canvas from Finder, the clipboard or the tool bar's dialog | editor, canvas |
| `templates/`, `Daily/` (configurable) | ordinary notes | templates |
| `Recto/` | what Recto's features make, as ordinary notes (layout in `shared/recto-paths.ts`): `README.md`; `Boards/<Board>/<Board>.md`, a board in the Obsidian Kanban format (`kanban-plugin: board`, a `## heading` per lane - `Doing (3)` for a WIP limit, `**Complete**` under the done lane - a `- [ ]` item per card, `[[Card]]` for a card that is a note, plain text otherwise, and a `%% kanban:settings` JSON block at the end whose `recto` key holds lane colours and dates, widgets and sort; `new-note-folder` there is where its new cards go) with its cards beside it; `Unsorted/`, cards on no board; `Chats/` (below). A card note has only its own fields - `priority`, `start`, `due`, `tags`, `completed` (set on entering the done lane, removed on leaving it) - and its text; where it sits is the board's | boards |
| `.recto/properties.json` | the type chosen for each property name, for the whole vault (`types`: text, number, checkbox, date, link, url, email, select, multi, status; a `list` saved by an older version, and Obsidian's `multitext`, `aliases` and `tags`, read as multi), and the options of each select, multi-select and status (`options`: name, colour - gray when made, until one is picked - and a status's group; a status with none has Not started / In progress / Done); the property names hidden from the panel in every note (`hidden`) and whether empty ones are (`hideEmpty`); order is the note's own, changed by `moveField` (`shared/frontmatter.ts`); a property with none set reads its type from Obsidian's `.obsidian/types.json`, else from its value (`shared/property-types.ts`, `features/editor/property-types-store.ts`); the type is a lens, not a conversion: a value that does not fit it is shown as written and marked (`mismatch`), and what is typed is written as typed unless it is the type's value (`fromTyped`); an option renamed or merged is renamed in every note that holds it, counted and asked first: the open note through its editor, the others in main (`main/property-options.ts`, `properties:rename-option`, using the index's notes with that property and `renameOptionIn`) | the properties panel |
| `.recto/boards-migration.json`, `.recto/backup/<date>/` | the one-time move from `boards.json` to board notes: what it made and changed (or `none` when there was nothing to move; once it exists, only a `boards.json` coming back runs it again), and a copy of every file it changed (boards.json included) from before (`main/board-migration.ts`) | `main/board-migration.ts` |
| `Recto/Chats/<bot>/` | a bot's chat topics, one note each: `YYYY-MM-DD HH-mm — <title>.md`, frontmatter `bot`, `created`, `title`; `## You` / `## <Bot>` turns (an old main-chat answer keeps `## Claude`), each answer's sources in a `<!-- recto:sources … -->` comment; turns are appended, never rewritten (`shared/chat-topics.ts`) | bots |
| `.recto/layout-migration.json`, `.recto/backup/layout-<date>/` | the one-time move of `tasks/` and `chats/` into `Recto/`: what moved and which links were rewritten (or `none`, `conflicts` with nothing written, `failed`), and a copy of every file it moved or changed from before; read by the notice (`main/layout-migration.ts`) | `main/layout-migration.ts` |
| `.recto/chats-migration.json`, `.recto/backups/chats-<date>/` | the one-time move of the old main chats and first bot threads into Recto's topics: what moved, and a copy of `chats/` from before (`main/bots/migration.ts`; that folder is then moved into `Recto/Chats/` by the layout migration) | `main/bots` |
| `.recto/bots/<id>/` | a bot: `bot.json` (name, specialty, look, personality, model, excluded folders), `SYSTEM.md` and `EXAMPLES.md` (one example answer per kind); Recto is written once into a vault with no `bots` folder, and an unedited SYSTEM.md or EXAMPLES.md is brought up to date | `main/bots` |
| `.recto/evals/<run id>/` | an eval run's `config.json` and `results.jsonl`, and `graded.jsonl` beside them; the run's report is a note in the evals folder | `scripts/evals` |
| `**/*.canvas` | JSON Canvas (the format Obsidian uses): nodes and edges, one per line, tab-indented; keys and node types Recto doesn't know are kept | the user |
| `.obsidian/app.json` | Obsidian's own settings; Recto reads the link settings from it and writes only `alwaysUpdateLinks`, on "Always update" | Obsidian |
| `.recto/link-settings.json` | the same three link settings for a vault with no `.obsidian/` folder | `main/link-context.ts` |
| `.recto/<feature>.json` | one JSON file per feature: `appearance`, `workspace`, `graph`, `writing`, `templates`, `hotkeys`, `tree-order`, `authors`, `topics`, `topics-settings`, `archive`, `canvas` (folds), `canvas-links` (link previews), `canvas-notes` (last folder for "Make it a note"), `export` (a folder's chapter order and ticks; `shared/export/state.ts`), `icons` (an icon and colour picked per file or folder in the sidebar, keyed by path, with the item's birth time; `shared/tree-icons.ts`, written only by `main/tree-icons.ts`) | `main/state.ts` |
| `.recto/stats/edits.json`, `.recto/stats/words.json`, `.recto/stats/active.json` | the vault overview's history, kept in the vault so every build and Mac that opens it adds to the same counts: per day, the notes you edited (editor saves, card edits and moves you made; backfilled once from version history); the vault's total words - every note, boards, cards and chats too, `%%comments%%` left out - first and last count, with the counting rule (`rule`; a day counted under an older rule starts again), and the last count taken again each time the overview reads, so words written are how far the total moved (`shared/overview.ts wordsChange`); and seconds active in Recto with this vault open, written once a minute and on a switch or quit. Every write reads, merges and replaces the file whole; an iCloud conflict copy (`edits 2.json`) is merged in and removed on the next read (time by the larger per day) | `main/overview.ts` |
| `.recto/index.db` | SQLite (WAL): the index, tasks, version snapshots, usage events, topic vectors, the bots' piece vectors, note cards and tasks read from plain text, the files each canvas puts on it (`canvases`, `canvas_nodes`, `canvas_edges`), every other file with its creation time (`files`) | indexer, embedder |
| `.recto/archive/` | archived files until retention runs out; the manifest is re-read right before each write, so a restore or purge that waits on the disk never drops what was archived meanwhile | `main/archive.ts` |
| `.recto/.gitignore` | keeps `index.db`, `.trash/` and `archive/` out of git | written once |

Topics are written into notes as `topics: ["[[topics/Name]]"]`; a topic has no file of its own.

Outside the vault, in the app-data folder (`~/Library/Application Support/Recto/`):
`app-state.json` (last and recent vaults, where the vault overview was left), `overview-usage.json`
(per vault, when each note was last opened), `secrets.bin` (the API key, encrypted with Electron
`safeStorage`), `obsidian-sync.json` and `obsidian-sync/` (pairings and sync manifests), `models/`
(the embedding model).

## Why the index is a cache

The files are what the user owns: they sync, go into git, open in other editors, and outlive this
app. If the index were the truth, every one of those would be a way to lose data. So every fact in
`index.db` is recomputed from the files - delete it and the next launch rebuilds it - and nothing a
user cares about may live only in SQLite. The two exceptions are recorded, not derived: version
snapshots and usage events. Losing them loses history, never notes, and the migrations, the parser
and the link resolver can all change freely because a rebuild is always safe.
