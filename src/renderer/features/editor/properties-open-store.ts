import { useSyncExternalStore } from 'react'
import { api } from '../../app/api'
import { IPC } from '@shared/ipc'

/**
 * The notes whose properties are open, each as it was left: opened in one
 * note, they are open there the next time it is opened - after a restart too
 * (`.recto/properties-open.json`) - and closed in another, closed there. A
 * note they were never opened in has them closed, as every note had.
 *
 * They used to close on every note opened, so a note worked on through its
 * properties had them shut each time it was come back to.
 */

let open: ReadonlySet<string> = new Set()
const listeners = new Set<() => void>()
const changed = (next: ReadonlySet<string>): void => {
  open = next
  for (const listener of listeners) listener()
}

let timer: number | undefined
// Written a moment after the last change, not on each: opening and closing a few notes is one write.
const save = (): void => {
  window.clearTimeout(timer)
  timer = window.setTimeout(() => void api.invoke(IPC.stateWrite, 'properties-open', { notes: [...open].sort() }), 300)
}

export async function loadOpenProperties(): Promise<void> {
  const raw = await api.invoke(IPC.stateRead, 'properties-open')
  const notes = raw !== null && typeof raw === 'object' ? (raw as { notes?: unknown }).notes : undefined
  changed(new Set(Array.isArray(notes) ? notes.filter((n): n is string => typeof n === 'string') : []))
}

/** This note's properties opened or closed, for the next time it is opened. */
export function setPropertiesOpen(path: string, isOpen: boolean): void {
  if (open.has(path) === isOpen) return
  const next = new Set(open)
  if (isOpen) next.add(path)
  else next.delete(path)
  changed(next)
  save()
}

/** A note or folder renamed or moved: the notes in it keep what they had. */
export function renameOpenProperties(from: string, to: string): void {
  const moved = (p: string): string => (p === from ? to : p.startsWith(`${from}/`) ? `${to}${p.slice(from.length)}` : p)
  if (![...open].some((p) => moved(p) !== p)) return
  changed(new Set([...open].map(moved)))
  save()
}

export const usePropertiesOpen = (path: string): boolean =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    () => open.has(path),
  )
