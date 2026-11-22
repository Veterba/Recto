/**
 * The message contract between main and the indexer process.
 *
 * Separate from the renderer's IPC contract on purpose: the renderer talks to
 * main, main talks to the indexer, and neither end of one hop should be able to
 * reach across the other.
 */

import type { CardStage } from './kanban'
import type { OverviewIndex } from './overview'

export type SearchHit = {
  path: string
  snippet: string
  /** BM25; lower is better, which is SQLite's convention. */
  score: number
}

/**
 * The link graph. Degree is precomputed so the renderer can size nodes.
 * `topic`: a topic (a `topics/` link with no note behind it, or a note under topics/).
 * `board`: a board note. `stage`: a card's - where it stands, `mixed` when its boards disagree.
 */
export type GraphNode = {
  path: string
  name: string
  title: string | null
  degree: number
  topic: boolean
  board?: boolean
  stage?: CardStage | 'mixed'
  /** A card's first due date, for the hover. */
  due?: string | null
  /** A card's lane on its first board, for the hover. */
  lane?: string | null
  /** A card's first board note, where a click opens it. */
  cardBoard?: string
  /** A canvas: drawn as a diamond. */
  canvas?: boolean
}
/**
 * `auto`: every link between the pair is in the topics property.
 * `member`: the pair is a board and a card on it, linked only by that card line.
 */
export type GraphEdge = { source: string; target: string; auto: boolean; member?: boolean; canvas?: boolean }
export type GraphData = { nodes: GraphNode[]; edges: GraphEdge[] }

export type Backlink = {
  path: string
  line: number
  alias: string | null
  /** The source line, so the list shows why the note is linked. */
  context: string | null
  title: string | null
}

/**
 * A card's note, as a board draws it. A card IS a note - these fields are
 * frontmatter, read back out of the properties table. Where it sits on a
 * board is the board file's business, not the note's.
 */
export type BoardCard = {
  path: string
  title: string
  /** The first paragraph of the note's body, Markdown stripped. Empty when there is none. */
  description: string
  /** `start`, `due` and `completed` as written - a datetime stays one; readers take its date. */
  start: string | null
  due: string | null
  completed: string | null
  priority: string | null
  /** As written: a string, or the index's comma-joined copy of a list. */
  tags: string | null
  /** The note's checkboxes: how many, and how many are ticked. */
  checklist: { done: number; total: number }
  /** Wikilinks in the note's body. */
  links: number
}

/** A board note, for the Tasks sidebar. */
export type BoardSummary = { path: string; name: string; cards: number }

/** One card on one board: where it stands there. */
export type CardPlace = { path: string; board: string; lane: string; stage: CardStage }

/** What Tidy reasons over: a note's own signals about where it belongs. */
export type NoteContext = { path: string; tags: string[]; links: string[] }

export type NoteChange = { type: 'upserted' | 'removed'; path: string }

/** One stored version of a note. `content` is omitted when listing. */
export type Snapshot = { id: number; path: string; ts: number; bytes: number; content?: string }

/** What topics reasons over: every note's mtime, resolved links and tags. */
export type TopicsGraph = {
  notes: { path: string; mtime: number }[]
  links: { source: string; target: string }[]
  tags: { path: string; tag: string }[]
}

/** A task row for the bots (shared/tasks.ts TaskRow, minus what main works out). */
export type TaskRowData = {
  path: string
  title: string
  text: string
  norm: string
  done: boolean
  source: 'checkbox' | 'list' | 'card'
  status: string | null
  noteDate: string
  doneAt: number | null
  due: string | null
  /** A card's board: the board note's name. */
  board: string | null
}

/** A note written or edited in a period, for "what did I do". */
export type PeriodNote = {
  path: string
  title: string
  date: string
  /** Links out of it: an index note links to many. */
  links: number
  /** Task rows it holds. */
  tasks: number
  /** What it gained in the period (lines added since the last snapshot before it), or its opening lines. */
  changed: string
  /** The whole note, for reading the tasks a plain-text note implies. */
  content: string
}

/** One note as the bots' scope tools see it (main/bots/scope-tools.ts). */
export type CatalogNote = {
  path: string
  /** The file name without .md. */
  title: string
  mtime: number
  size: number
  noteDate: string | null
  /** The user's own links out (the topics property not counted), and links in. */
  linksOut: number
  linksIn: number
  /** Raw frontmatter values, as the index keeps them. */
  aliases: string | null
  topics: string | null
  /** The `project:` property, raw. */
  project?: string | null
  /** The notes this note links to (its own links, not the topics property). */
  linksTo?: string[]
  tasks: number
  headings: { text: string; level: number }[]
}

/** Every note's path, mtime and size, with its tags and properties: what the AI tools' vault profile, filters and lists read. */
export type VaultMeta = {
  notes: { path: string; title: string | null; mtime: number; size: number }[]
  tags: { path: string; tag: string }[]
  properties: { path: string; key: string; value: string | null }[]
}

/** A note card (main/bots/cards.ts), as stored: the card is JSON. */
export type StoredCard = { hash: string; model: string; path: string; card: string }

