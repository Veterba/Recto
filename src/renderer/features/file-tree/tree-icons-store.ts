import { useSyncExternalStore } from 'react'
import { api } from '../../app/api'
import { IPC, IPC_EVENT } from '@shared/ipc'
import { ICONS_FEATURE, parseIcons, withIcon, type IconPick, type TreeIcons } from '@shared/tree-icons'

/**
 * The icons and colours picked for files and folders, for the sidebar's lists (`.recto/icons.json`,
 * shared/tree-icons.ts). Loaded when a vault opens; main writes the file and sends every change, a pick
 * made here or an entry carried along by a rename.
 */

let current: TreeIcons = {}
let listening = false
const listeners = new Set<() => void>()
const changed = (next: TreeIcons): void => {
  current = next
  for (const listener of listeners) listener()
}

export async function loadTreeIcons(): Promise<void> {
  if (!listening) {
    listening = true
    api.on(IPC_EVENT.treeIconsChanged, changed)
  }
  changed(parseIcons(await api.invoke(IPC.stateRead, ICONS_FEATURE)))
}

/** A file or folder's icon and colour, or its own again (`null`). Shown at once; main has the last word. */
export function setTreeIcon(path: string, pick: IconPick | null): void {
  changed(withIcon(current, path, pick, current[path]?.born))
  void api.invoke(IPC.treeIconSet, path, pick)
}

/** A pick shown in the sidebar and not saved yet: the colour while the pad is being dragged. */
export function previewTreeIcon(path: string, pick: IconPick): void {
  changed(withIcon(current, path, pick, current[path]?.born))
}

export const useTreeIcons = (): TreeIcons =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    () => current,
  )
