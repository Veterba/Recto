import fs from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'
import { getSnapshot, listSnapshots, moveSnapshots, pruneSnapshots, takeSnapshot } from './snapshots'
import { parseNote } from '../../shared/parse'
import { resolveLinkpath, resolveLinkpathDetail } from '../../shared/obsidian-links'
import { extractTasks, normaliseTask, noteDate, writtenDate } from '../../shared/tasks'
import { noteWords } from '../../shared/overview'
import { isKanban, parseKanban, stageOf } from '../../shared/kanban'
import type { CatalogNote, IndexRequest, IndexResponse, PeriodNote, StoredCard, TaskRowData } from '../../shared/indexer-protocol'
import { isHidden } from '../../shared/vault'
import { vaultRoot, requireDb, open, closeDb } from './db'
import { canvasesOf, canvasReferrers, removeCanvas, writeCanvas } from './canvases'
import { search, backlinks, resolveOne, notesLinkVault, unresolved, graph, cards, boards, cardPlaces, context, overview, vaultMeta, datedNotes, notesWith } from './queries'

/**
 * The indexer, running in its own process.
 *
 * It lives off the main process because a first-run walk of a large vault is
 * seconds of synchronous file reading and SQLite writes; doing that on main
 * freezes the window, and doing it in the renderer means giving the renderer
 * the filesystem.
 *
 * Everything here is a cache of the markdown, except two tables: `events`
 * (usage history) and `snapshots` (version history). Delete index.db and the
 * rest rebuilds on next launch; those two are lost.
 */

/**
 * A note's absolute path, refusing one that really lives outside the vault
 * through a symlink: it must never reach the index, tasks or the bots. The
 * same rule as main's `resolveInVault`, which this process may not import;
 * simpler, because the indexer only reads files that exist.
 */
export function notePath(relative: string): string {
  const absolute = path.join(vaultRoot, relative)
  const rel = path.relative(fs.realpathSync(vaultRoot), fs.realpathSync(absolute))
  if (rel === '..' || rel.startsWith('..' + path.sep) || path.isAbsolute(rel)) throw new Error(`outside the vault: ${relative}`)
  return absolute
}

const isCanvas = (name: string): boolean => name.toLowerCase().endsWith('.canvas')
const isNoteFile = (name: string): boolean => name.toLowerCase().endsWith('.md')

/** When a file was made: its birth time, or its change time where the disk keeps none. */
const madeAt = (stat: fs.Stats): number => (stat.birthtimeMs > 0 ? stat.birthtimeMs : stat.ctimeMs)

/** Every file in the vault with its stat: notes and canvases are read, the rest only listed (`files`). */
async function walk(dir: string, out: { path: string; mtime: number; size: number; ctime: number }[] = []): Promise<typeof out> {
  let entries: fs.Dirent[]
  try {
    entries = await fsp.readdir(dir, { withFileTypes: true })
  } catch {
    return out
  }
  for (const entry of entries) {
    if (isHidden(entry.name)) continue
    const absolute = path.join(dir, entry.name)
    if (entry.isDirectory()) await walk(absolute, out)
    else if (entry.isFile()) {
      try {
        const stat = await fsp.stat(absolute)
        out.push({
          path: path.relative(vaultRoot, absolute).split(path.sep).join('/'),
          mtime: stat.mtimeMs,
          size: stat.size,
          ctime: madeAt(stat),
        })
      } catch {
        // Vanished between readdir and stat; nothing to index.
      }
    }
  }
  return out
}

