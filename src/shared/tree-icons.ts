/**
 * The icon and colour picked for a file or folder in the sidebar, in `.recto/icons.json`, keyed by vault
 * path. A rename or move made in Recto carries an entry along (`movedIcons`, from main's `followMove`);
 * one made elsewhere - the Finder, Obsidian - is a path gone and a path new, and the new one takes the
 * entry when it has the same birth time (`rehomedIcons`): a rename keeps a file's or folder's birth
 * time, a copy or a new file does not.
 */

export const ICONS_FEATURE = 'icons'

/** What is picked: an icon, a colour, or both. Neither is the kind's own icon in the theme's colour. */
export type IconPick = {
  /** A lucide icon name, from the picker's set (renderer/ui/icon-choices.ts). */
  icon?: string
  /** `#rrggbb`, picked on the colour pad (the sidebar's, smaller). */
  color?: string
}

export type TreeIcon = IconPick & {
  /** When the file or folder was made, in ms: how it is known again after a rename made outside Recto. */
  born?: number
}

export type TreeIcons = Record<string, TreeIcon>

/** How many entries for paths that are gone are kept, waiting to be found again (a rename outside Recto, an archived note put back). */
const GONE_KEPT = 50

const ICON_NAME = /^[a-z][a-z0-9-]{0,47}$/

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const isColour = (v: unknown): v is string => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v)

/** The saved entries, leaving out anything that is not one: a bad file never blocks the tree. */
export function parseIcons(raw: unknown): TreeIcons {
  const out: TreeIcons = {}
  if (!isRecord(raw)) return out
  for (const [path, value] of Object.entries(raw)) {
    if (!isRecord(value) || path === '') continue
    const entry: TreeIcon = {}
    if (typeof value['icon'] === 'string' && ICON_NAME.test(value['icon'])) entry.icon = value['icon']
    if (isColour(value['color'])) entry.color = value['color']
    if (entry.icon === undefined && entry.color === undefined) continue
    if (typeof value['born'] === 'number' && Number.isFinite(value['born']) && value['born'] > 0) entry.born = value['born']
    out[path] = entry
  }
  return out
}

/** The entries with `path` given this pick; an empty pick (or null) removes it. */
export function withIcon(state: TreeIcons, path: string, pick: IconPick | null, born?: number): TreeIcons {
  const next = { ...state }
  delete next[path]
  if (pick === null || (pick.icon === undefined && pick.color === undefined)) return next
  next[path] = {
    ...(pick.icon !== undefined ? { icon: pick.icon } : {}),
    ...(pick.color !== undefined ? { color: pick.color } : {}),
    ...(born !== undefined ? { born } : {}),
  }
  return next
}

/** `path` after `from` moved to `to`: the item itself, or anything inside the folder `from`. */
function movedPath(path: string, from: string, to: string): string {
  if (path === from) return to
  return path.startsWith(`${from}/`) ? `${to}${path.slice(from.length)}` : path
}

/** The entries after a file or folder moved from `from` to `to`; the same object when none was there. */
export function movedIcons(state: TreeIcons, from: string, to: string): TreeIcons {
  if (from === to) return state
  let changed = false
  const next: TreeIcons = {}
  for (const [path, entry] of Object.entries(state)) {
    const moved = movedPath(path, from, to)
    if (moved !== path) changed = true
    next[moved] = entry
  }
  return changed ? next : state
}

/**
 * Entries whose path is gone, moved to the one `found` path with the same birth time and no entry of its
 * own - renamed or moved outside Recto. A folder goes first and takes what is inside it along. Two found
 * paths with the same birth time: no telling which, so neither. The same object when nothing moved.
 */
export function rehomedIcons(
  state: TreeIcons,
  exists: (path: string) => boolean,
  found: readonly { path: string; born: number }[],
): TreeIcons {
  const byBorn = new Map<number, string[]>()
  for (const f of found) if (state[f.path] === undefined) byBorn.set(f.born, [...(byBorn.get(f.born) ?? []), f.path])
  if (byBorn.size === 0) return state
  const gone = Object.keys(state)
    .filter((path) => state[path]!.born !== undefined && !exists(path))
    .sort((a, b) => a.length - b.length)
  let next = state
  for (const path of gone) {
    // Gone from `next` when its folder took it along.
    const born = next[path]?.born
    if (born === undefined) continue
    const same = byBorn.get(born)
    if (same === undefined || same.length !== 1 || next[same[0]!] !== undefined) continue
    next = movedIcons(next, path, same[0]!)
  }
  return next
}

/** Entries for gone paths past the last `GONE_KEPT` dropped, the earliest first: the file cannot grow for ever. */
export function prunedIcons(state: TreeIcons, exists: (path: string) => boolean, keep = GONE_KEPT): TreeIcons {
  const gone = Object.keys(state).filter((path) => !exists(path))
  if (gone.length <= keep) return state
  const dropped = new Set(gone.slice(0, gone.length - keep))
  return Object.fromEntries(Object.entries(state).filter(([path]) => !dropped.has(path)))
}
