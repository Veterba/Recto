import chokidar, { type FSWatcher } from 'chokidar'
import path from 'node:path'
import type { BrowserWindow } from 'electron'
import { VAULT_STATE_DIR, type VaultChange } from '../shared/vault'
import { send } from './index-client'
import { currentVault } from './vault'
import { IPC_EVENT } from '../shared/ipc'
import { sendEvent } from './events'
import { leavesVault, realPath } from './paths'
import { isTempWrite } from './vault-fs'
import { rehomeTreeIcons } from './tree-icons'

/**
 * Watches the vault and pushes changes to the renderer.
 *
 * Two things here are load-bearing:
 *
 * 1. **Self-write suppression.** Saving a note fires a `change` event that looks
 *    exactly like someone editing the file in another app. Without suppression
 *    the editor reloads the buffer from disk mid-keystroke and eats what you
 *    just typed. Every app in this category has shipped that bug at least once.
 *
 * 2. **Batching.** A folder rename or a git checkout emits hundreds of events.
 *    Sending each one across IPC re-renders the file tree hundreds of times.
 */

const SELF_WRITE_TTL_MS = 2_000
const BATCH_MS = 60

let watcher: FSWatcher | null = null
let queue: VaultChange[] = []
let flushTimer: NodeJS.Timeout | null = null
let target: BrowserWindow | null = null

/** Absolute path -> expiry. Entries also clear on their matching event. */
const selfWrites = new Map<string, number>()

/**
 * Declare that we are about to write this path ourselves, so the resulting
 * watcher event is ignored. The TTL is a backstop: if the write fails, or the
 * platform coalesces the event away, the entry must not suppress a real edit
 * forever.
 */
export function markSelfWrite(relative: string): void {
  const vault = currentVault()
  if (!vault) return
  // Keyed by the real path, because that is what the watcher reports.
  selfWrites.set(path.resolve(watchedRoot(vault.path), relative), Date.now() + SELF_WRITE_TTL_MS)
}

/**
 * The vault's real path. The watcher must not follow symlinks (one pointing at
 * ~ would have it watch the whole home folder, and report files from outside
 * the vault), so it watches the real folder - which also keeps a vault opened
 * through a symlinked path working.
 */
function watchedRoot(vaultPath: string): string {
  try {
    return realPath(vaultPath)
  } catch {
    return vaultPath
  }
}

function isSelfWrite(absolute: string): boolean {
  const expiry = selfWrites.get(absolute)
  if (expiry === undefined) return false
  selfWrites.delete(absolute)
  // An expired entry is treated as a real change: better a redundant reload
  // than a silently swallowed edit from another app.
  return Date.now() <= expiry
}

function flush(): void {
  flushTimer = null
  if (queue.length === 0) return
  const batch = queue
  queue = []

  // An item renamed or moved outside Recto keeps its icon: before the tree hears of it.
  rehomeTreeIcons(batch)
  if (target && !target.isDestroyed()) sendEvent(target, IPC_EVENT.vaultChanged, batch)

  // Feed the same batch to the index: notes and canvases to read, any other
  // file only to know it is there (a link may name it). A directory event
  // carries no file.
  const changes = batch
    .filter((change) => change.type === 'add' || change.type === 'change' || change.type === 'unlink')
    .map((change) => ({
      type: change.type === 'unlink' ? ('removed' as const) : ('upserted' as const),
      path: 'path' in change ? change.path : '',
    }))
    .filter((change) => change.path !== '')

  if (changes.length > 0) {
    void send({ kind: 'note-changed', changes }, 30_000).catch((err: unknown) => {
      console.error('[indexer] note-changed failed', err)
    })
  }
}

/** Feed one note to the index without telling the renderer anything changed. */
function indexNote(relative: string): void {
  if (!/\.(md|canvas)$/i.test(relative)) return
  void send({ kind: 'note-changed', changes: [{ type: 'upserted', path: relative }] }, 30_000).catch(() => undefined)
}

