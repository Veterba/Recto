import { describe, expect, it } from 'vitest'
import { fingerprint } from '../../../src/shared/export/model'
import { chapters, movedState, parseState, withShown, type ExportState } from '../../../src/shared/export/state'

/** What the Export tab remembers: a folder's chapters, following renames made in Recto and outside it. */

describe('the saved state', () => {
  const state: ExportState = {
    folders: { Book: { chapters: [{ path: 'Book/A.md', text: 'x', included: true }, { path: 'Book/Part/B.md', text: 'y', included: false }] } },
  }

  it('reads back what was written, and nothing for anything else', () => {
    expect(parseState(JSON.parse(JSON.stringify(state)))).toEqual(state)
    expect(parseState(null)).toEqual({ folders: {} })
    expect(parseState({ folders: { X: 3 } })).toEqual({ folders: {} })
  })

  it('a renamed note keeps its place', () => {
    const next = movedState(state, 'Book/A.md', 'Book/Intro.md')
    expect(next.folders['Book']!.chapters.map((c) => c.path)).toEqual(['Book/Intro.md', 'Book/Part/B.md'])
  })

  it('a moved folder takes its chapters and its own order along', () => {
    const next = movedState(state, 'Book', 'Shelf/Book')
    expect(Object.keys(next.folders)).toEqual(['Shelf/Book'])
    expect(next.folders['Shelf/Book']!.chapters.map((c) => c.path)).toEqual(['Shelf/Book/A.md', 'Shelf/Book/Part/B.md'])
  })

  it('a name that only starts the same is not moved', () => {
    expect(movedState(state, 'Boo', 'Bee')).toBe(state)
    expect(movedState(state, 'Book/A', 'Book/Z')).toBe(state)
  })
})

describe('a folder’s chapters', () => {
  const texts: Record<string, string> = { 'B/a.md': 'alpha', 'B/b.md': 'beta', 'B/c.md': 'gamma', 'B/new.md': 'new one' }
  const textOf = (p: string): string => texts[p] ?? ''
  const saved = (paths: string[], included: boolean[] = []) => paths.map((p, i) => ({ path: p, text: fingerprint(textOf(p)), included: included[i] ?? true }))

  it('the first time, in the tree’s order, all of them in', () => {
    expect(chapters(['B/a.md', 'B/b.md'], [], textOf)).toEqual(saved(['B/a.md', 'B/b.md']))
  })

  it('in the saved order, left-out ones still left out; a new note at the end; a deleted one kept aside, missing', () => {
    const got = chapters(['B/a.md', 'B/c.md', 'B/new.md'], saved(['B/c.md', 'B/b.md', 'B/a.md'], [true, true, false]), textOf)
    expect(got.map((c) => [c.path, c.included, c.missing === true])).toEqual([
      ['B/c.md', true, false],
      ['B/b.md', true, true],
      ['B/a.md', false, false],
      ['B/new.md', true, false],
    ])
  })

  it('renamed outside Recto in two steps - gone first, the new one a moment later - it still keeps its place', () => {
    const before = saved(['B/c.md', 'B/a.md'])
    const gone = chapters(['B/a.md'], before, textOf)
    expect(gone.map((c) => [c.path, c.missing === true])).toEqual([
      ['B/c.md', true],
      ['B/a.md', false],
    ])
    texts['B/later.md'] = 'gamma'
    expect(chapters(['B/a.md', 'B/later.md'], gone, textOf).map((c) => c.path)).toEqual(['B/later.md', 'B/a.md'])
  })

  it('reordered, the gone ones are kept after the ones shown', () => {
    const all = [...saved(['B/a.md']), { path: 'B/x.md', text: 'q', included: true, missing: true as const }, ...saved(['B/b.md'])]
    expect(withShown(all, [all[2]!, all[0]!]).map((c) => c.path)).toEqual(['B/b.md', 'B/a.md', 'B/x.md'])
  })

  it('a note renamed outside Recto - gone, and a new one with its text - keeps its place', () => {
    const before = saved(['B/c.md', 'B/a.md'], [true, false])
    texts['B/renamed.md'] = 'gamma'
    const got = chapters(['B/a.md', 'B/renamed.md'], before, textOf)
    expect(got.map((c) => [c.path, c.included])).toEqual([
      ['B/renamed.md', true],
      ['B/a.md', false],
    ])
  })

  it('two new notes with the same text: no telling which, so both are new', () => {
    texts['B/x.md'] = 'gamma'
    texts['B/y.md'] = 'gamma'
    const got = chapters(['B/x.md', 'B/y.md'], saved(['B/c.md']), (p) => (p === 'B/c.md' ? 'gamma' : textOf(p)))
    expect(got.filter((c) => c.missing !== true).map((c) => c.path)).toEqual(['B/x.md', 'B/y.md'])
  })
})
