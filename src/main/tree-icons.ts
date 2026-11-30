import fs from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'
import { BrowserWindow } from 'electron'
import { IPC_EVENT } from '../shared/ipc'
import {
  ICONS_FEATURE,
  movedIcons,
  parseIcons,
  prunedIcons,
  rehomedIcons,
  withIcon,
  type IconPick,
  type TreeIcons,
} from '../shared/tree-icons'
import { isHidden, type VaultChange } from '../shared/vault'
import { sendEvent } from './events'
import { resolveInVault } from './paths'
import { readState, writeState } from './state'
import { currentVault } from './vault'

/**
 * The icons and colours picked in the sidebar (`.recto/icons.json`, shared/tree-icons.ts). Only main
 * writes the file: it alone can read an item's birth time, which is how an entry finds its item again
 * after a rename made outside Recto. Every write is sent to the windows.
 */

const read = (): TreeIcons => parseIcons(readState(ICONS_FEATURE))

function save(next: TreeIcons): void {
  writeState(ICONS_FEATURE, next)
  for (const win of BrowserWindow.getAllWindows()) if (!win.isDestroyed()) sendEvent(win, IPC_EVENT.treeIconsChanged, next)
}

/** A vault path's birth time, or null when it is not there (or the disk keeps none). */
function bornOf(root: string, relative: string): number | null {
  try {
    const born = fs.statSync(resolveInVault(root, relative)).birthtimeMs
    return born > 0 ? born : null
  } catch {
    return null
  }
}

const existsIn =
  (root: string) =>
  (relative: string): boolean => {
    try {
      return fs.existsSync(resolveInVault(root, relative))
    } catch {
      return false
    }
  }

/** A file or folder given an icon or colour from its menu, or put back to its own (`null`). Not there: nothing changes. */
export function setTreeIcon(relative: string, pick: IconPick | null): TreeIcons {
  const vault = currentVault()
  const state = read()
  if (vault === null || !existsIn(vault.path)(relative)) return state
  const next = withIcon(state, relative, pick, bornOf(vault.path, relative) ?? undefined)
  save(next)
  return next
}

/** A file or folder moved in Recto: its entry, and those of everything inside it, follow. */
export function treeIconsMoved(from: string, to: string): void {
  try {
    const state = read()
    const next = movedIcons(state, from, to)
    if (next !== state) save(next)
  } catch (err) {
    console.error('[tree-icons]', err)
  }
}

/**
 * Something new appeared in the vault: when an entry's path is gone, the new item with its birth time
 * takes it - the same item, renamed or moved in the Finder or Obsidian. A rename comes from the watcher
 * as the old path gone and, a moment later, the new one added, so this looks at each batch's additions.
 */
export function rehomeTreeIcons(batch: readonly VaultChange[]): void {
  const added = batch.flatMap((change) => (change.type === 'add' || change.type === 'addDir' ? [change.path] : []))
  if (added.length === 0) return
  const vault = currentVault()
  if (vault === null) return
  try {
    const state = read()
    const exists = existsIn(vault.path)
    if (!Object.keys(state).some((p) => !exists(p))) return
    const found = added.flatMap((p) => {
      const born = bornOf(vault.path, p)
      return born === null ? [] : [{ path: p, born }]
    })
    const next = rehomedIcons(state, exists, found)
    if (next !== state) save(next)
  } catch (err) {
    console.error('[tree-icons]', err)
  }
}

/** Every file and folder in the vault with its birth time, hidden ones left out. */
async function everything(root: string): Promise<{ path: string; born: number }[]> {
  const out: { path: string; born: number }[] = []
  const walk = async (dir: string): Promise<void> => {
    const entries = await fsp.readdir(dir, { withFileTypes: true }).catch(() => [])
    for (const entry of entries) {
      if (isHidden(entry.name) || entry.isSymbolicLink()) continue
      const absolute = path.join(dir, entry.name)
      const born = await fsp.stat(absolute).then(
        (s) => s.birthtimeMs,
        () => 0,
      )
      if (born > 0) out.push({ path: path.relative(root, absolute).split(path.sep).join('/'), born })
      if (entry.isDirectory()) await walk(absolute)
    }
  }
  await walk(root)
  return out
}

/**
 * When a vault opens: each entry's birth time brought up to date (an app that saves by replacing a file
 * gives it a new one), an entry whose item was renamed while Recto was closed moved to it, and the
 * oldest entries for items gone for good dropped. Walks the vault only when something is gone.
 */
export async function reconcileTreeIcons(): Promise<void> {
  const vault = currentVault()
  if (vault === null) return
  try {
    const exists = existsIn(vault.path)
    const found = Object.keys(read()).some((p) => !exists(p)) ? await everything(vault.path) : []
    // Read again after the walk: a pick made meanwhile is kept, and another vault may be open by now.
    if (currentVault()?.path !== vault.path) return
    const state = read()
    let next = state
    for (const [p, entry] of Object.entries(state)) {
      const born = bornOf(vault.path, p)
      if (born !== null && born !== entry.born) next = { ...next, [p]: { ...entry, born } }
    }
    if (found.length > 0) next = prunedIcons(rehomedIcons(next, exists, found), exists)
    if (JSON.stringify(next) !== JSON.stringify(state)) save(next)
  } catch (err) {
    console.error('[tree-icons]', err)
  }
}
