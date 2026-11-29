/**
 * An option of a select, multi-select or status renamed in every note that
 * holds it: the vault keeps one list of options per property name, so a name
 * changed in the list and left as it was in the notes would turn every one of
 * them into a gray stray.
 *
 * The notes that have the property come from the index; each is read and
 * changed by `renameOptionIn`, so only the value is touched. The note open in
 * the editor (`skip`) is left to the editor, which changes it as an edit the
 * person can undo, without losing what is typed but not yet saved.
 */

import * as vaultFs from './vault-fs'
import { send } from './index-client'
import { renameOptionIn } from '../shared/property-types'

/** The notes that hold `from` under `key`, but `skip`: counted, or (`apply`) changed. */
export async function renameOption(key: string, from: string, to: string, skip: string, apply: boolean): Promise<{ notes: number }> {
  const response = await send({ kind: 'vault-meta' }, 60_000)
  if (response.kind !== 'vault-meta-result') throw new Error('the index gave an unexpected answer')
  const paths = [...new Set(response.meta.properties.filter((p) => p.key === key && p.path !== skip).map((p) => p.path))]
  let notes = 0
  for (const p of paths) if (await renameIn(p, key, from, to, apply)) notes++
  return { notes }
}

/** One note: true when it holds the option (and, applying, was written). Read again if it changed while being written. */
async function renameIn(p: string, key: string, from: string, to: string, apply: boolean): Promise<boolean> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const read = await vaultFs.readFile(p)
    if (!read.ok) return false
    const next = renameOptionIn(read.content, key, from, to)
    if (next === read.content) return false
    if (!apply) return true
    // Not marked as a self-write: if the note is open in another pane, it reloads.
    const written = await vaultFs.writeFile(p, next, { expect: read.content })
    if (written.changed === true) continue
    if (!written.ok) throw new Error(written.error ?? `could not write ${p}`)
    return true
  }
  return false
}