function enqueue(change: VaultChange): void {
  queue.push(change)
  if (flushTimer === null) flushTimer = setTimeout(flush, BATCH_MS)
}

export function startWatching(window: BrowserWindow): void {
  stopWatching()
  const vault = currentVault()
  if (!vault) return

  target = window
  const root = watchedRoot(vault.path)
  const toRelative = (absolute: string): string => path.relative(root, absolute).split(path.sep).join('/')

  watcher = chokidar.watch(root, {
    ignoreInitial: true,
    // The initial tree comes from `fs:tree`; the watcher only reports changes.
    ignored: (candidate: string) => {
      const name = path.basename(candidate)
      if (candidate === root) return false
      // Our own atomic writes land as a temp file before the rename.
      if (isTempWrite(name)) return true
      return name === VAULT_STATE_DIR || name === 'node_modules' || name.startsWith('.') || name.startsWith('~$')
    },
    awaitWriteFinish: { stabilityThreshold: 120, pollInterval: 30 },
    followSymlinks: false,
  })

  // A symlink itself is still reported. One that points outside the vault is
  // never passed on: not to the tree, not to the index. Removals pass, since
  // there is nothing left to read.
  const outside = (absolute: string): boolean => leavesVault(root, absolute)

  watcher
    .on('add', (absolute, stat) => {
      if (outside(absolute)) return
      const relative = toRelative(absolute)
      // A file the app created lands here, not in 'change': chokidar coalesces
      // the create and the first write into one 'add'. Suppressing it outright
      // meant a note created in the app was never indexed at all - it had no
      // backlinks and did not appear on a board until something edited it again.
      if (isSelfWrite(absolute)) {
        indexNote(relative)
        // An atomic save over an existing file can arrive as an add.
        enqueue({ type: 'written', path: relative, mtime: stat?.mtimeMs ?? 0, size: stat?.size ?? 0 })
        return
      }
      enqueue({ type: 'add', path: relative, mtime: stat?.mtimeMs ?? 0, size: stat?.size ?? 0 })
    })
    .on('change', (absolute, stat) => {
      if (outside(absolute)) return
      const relative = toRelative(absolute)
      if (isSelfWrite(absolute)) {
        // Suppression stops the EDITOR reloading its buffer. The index still
        // has to see the new content, or search goes stale on every save; and
        // the window is told it was written, for an open note with nothing
        // unsaved (VaultChange 'written').
        indexNote(relative)
        enqueue({ type: 'written', path: relative, mtime: stat?.mtimeMs ?? 0, size: stat?.size ?? 0 })
        return
      }
      enqueue({ type: 'change', path: relative, mtime: stat?.mtimeMs ?? 0, size: stat?.size ?? 0 })
    })
    .on('unlink', (absolute) => {
      if (isSelfWrite(absolute)) return
      enqueue({ type: 'unlink', path: toRelative(absolute) })
    })
    .on('addDir', (absolute) => {
      if (!outside(absolute)) enqueue({ type: 'addDir', path: toRelative(absolute) })
    })
    .on('unlinkDir', (absolute) => enqueue({ type: 'unlinkDir', path: toRelative(absolute) }))
    .on('ready', () => enqueue({ type: 'ready' }))
    .on('error', (err) => {
      // A watcher error must not take the app down; the tree can still be
      // refreshed manually and the vault is still readable.
      console.error('[watcher]', err)
    })

  // Stale suppressions would otherwise accumulate for the life of the process.
  const sweep = setInterval(() => {
    const now = Date.now()
    for (const [file, expiry] of selfWrites) if (expiry < now) selfWrites.delete(file)
  }, SELF_WRITE_TTL_MS)
  sweep.unref()
}

export function stopWatching(): void {
  void watcher?.close()
  watcher = null
  target = null
  queue = []
  if (flushTimer !== null) {
    clearTimeout(flushTimer)
    flushTimer = null
  }
  selfWrites.clear()
}