export type IndexRequest =
  | { kind: 'open'; vaultPath: string; dbPath: string }
  | { kind: 'reindex'; force?: boolean }
  | { kind: 'note-changed'; changes: NoteChange[] }
  /** `paths`: only these notes may be hits - filtered in the query, so the limit counts only them. */
  | { kind: 'search'; query: string; limit?: number; paths?: string[] }
  | { kind: 'backlinks'; path: string }
  /** The canvases this file is on. */
  | { kind: 'canvases-of'; path: string }
  /** The canvases with this file, or anything in this folder, on them: what a rename rewrites. */
  | { kind: 'canvas-referrers'; path: string }
  /** `source`: the note (or canvas, or board) the link is in - '' for none, the vault's top. */
  | { kind: 'resolve-link'; target: string; source: string }
  | { kind: 'resolve-links'; targets: string[]; source: string }
  | { kind: 'unresolved' }
  | { kind: 'graph'; autoProperty?: string }
  /** Card fields of the notes these link texts name; null for a name that is no note. */
  | { kind: 'board-cards'; targets: string[]; board: string }
  | { kind: 'boards' }
  /** Notes whose `key` property holds a date in [from, to) (YYYY-MM-DD), in `folder` when given: a calendar's notes. */
  | { kind: 'dated-notes'; key: string; from: string; to: string; folder: string | null }
  /** Notes whose `key` property is exactly `value`: an event's linked note. */
  | { kind: 'notes-with'; key: string; value: string }
  /** Every card on every board, and where it stands there. */
  | { kind: 'card-places' }
  | { kind: 'context' }
  | { kind: 'note-renamed'; from: string; to: string }
  | { kind: 'history'; path: string }
  | { kind: 'history-get'; id: number }
  | { kind: 'history-prune' }
  | { kind: 'stats' }
  /** The vault overview's aggregates; `days` are the days "on this day" looks for. */
  | { kind: 'overview'; days: string[] }
  /** Words in every note, for the daily count in `.recto/stats/words.json`. */
  | { kind: 'words-total' }
  /** When every saved version was taken, for backfilling the days with edits. */
  | { kind: 'snapshot-times' }
  /** Every saved version of these notes, oldest first, for backfilling the words written. */
  | { kind: 'topics-graph' }
  /** Notes carrying a link written as `target`, resolved or not - a topic link never resolves. */
  | { kind: 'link-sources'; target: string }
  /** Task rows from notes dated `since`..`to`, and every card. */
  | { kind: 'task-rows'; since: string; to: string }
  /** Notes dated or edited in `from`..`to`. */
  | { kind: 'notes-in-period'; from: string; to: string }
  | { kind: 'inferred-get'; hash: string }
  | { kind: 'inferred-put'; hash: string; path: string; items: string[] }
  | { kind: 'bot-catalog' }
  | { kind: 'vault-meta' }
  | { kind: 'cards-get'; model: string }
  | { kind: 'card-put'; card: StoredCard }
  /** Cards and loose-task readings, for carrying them from one eval run to the next (same notes, same model). */
  | { kind: 'model-cache-export' }
  | { kind: 'model-cache-import'; cards: StoredCard[]; inferred: { hash: string; path: string; items: string[] }[] }
  | { kind: 'close' }

export type IndexResponse =
  | { kind: 'opened'; migratedFrom: number; migratedTo: number }
  | { kind: 'reindexed'; indexed: number; removed: number; total: number }
  | { kind: 'note-changed-done' }
  | { kind: 'search-result'; hits: SearchHit[] }
  | { kind: 'backlinks-result'; links: Backlink[] }
  | { kind: 'canvases-result'; canvases: string[] }
  | { kind: 'resolve-link-result'; path: string | null }
  | { kind: 'resolve-links-result'; resolved: Record<string, string | null> }
  | { kind: 'unresolved-result'; entries: { target: string; sources: string[] }[] }
  | { kind: 'graph-result'; graph: GraphData }
  | { kind: 'board-cards-result'; cards: Record<string, BoardCard | null> }
  | { kind: 'boards-result'; boards: BoardSummary[] }
  | { kind: 'dated-notes-result'; notes: DatedNote[] }
  | { kind: 'notes-with-result'; paths: string[] }
  | { kind: 'card-places-result'; places: CardPlace[] }
  | { kind: 'context-result'; notes: NoteContext[] }
  | { kind: 'history-result'; snapshots: Snapshot[] }
  | { kind: 'history-get-result'; snapshot: Snapshot | null }
  | { kind: 'history-prune-result'; removed: number }
  | { kind: 'stats-result'; notes: number; links: number; unresolved: number; tags: number }
  | { kind: 'overview-result'; overview: OverviewIndex }
  | { kind: 'words-total-result'; words: number }
  | { kind: 'snapshot-times-result'; rows: { path: string; ts: number }[] }
  | { kind: 'topics-graph-result'; graph: TopicsGraph }
  | { kind: 'link-sources-result'; paths: string[] }
  | { kind: 'task-rows-result'; rows: TaskRowData[] }
  | { kind: 'notes-in-period-result'; notes: PeriodNote[] }
  | { kind: 'inferred-result'; items: string[] | null }
  | { kind: 'bot-catalog-result'; notes: CatalogNote[] }
  | { kind: 'vault-meta-result'; meta: VaultMeta }
  | { kind: 'cards-result'; cards: StoredCard[] }
  | { kind: 'model-cache'; cards: StoredCard[]; inferred: { hash: string; path: string; items: string[] }[] }
  | { kind: 'ok' }
  | { kind: 'closed' }
  | { kind: 'error'; message: string }

/** A note on a calendar: its path, title and the date (YYYY-MM-DD, or a date and time) its property holds. */
export type DatedNote = { path: string; title: string; date: string }
