import { fingerprint } from './model'

/**
 * What the Export tab remembers, in `.recto/export.json`: a folder's chapter order and the notes left
 * out of it. Paths are vault paths; a rename or move made in Recto carries them along (`movedState`,
 * from main's `followMove`); one made elsewhere - the Finder, Obsidian, a sync - is a note gone and a
 * note new, matched by their text (`chapters`).
 */

export type Chapter = {
  path: string
  /** Its text's fingerprint when last exported: how a note renamed outside Recto is known again. */
  text: string
  included: boolean
  /**
   * Gone from the folder, kept in its place: a rename made outside Recto comes as a note gone and, a
   * moment later, a note new - which takes this place if its text is the same. Not shown.
   */
  missing?: true
}

/** How many gone chapters are kept, waiting to be found again: the latest. */
const MISSING_KEPT = 20

export type ExportState = {
  folders: Record<string, { chapters: Chapter[] }>
}

export const emptyState = (): ExportState => ({ folders: {} })

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

/** The saved state, or an empty one for anything that is not it. */
export function parseState(raw: unknown): ExportState {
  const state = emptyState()
  if (!isRecord(raw)) return state
  if (isRecord(raw['folders']))
    for (const [folder, value] of Object.entries(raw['folders'])) {
      if (!isRecord(value) || !Array.isArray(value['chapters'])) continue
      const chapters = value['chapters'].flatMap((c): Chapter[] =>
        isRecord(c) && typeof c['path'] === 'string'
          ? [{ path: c['path'], text: typeof c['text'] === 'string' ? c['text'] : '', included: c['included'] !== false, ...(c['missing'] === true ? { missing: true as const } : {}) }]
          : [],
      )
      state.folders[folder] = { chapters }
    }
  return state
}

/** `path` after `from` moved to `to`: the note itself, or anything inside the folder `from`. */
function movedPath(path: string, from: string, to: string): string {
  if (path === from) return to
  return path.startsWith(`${from}/`) ? `${to}${path.slice(from.length)}` : path
}

/** The state after a note or folder moved from `from` to `to`; the same object when nothing in it was there. */
export function movedState(state: ExportState, from: string, to: string): ExportState {
  let changed = false
  const move = (path: string): string => {
    const next = movedPath(path, from, to)
    if (next !== path) changed = true
    return next
  }
  const folders: ExportState['folders'] = {}
  for (const [folder, value] of Object.entries(state.folders))
    folders[move(folder)] = { chapters: value.chapters.map((c) => ({ ...c, path: move(c.path) })) }
  return changed ? { folders } : state
}

/**
 * A folder's chapters as they are now, from the notes in it (in the tree's order) and the order saved
 * for it: saved ones first, in their order; a saved note that is gone, replaced by a new one with the
 * same text (renamed outside Recto), or else kept in its place as missing; the rest of the new ones
 * after, in the tree's order. Each one's text fingerprint is brought up to date.
 */
export function chapters(present: readonly string[], saved: readonly Chapter[], textOf: (path: string) => string): Chapter[] {
  const here = new Set(present)
  const known = new Set(saved.map((c) => c.path))
  const fresh = present.filter((p) => !known.has(p))
  const byText = new Map<string, string[]>()
  for (const p of fresh) {
    const t = fingerprint(textOf(p))
    byText.set(t, [...(byText.get(t) ?? []), p])
  }
  const adopted = new Set<string>()
  const ordered: Chapter[] = []
  for (const c of saved) {
    let path: string | undefined = here.has(c.path) ? c.path : undefined
    if (path === undefined && c.text !== '') {
      // One new note with exactly its text: the same note, renamed. Two or more: no telling which.
      const same = byText.get(c.text)
      if (same !== undefined && same.length === 1 && !adopted.has(same[0]!)) path = same[0]
    }
    if (path === undefined) {
      ordered.push({ ...c, missing: true })
      continue
    }
    adopted.add(path)
    ordered.push({ path, text: fingerprint(textOf(path)), included: c.included })
  }
  for (const p of fresh) if (!adopted.has(p)) ordered.push({ path: p, text: fingerprint(textOf(p)), included: true })
  // Past that many gone ones, the first in the order forgotten: a note deleted for good is not looked for for ever.
  let missing = ordered.filter((c) => c.missing === true).length
  return ordered.filter((c) => c.missing !== true || missing-- <= MISSING_KEPT)
}

/** The chapters shown, put in a new order (or ticked): the gone ones kept, after them. */
export const withShown = (all: readonly Chapter[], shown: readonly Chapter[]): Chapter[] => [...shown, ...all.filter((c) => c.missing === true)]