/** Write one note's rows. Caller wraps this in a transaction. Exported for the tests. */
export function writeNote(relative: string, content: string, mtime: number, size: number, ctime = mtime): void {
  const handle = requireDb()
  const parsed = parseNote(content)
  const name = relative.slice(relative.lastIndexOf('/') + 1)

  handle
    .prepare(
      `INSERT INTO notes (path, name, title, mtime, size, ctime, indexed_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(path) DO UPDATE SET
         name = excluded.name, title = excluded.title,
         mtime = excluded.mtime, size = excluded.size, ctime = excluded.ctime, indexed_at = excluded.indexed_at`,
    )
    .run(relative, name, parsed.title, mtime, size, ctime, Date.now())
  const date = noteDate(relative, parsed.frontmatter, mtime)
  handle
    .prepare('UPDATE notes SET note_date = ?, written = ?, words = ? WHERE path = ?')
    // Every note's words, a board's too (WORDS_RULE 3); its settings block is a comment, and comments are not words.
    .run(date, writtenDate(relative, parsed.frontmatter), noteWords(parsed.body), relative)
  writeTasks(relative, parsed, date, isKanban(content))

  // Child rows are rewritten wholesale rather than diffed: a note is small, and
  // a diff here would be a source of drift for no measurable gain.
  for (const table of ['links', 'tags', 'properties', 'headings']) {
    handle.prepare(`DELETE FROM ${table} WHERE ${table === 'links' ? 'source_path' : 'path'} = ?`).run(relative)
  }
  writeBoardItems(relative, content)

  const insertLink = handle.prepare(
    'INSERT INTO links (source_path, target_text, target_path, heading, alias, line, context, property) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
  )
  // A link's line counts from the top of the file; the body starts after the
  // frontmatter. Read the body's own lines (comments blanked) for body links,
  // and the file's for links in properties.
  const fileLines = content.split(/\r?\n/)
  const bodyLines = parsed.body.split('\n')
  const bodyStart = fileLines.length - bodyLines.length
  for (const link of parsed.links) {
    // Trim the context: a backlinks row shows a sentence, not a paragraph.
    const raw = (link.line >= bodyStart ? bodyLines[link.line - bodyStart] : fileLines[link.line]) ?? ''
    const context = raw.trim().slice(0, 300)
    insertLink.run(relative, link.target, null, link.heading, link.alias, link.line, context, link.property ?? null)
  }

  const insertTag = handle.prepare('INSERT INTO tags (path, tag, line) VALUES (?, ?, ?)')
  for (const tag of parsed.tags) insertTag.run(relative, tag.tag, tag.line)

  const insertHeading = handle.prepare('INSERT INTO headings (path, text, level, line) VALUES (?, ?, ?, ?)')
  for (const heading of parsed.headings) insertHeading.run(relative, heading.text, heading.level, heading.line)

  const insertProperty = handle.prepare('INSERT OR REPLACE INTO properties (path, key, value, num) VALUES (?, ?, ?, ?)')
  for (const [key, value] of Object.entries(parsed.frontmatter)) {
    insertProperty.run(relative, key, value === null ? null : String(value), typeof value === 'number' ? value : null)
  }

  handle.prepare('DELETE FROM notes_fts WHERE path = ?').run(relative)
  handle
    .prepare('INSERT INTO notes_fts (path, name, title, headings, body) VALUES (?, ?, ?, ?, ?)')
    .run(relative, name, parsed.title ?? '', parsed.headings.map((h) => h.text).join(' '), parsed.body)
}

/**
 * A board note's cards, rewritten: one row per card, where it stands on this
 * board worked out here, once, so every reader (link icons, the graph, the
 * overview, the bots) agrees. The link is resolved with the others.
 */
function writeBoardItems(relative: string, content: string): void {
  const handle = requireDb()
  handle.prepare('DELETE FROM board_items WHERE board_path = ?').run(relative)
  if (!isKanban(content)) return
  const board = parseKanban(content)
  const insert = handle.prepare(
    'INSERT INTO board_items (board_path, lane, lane_title, stage, position, text, target_text, target_path, checked) VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?)',
  )
  board.lanes.forEach((lane, index) => {
    const stage = stageOf(index, board.lanes)
    lane.items.forEach((item, position) => {
      insert.run(relative, index, lane.title, stage, position, item.text, item.link, item.checked ? 1 : 0)
    })
  })
}

/**
 * A note's task rows, rewritten. What the index already knew about a task -
 * when it first appeared, when it was checked - is kept across the rewrite;
 * a task checked before the index ever saw it gets its check date from the
 * note's snapshots, if they go back far enough.
 */
