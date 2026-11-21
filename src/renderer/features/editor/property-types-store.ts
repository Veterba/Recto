import { useSyncExternalStore } from 'react'
import { api } from '../../app/api'
import { IPC } from '@shared/ipc'
import { coerceSettings, typesFromObsidian, type PropertyKind, type PropertyOption } from '@shared/property-types'

/**
 * The vault's property types, for the properties panel: Recto's own
 * (`.recto/properties.json`) and Obsidian's (`.obsidian/types.json`, read only),
 * and the options of each select, multi-select and status. Loaded when a vault
 * opens; a type or an option changed in the panel is written at once.
 */

export type PropertyTypes = {
  own: Readonly<Record<string, PropertyKind>>
  obsidian: Readonly<Record<string, PropertyKind>>
  options: Readonly<Record<string, PropertyOption[]>>
}

let current: PropertyTypes = { own: {}, obsidian: {}, options: {} }
const listeners = new Set<() => void>()
const changed = (next: PropertyTypes): void => {
  current = next
  for (const listener of listeners) listener()
}

export async function loadPropertyTypes(): Promise<void> {
  const [own, obsidian] = await Promise.all([api.invoke(IPC.stateRead, 'properties'), api.invoke(IPC.fsReadText, '.obsidian/types.json')])
  const settings = coerceSettings(own)
  changed({ own: settings.types, options: settings.options, obsidian: typesFromObsidian(obsidian.ok ? obsidian.content : null) })
}

/** A property name's type, for every note of the vault. */
export function setPropertyType(key: string, kind: PropertyKind): void {
  changed({ ...current, own: { ...current.own, [key]: kind } })
  save()
}

/** A select's, multi-select's or status's options, for every note of the vault. */
export function setPropertyOptions(key: string, options: PropertyOption[]): void {
  changed({ ...current, options: { ...current.options, [key]: options } })
  save()
}

const save = (): void => void api.invoke(IPC.stateWrite, 'properties', { types: current.own, options: current.options })

export const usePropertyTypes = (): PropertyTypes =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    () => current,
  )