function writeTasks(relative: string, parsed: ReturnType<typeof parseNote>, date: string, board: boolean): void {
  const handle = requireDb()
  const before = new Map(
    (
      handle.prepare('SELECT norm, done, first_seen, done_at FROM tasks WHERE path = ?').all(relative) as {
        norm: string
        done: number
        first_seen: number
        done_at: number | null
      }[]
    ).map((r) => [r.norm, r]),
  )
  handle.prepare('DELETE FROM tasks WHERE path = ?').run(relative)
  // A board's items are its cards, counted from the notes they name - not tasks of the board's own.
  const tasks = board ? [] : extractTasks(relative, parsed.body)
  if (tasks.length === 0) return
  const now = Date.now()
  const insert = handle.prepare(
    'INSERT INTO tasks (path, line, heading, text, norm, done, status, source, note_date, first_seen, done_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
  )
  let snapshots: { content: string; ts: number }[] | null = null
  for (const task of tasks) {
    const norm = normaliseTask(task.text)
    const old = before.get(norm)
    let doneAt: number | null = null
    if (task.done) {
      if (old !== undefined) doneAt = old.done === 1 ? old.done_at : now
      else {
        // First time the index sees it, already checked: the earliest snapshot with it checked.
        snapshots ??= handle.prepare('SELECT content, ts FROM snapshots WHERE path = ? ORDER BY ts').all(relative) as {
          content: string
          ts: number
        }[]
        const checked = new RegExp(`\\[[xX]\\]\\s*${task.text.slice(0, 40).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`)
        doneAt = snapshots.find((s) => checked.test(s.content))?.ts ?? null
      }
    }
    insert.run(
      relative,
      task.line,
      task.heading,
      task.text,
      norm,
      task.done ? 1 : 0,
      task.status,
      task.source,
      date,
      old?.first_seen ?? now,
      doneAt,
    )
  }
}

/** Task rows of notes dated `since`..`to`, and every card (a card is open until moved to done, whatever its date). */
function taskRows(since: string, to: string): TaskRowData[] {
  const handle = requireDb()
  const rows = handle
    .prepare(
      `SELECT t.path, coalesce(n.title, n.name) AS title, t.text, t.norm, t.done, t.source, t.status, t.note_date, t.done_at,
              (SELECT value FROM properties p WHERE p.path = t.path AND p.key = 'due') AS due
         FROM tasks t JOIN notes n ON n.path = t.path
        WHERE t.note_date >= ? AND t.note_date <= ? AND t.source <> 'card'
        ORDER BY t.note_date, t.path, t.line`,
    )
    .all(since, to) as {
    path: string
    title: string
    text: string
    norm: string
    done: number
    source: TaskRowData['source']
    status: string | null
    note_date: string
    done_at: number | null
    due: string | null
  }[]
  const out: TaskRowData[] = rows.map((r) => ({
    path: r.path,
    title: r.title.replace(/\.md$/i, ''),
    text: r.text,
    norm: r.norm,
    done: r.done === 1,
    source: r.source,
    status: r.status,
    noteDate: r.note_date,
    doneAt: r.done_at,
    due: r.due === null ? null : (/\d{4}-\d{2}-\d{2}/.exec(r.due)?.[0] ?? null),
    board: null,
  }))

  // Every note on a board is a card: its title is its file name, its lane the
  // status. Done once every board it is on has it in the done lane; dated by
  // `completed`, which entering that lane writes.
  const cards = handle
    .prepare(
      `SELECT n.path, n.name, n.note_date,
              MIN(bi.stage = 'done') AS done,
              (SELECT lane_title FROM board_items x WHERE x.target_path = n.path ORDER BY x.board_path, x.lane LIMIT 1) AS status,
              (SELECT b.name FROM board_items x JOIN notes b ON b.path = x.board_path WHERE x.target_path = n.path ORDER BY x.board_path LIMIT 1) AS board,
              (SELECT value FROM properties p WHERE p.path = n.path AND p.key = 'due') AS due,
              (SELECT value FROM properties p WHERE p.path = n.path AND p.key = 'completed') AS completed
         FROM board_items bi JOIN notes n ON n.path = bi.target_path
        GROUP BY n.path ORDER BY n.note_date, n.path`,
    )
    .all() as { path: string; name: string; note_date: string; done: number; status: string | null; board: string | null; due: string | null; completed: string | null }[]
  for (const c of cards) {
    const title = c.name.replace(/\.md$/i, '')
    const completed = /\d{4}-\d{2}-\d{2}/.exec(c.completed ?? '')?.[0]
    out.push({
      path: c.path,
      title,
      text: title,
      norm: normaliseTask(title),
      done: c.done === 1,
      source: 'card',
      status: c.status,
      noteDate: c.note_date,
      doneAt: c.done === 1 && completed !== undefined ? new Date(`${completed}T12:00:00`).getTime() : null,
      due: c.due === null ? null : (/\d{4}-\d{2}-\d{2}/.exec(c.due)?.[0] ?? null),
      board: c.board === null ? null : c.board.replace(/\.md$/i, ''),
    })
  }
  return out
}

function notesInPeriod(from: string, to: string): PeriodNote[] {
  const handle = requireDb()
  const start = new Date(`${from}T00:00:00`).getTime()
  const end = new Date(`${to}T00:00:00`).getTime() + 86_400_000
  const rows = handle
    .prepare(
      `SELECT n.path, coalesce(n.title, n.name) AS title, n.note_date, n.mtime,
              (SELECT COUNT(*) FROM links l WHERE l.source_path = n.path) AS links,
              (SELECT COUNT(*) FROM tasks t WHERE t.path = n.path) AS tasks
         FROM notes n
        WHERE (n.note_date >= ? AND n.note_date <= ?) OR (n.mtime >= ? AND n.mtime < ?)`,
    )
    .all(from, to, start, end) as { path: string; title: string; note_date: string | null; mtime: number; links: number; tasks: number }[]
  const before = handle.prepare('SELECT content FROM snapshots WHERE path = ? AND ts < ? ORDER BY ts DESC LIMIT 1')
  return rows.flatMap((r) => {
    let content: string
    try {
      content = fs.readFileSync(notePath(r.path), 'utf8')
    } catch {
      return []
    }
    const body = parseNote(content).body
    const old = before.get(r.path, start) as { content: string } | undefined
    const lines = body
      .split('\n')
      .map((l) => l.trimEnd())
      .filter((l) => l.trim() !== '' && !/^#\s/.test(l))
    const added = old === undefined ? lines : lines.filter((l) => !old.content.includes(l))
    const changed = added.join('\n').slice(0, 600)
    const d = new Date(r.mtime)
    const date = r.note_date ?? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    return [
      { path: r.path, title: r.title.replace(/\.md$/i, ''), date, links: r.links, tasks: r.tasks, changed, content: body.slice(0, 6000) },
    ]
  })
}

/** Every note with what the scope tools count: links both ways, aliases, topics and project, task rows, headings. */
function botCatalog(): CatalogNote[] {
  const handle = requireDb()
  const notes = handle
    .prepare(
      `SELECT n.path, n.name, n.mtime, n.size, n.note_date,
              (SELECT COUNT(*) FROM links l WHERE l.source_path = n.path AND (l.property IS NULL OR l.property <> 'topics')) AS links_out,
              (SELECT COUNT(*) FROM links l WHERE l.target_path = n.path AND l.source_path <> n.path) AS links_in,
              (SELECT value FROM properties p WHERE p.path = n.path AND p.key = 'aliases') AS aliases,
              (SELECT value FROM properties p WHERE p.path = n.path AND p.key = 'topics') AS topics,
              (SELECT value FROM properties p WHERE p.path = n.path AND p.key = 'project') AS project,
              (SELECT GROUP_CONCAT(DISTINCT l.target_path) FROM links l
                WHERE l.source_path = n.path AND l.target_path IS NOT NULL AND l.target_path <> n.path
                  AND (l.property IS NULL OR l.property <> 'topics')) AS links_to,
              (SELECT COUNT(*) FROM tasks t WHERE t.path = n.path) AS tasks
         FROM notes n ORDER BY n.path`,
    )
    .all() as {
    path: string
    name: string
    mtime: number
    size: number
    note_date: string | null
    links_out: number
    links_in: number
    aliases: string | null
    topics: string | null
    project: string | null
    links_to: string | null
    tasks: number
  }[]
  const headings = new Map<string, { text: string; level: number }[]>()
  for (const h of handle.prepare('SELECT path, text, level FROM headings ORDER BY path, line').all() as {
    path: string
    text: string
    level: number
  }[]) {
    const list = headings.get(h.path) ?? []
    list.push({ text: h.text, level: h.level })
    headings.set(h.path, list)
  }
  return notes.map((n) => ({
    path: n.path,
    title: n.name.replace(/\.md$/i, ''),
    mtime: n.mtime,
    size: n.size,
    noteDate: n.note_date,
    linksOut: n.links_out,
    linksIn: n.links_in,
    aliases: n.aliases,
    topics: n.topics,
    project: n.project,
    // GROUP_CONCAT joins with ","; a path may hold one too, so split only where a path ends.
    linksTo: n.links_to === null ? [] : n.links_to.split(/(?<=\.md),/),
    tasks: n.tasks,
    headings: headings.get(n.path) ?? [],
  }))
}

function removeNote(relative: string): void {
  const handle = requireDb()
  // Child tables cascade from notes; FTS is a virtual table and does not.
  handle.prepare('DELETE FROM notes WHERE path = ?').run(relative)
  handle.prepare('DELETE FROM notes_fts WHERE path = ?').run(relative)
  // Nor do snapshots, which have no foreign key because they outlive an edit
  // on purpose. They must not outlive the NOTE: history kept for a deleted
  // path resurfaces the moment something is created with the same name, and a
  // new note showing a stranger's version history is alarming.
  handle.prepare('DELETE FROM snapshots WHERE path = ?').run(relative)
}

/**
 * Carry a note's history across a rename - for a folder, every note's in it.
 *
 * The watcher reports an unlink of the old path and an add of the new one, in
 * whatever order it likes and possibly after this. An unlink of a path whose
 * snapshots moved away finds nothing to delete, and one for a path that is on
 * disk again (a rename undone at once) is skipped.
 */
function renameNote(from: string, to: string): void {
  moveSnapshots(requireDb(), from, to)
}

/**
 * Re-point every link at the note it means, read from the note it is in -
 * Obsidian's rules (shared/obsidian-links.ts): the same `[[Plan]]` can mean
 * a different Plan in another folder.
 *
 * Done as a pass over the whole link table rather than per-note, because
 * creating one file can resolve links in a hundred others. Exported for the tests.
 */
export function resolveAllLinks(): number {
  const handle = requireDb()
  const vault = notesLinkVault()

  const links = handle.prepare('SELECT DISTINCT source_path, target_text FROM links').all() as { source_path: string; target_text: string }[]
  const update = handle.prepare('UPDATE links SET target_path = ?, by_date = ? WHERE source_path = ? AND target_text = ?')
  const cards = handle.prepare('SELECT DISTINCT board_path, target_text FROM board_items WHERE target_text IS NOT NULL').all() as {
    board_path: string
    target_text: string
  }[]
  const updateCard = handle.prepare('UPDATE board_items SET target_path = ? WHERE board_path = ? AND target_text = ?')
  let resolved = 0

  handle.transaction(() => {
    for (const { source_path, target_text } of links) {
      const { path: target, byDate } = resolveLinkpathDetail(target_text, source_path, vault)
      update.run(target, byDate ? 1 : 0, source_path, target_text)
      if (target !== null) resolved++
    }
    for (const { board_path, target_text } of cards) updateCard.run(resolveLinkpath(target_text, board_path, vault), board_path, target_text)
  })()

  return resolved
}

/** Full reconcile: index what changed, drop what is gone. Exported for the tests. */
export async function reindex(force: boolean): Promise<{ indexed: number; removed: number; total: number }> {
  const handle = requireDb()
  const found = await walk(vaultRoot)
  await reconcileCanvases(found.filter((f) => isCanvas(f.path)), force)
  const others = found.filter((f) => !isCanvas(f.path) && !isNoteFile(f.path))
  handle.transaction(() => {
    handle.prepare('DELETE FROM files').run()
    const insert = handle.prepare('INSERT INTO files (path, ctime) VALUES (?, ?)')
    for (const f of others) insert.run(f.path, f.ctime)
  })()
  const onDisk = found.filter((f) => isNoteFile(f.path))
  const known = new Map(
    (handle.prepare('SELECT path, mtime, size FROM notes').all() as { path: string; mtime: number; size: number }[]).map((r) => [
      r.path,
      r,
    ]),
  )

  const stale = onDisk.filter((file) => {
    if (force) return true
    const previous = known.get(file.path)
    // (mtime, size) is the standard cheap staleness check. It can miss an edit
    // that preserves both, which is rare enough that the alternative - hashing
    // every file on every boot - is not worth it.
    return previous === undefined || previous.mtime !== file.mtime || previous.size !== file.size
  })

  let indexed = 0
  const BATCH = 200
  for (let i = 0; i < stale.length; i += BATCH) {
    const batch = stale.slice(i, i + BATCH)
    const contents = await Promise.all(
      batch.map(async (file) => {
        try {
          return { file, content: await fsp.readFile(notePath(file.path), 'utf8') }
        } catch {
          return null
        }
      }),
    )
    // One transaction per batch: a 5,000-note vault in one transaction holds the
    // write lock for seconds, and one per note fsyncs 5,000 times.
    handle.transaction(() => {
      for (const entry of contents) {
        if (entry === null) continue
        writeNote(entry.file.path, entry.content, entry.file.mtime, entry.file.size, entry.file.ctime)
        // Snapshot here too, not only on change. Otherwise history begins at
        // your FIRST edit and the content you had before it - the version you
        // are most likely to want back - is never captured. The
        // identical-content check makes a repeat reindex free.
        takeSnapshot(handle, entry.file.path, entry.content)
        indexed++
      }
    })()
  }

  const present = new Set(onDisk.map((f) => f.path))
  const gone = [...known.keys()].filter((p) => !present.has(p))
  handle.transaction(() => {
    for (const p of gone) removeNote(p)
  })()

  if (stale.length > 0 || gone.length > 0) resolveAllLinks()

  return { indexed, removed: gone.length, total: onDisk.length }
}

/** Canvases read again when changed since last time, rows dropped for the ones that are gone. */
async function reconcileCanvases(onDisk: { path: string; mtime: number; size: number }[], force: boolean): Promise<void> {
  const db = requireDb()
  const known = new Map((db.prepare('SELECT path, mtime, size FROM canvases').all() as { path: string; mtime: number; size: number }[]).map((r) => [r.path, r]))
  const stale = onDisk.filter((f) => force || known.get(f.path)?.mtime !== f.mtime || known.get(f.path)?.size !== f.size)
  const read = await Promise.all(stale.map(async (f) => ({ f, content: await fsp.readFile(notePath(f.path), 'utf8').catch(() => null) })))
  const present = new Set(onDisk.map((f) => f.path))
  db.transaction(() => {
    for (const { f, content } of read) if (content !== null) writeCanvas(f.path, content, f.mtime, f.size)
    for (const p of known.keys()) if (!present.has(p)) removeCanvas(p)
  })()
}

function handle(request: IndexRequest): IndexResponse {
  switch (request.kind) {
    case 'open': {
      const { migratedFrom, migratedTo } = open(request.vaultPath, request.dbPath)
      return { kind: 'opened', migratedFrom, migratedTo }
    }
    case 'reindex':
      throw new Error('handled asynchronously')
    case 'note-changed':
      throw new Error('handled asynchronously')
    case 'search':
      return { kind: 'search-result', hits: search(request.query, request.limit ?? 50, request.paths) }
    case 'backlinks':
      return { kind: 'backlinks-result', links: backlinks(request.path) }
    case 'canvases-of':
      return { kind: 'canvases-result', canvases: canvasesOf(request.path) }
    case 'canvas-referrers':
      return { kind: 'canvases-result', canvases: canvasReferrers(request.path) }
    case 'resolve-link':
      return { kind: 'resolve-link-result', path: resolveOne(request.target, request.source) }
    case 'resolve-links': {
      // One lookup table for the whole batch: the editor asks about every link
      // in a document at once, and rebuilding the index per target is O(n*m).
      const vault = notesLinkVault()
      const resolved: Record<string, string | null> = {}
      for (const target of request.targets) resolved[target] = resolveLinkpath(target, request.source, vault)
      return { kind: 'resolve-links-result', resolved }
    }
    case 'unresolved':
      return { kind: 'unresolved-result', entries: unresolved() }
    case 'graph':
      return { kind: 'graph-result', graph: graph(request.autoProperty ?? null) }
    case 'board-cards':
      return { kind: 'board-cards-result', cards: cards(request.targets, request.board) }
    case 'boards':
      return { kind: 'boards-result', boards: boards() }
    case 'dated-notes':
      return { kind: 'dated-notes-result', notes: datedNotes(request.key, request.from, request.to, request.folder) }
    case 'notes-with':
      return { kind: 'notes-with-result', paths: notesWith(request.key, request.value) }
    case 'card-places':
      return { kind: 'card-places-result', places: cardPlaces() }
    case 'context':
      return { kind: 'context-result', notes: context() }
    case 'note-renamed':
      renameNote(request.from, request.to)
      return { kind: 'note-changed-done' }
    case 'history':
      return { kind: 'history-result', snapshots: listSnapshots(requireDb(), request.path) }
    case 'history-get':
      return { kind: 'history-get-result', snapshot: getSnapshot(requireDb(), request.id) }
    case 'history-prune':
      return { kind: 'history-prune-result', removed: pruneSnapshots(requireDb()) }
    case 'stats': {
      const handleDb = requireDb()
      const notes = (handleDb.prepare('SELECT COUNT(*) AS n FROM notes').get() as { n: number }).n
      const links = (handleDb.prepare('SELECT COUNT(*) AS n FROM links').get() as { n: number }).n
      const unresolved = (handleDb.prepare('SELECT COUNT(*) AS n FROM links WHERE target_path IS NULL').get() as { n: number }).n
      const tags = (handleDb.prepare('SELECT COUNT(DISTINCT tag) AS n FROM tags').get() as { n: number }).n
      return { kind: 'stats-result', notes, links, unresolved, tags }
    }
    case 'overview':
      return { kind: 'overview-result', overview: overview(request.days) }
    case 'words-total':
      return { kind: 'words-total-result', words: (requireDb().prepare('SELECT COALESCE(SUM(words), 0) AS n FROM notes').get() as { n: number }).n }
    case 'snapshot-times':
      return { kind: 'snapshot-times-result', rows: requireDb().prepare('SELECT path, ts FROM snapshots').all() as { path: string; ts: number }[] }
    case 'link-sources':
      return {
        kind: 'link-sources-result',
        paths: (
          requireDb()
            .prepare('SELECT DISTINCT source_path AS path FROM links WHERE lower(target_text) = lower(?) ORDER BY source_path')
            .all(request.target) as { path: string }[]
        ).map((r) => r.path),
      }
    case 'topics-graph': {
      const handleDb = requireDb()
      return {
        kind: 'topics-graph-result',
        graph: {
          notes: handleDb.prepare('SELECT path, mtime FROM notes').all() as { path: string; mtime: number }[],
          links: handleDb
            .prepare('SELECT DISTINCT source_path AS source, target_path AS target FROM links WHERE target_path IS NOT NULL')
            .all() as { source: string; target: string }[],
          tags: handleDb.prepare('SELECT DISTINCT path, tag FROM tags').all() as { path: string; tag: string }[],
        },
      }
    }
    case 'task-rows':
      return { kind: 'task-rows-result', rows: taskRows(request.since, request.to) }
    case 'notes-in-period':
      return { kind: 'notes-in-period-result', notes: notesInPeriod(request.from, request.to) }
    case 'inferred-get': {
      const row = requireDb().prepare('SELECT items FROM inferred_tasks WHERE hash = ?').get(request.hash) as { items: string } | undefined
      return { kind: 'inferred-result', items: row === undefined ? null : (JSON.parse(row.items) as string[]) }
    }
    case 'inferred-put':
      requireDb()
        .prepare('INSERT OR REPLACE INTO inferred_tasks (hash, path, items, created) VALUES (?, ?, ?, ?)')
        .run(request.hash, request.path, JSON.stringify(request.items), Date.now())
      return { kind: 'inferred-result', items: request.items }
    case 'vault-meta':
      return { kind: 'vault-meta-result', meta: vaultMeta() }
    case 'bot-catalog':
      return { kind: 'bot-catalog-result', notes: botCatalog() }
    case 'cards-get':
      return {
        kind: 'cards-result',
        cards: requireDb().prepare('SELECT hash, model, path, card FROM note_cards WHERE model = ?').all(request.model) as StoredCard[],
      }
    case 'card-put':
      requireDb()
        .prepare('INSERT OR REPLACE INTO note_cards (hash, model, path, card, created) VALUES (?, ?, ?, ?, ?)')
        .run(request.card.hash, request.card.model, request.card.path, request.card.card, Date.now())
      return { kind: 'ok' }
    case 'model-cache-export': {
      const handleDb = requireDb()
      return {
        kind: 'model-cache',
        cards: handleDb.prepare('SELECT hash, model, path, card FROM note_cards').all() as StoredCard[],
        inferred: (
          handleDb.prepare('SELECT hash, path, items FROM inferred_tasks').all() as { hash: string; path: string; items: string }[]
        ).map((r) => ({ ...r, items: JSON.parse(r.items) as string[] })),
      }
    }
    case 'model-cache-import': {
      const handleDb = requireDb()
      handleDb.transaction(() => {
        const card = handleDb.prepare('INSERT OR IGNORE INTO note_cards (hash, model, path, card, created) VALUES (?, ?, ?, ?, ?)')
        for (const c of request.cards) card.run(c.hash, c.model, c.path, c.card, Date.now())
        const inferred = handleDb.prepare('INSERT OR IGNORE INTO inferred_tasks (hash, path, items, created) VALUES (?, ?, ?, ?)')
        for (const i of request.inferred) inferred.run(i.hash, i.path, JSON.stringify(i.items), Date.now())
      })()
      return { kind: 'ok' }
    }
    case 'close':
      closeDb()
      return { kind: 'closed' }
  }
}

process.parentPort?.on('message', (event) => {
  const { id, request } = event.data as { id: number; request: IndexRequest }
  const reply = (response: IndexResponse): void => process.parentPort?.postMessage({ id, response })

  const run = async (): Promise<IndexResponse> => {
    if (request.kind === 'reindex') {
      const result = await reindex(request.force ?? false)
      return { kind: 'reindexed', ...result }
    }
    if (request.kind === 'note-changed') {
      const handleDb = requireDb()
      for (const change of request.changes) {
        if (!isCanvas(change.path) && !isNoteFile(change.path)) {
          // A picture or another file: only that it is there, for the links that name it.
          if (change.type === 'removed') handleDb.prepare('DELETE FROM files WHERE path = ?').run(change.path)
          else
            try {
              const stat = fs.statSync(notePath(change.path))
              handleDb.prepare('INSERT INTO files (path, ctime) VALUES (?, ?) ON CONFLICT(path) DO UPDATE SET ctime = excluded.ctime').run(change.path, madeAt(stat))
            } catch {
              // Gone again; the next reconcile catches it.
            }
          continue
        }
        if (isCanvas(change.path)) {
          if (change.type === 'removed') handleDb.transaction(() => removeCanvas(change.path))()
          else
            try {
              const absolute = notePath(change.path)
              const stat = fs.statSync(absolute)
              const content = fs.readFileSync(absolute, 'utf8')
              handleDb.transaction(() => writeCanvas(change.path, content, stat.mtimeMs, stat.size))()
            } catch {
              // Gone again before it was read; the next reconcile catches it.
            }
          continue
        }
        if (change.type === 'removed') {
          // A removal that comes after the file is back - a rename undone at once - is old news: deleting
          // now would take the history the undo just moved back.
          if (!fs.existsSync(path.join(vaultRoot, change.path))) handleDb.transaction(() => removeNote(change.path))()
          continue
        }
        try {
          // Throws for a symlink out of the vault: it is never indexed.
          const absolute = notePath(change.path)
          const stat = fs.statSync(absolute)
          const content = fs.readFileSync(absolute, 'utf8')
          handleDb.transaction(() => {
            writeNote(change.path, content, stat.mtimeMs, stat.size, madeAt(stat))
            takeSnapshot(handleDb, change.path, content)
          })()
        } catch {
          // The file changed and then disappeared; the next reconcile catches it.
        }
      }
      resolveAllLinks()
      return { kind: 'note-changed-done' }
    }
    return handle(request)
  }

  run().then(reply, (err: unknown) => {
    reply({ kind: 'error', message: err instanceof Error ? err.message : String(err) })
  })
})
