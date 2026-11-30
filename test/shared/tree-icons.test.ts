import { describe, expect, it } from 'vitest'
import { movedIcons, parseIcons, prunedIcons, rehomedIcons, withIcon, type TreeIcons } from '../../src/shared/tree-icons'

describe('parseIcons', () => {
  it('keeps icons and colours, and leaves out what is not one', () => {
    expect(
      parseIcons({
        Work: { icon: 'briefcase', color: '#3b82f6', born: 1700000000000.5 },
        'Work/plan.md': { color: '#E2584A' },
        'bad colour.md': { color: 'teal' },
        'named colour.md': { color: 'blue' },
        'short hex.md': { color: '#fff' },
        'bad icon.md': { icon: '<svg>' },
        'nothing.md': { born: 5 },
        'not an object.md': 'blue',
        '': { icon: 'star' },
      }),
    ).toEqual({ Work: { icon: 'briefcase', color: '#3b82f6', born: 1700000000000.5 }, 'Work/plan.md': { color: '#E2584A' } })
  })

  it('is empty for anything that is not a record', () => {
    expect(parseIcons(null)).toEqual({})
    expect(parseIcons([{ icon: 'star' }])).toEqual({})
    expect(parseIcons('x')).toEqual({})
  })
})

describe('withIcon', () => {
  it('sets an icon, a colour, and the birth time it is known by', () => {
    expect(withIcon({}, 'a.md', { icon: 'star', color: '#e8cf4a' }, 42)).toEqual({ 'a.md': { icon: 'star', color: '#e8cf4a', born: 42 } })
  })

  it('replaces what was there rather than merging, so a colour can be taken off', () => {
    const state: TreeIcons = { 'a.md': { icon: 'star', color: '#e8cf4a', born: 42 } }
    expect(withIcon(state, 'a.md', { icon: 'star' }, 42)).toEqual({ 'a.md': { icon: 'star', born: 42 } })
  })

  it('an empty pick, or null, puts the item back to its own icon', () => {
    const state: TreeIcons = { 'a.md': { icon: 'star' }, 'b.md': { color: '#e2584a' } }
    expect(withIcon(state, 'a.md', null)).toEqual({ 'b.md': { color: '#e2584a' } })
    expect(withIcon(state, 'b.md', {})).toEqual({ 'a.md': { icon: 'star' } })
  })
})

describe('movedIcons', () => {
  const state: TreeIcons = {
    Work: { color: '#5aaee0' },
    'Work/plan.md': { icon: 'target' },
    'Work/Sub/deep.md': { icon: 'star' },
    'Workshop.md': { icon: 'wrench' },
  }

  it('a renamed folder takes everything inside it along, and nothing that only starts with its name', () => {
    expect(movedIcons(state, 'Work', 'Jobs')).toEqual({
      Jobs: { color: '#5aaee0' },
      'Jobs/plan.md': { icon: 'target' },
      'Jobs/Sub/deep.md': { icon: 'star' },
      'Workshop.md': { icon: 'wrench' },
    })
  })

  it('a moved note takes its own', () => {
    expect(movedIcons(state, 'Work/plan.md', 'Archive/plan.md')['Archive/plan.md']).toEqual({ icon: 'target' })
  })

  it('is the same object when nothing there had an icon', () => {
    expect(movedIcons(state, 'Other.md', 'Elsewhere.md')).toBe(state)
  })
})

describe('rehomedIcons', () => {
  const on = (paths: string[]) => (path: string) => paths.includes(path)

  it('a note renamed outside Recto: the one new path with its birth time takes it', () => {
    const state: TreeIcons = { 'old.md': { icon: 'star', born: 10 } }
    expect(
      rehomedIcons(state, on(['new.md', 'other.md']), [
        { path: 'new.md', born: 10 },
        { path: 'other.md', born: 11 },
      ]),
    ).toEqual({
      'new.md': { icon: 'star', born: 10 },
    })
  })

  it('a folder renamed outside Recto carries what is inside it', () => {
    const state: TreeIcons = { Work: { color: '#5aaee0', born: 1 }, 'Work/plan.md': { icon: 'target', born: 2 } }
    const found = [
      { path: 'Jobs', born: 1 },
      { path: 'Jobs/plan.md', born: 2 },
    ]
    expect(rehomedIcons(state, on(['Jobs', 'Jobs/plan.md']), found)).toEqual({
      Jobs: { color: '#5aaee0', born: 1 },
      'Jobs/plan.md': { icon: 'target', born: 2 },
    })
  })

  it('a note inside a folder with no icon of its own is found on its own', () => {
    const state: TreeIcons = { 'Work/plan.md': { icon: 'target', born: 2 } }
    expect(
      rehomedIcons(state, on(['Jobs', 'Jobs/plan.md']), [
        { path: 'Jobs', born: 1 },
        { path: 'Jobs/plan.md', born: 2 },
      ]),
    ).toEqual({
      'Jobs/plan.md': { icon: 'target', born: 2 },
    })
  })

  it('two new paths with the same birth time: no telling which, so neither', () => {
    const state: TreeIcons = { 'old.md': { icon: 'star', born: 10 } }
    expect(
      rehomedIcons(state, on(['a.md', 'b.md']), [
        { path: 'a.md', born: 10 },
        { path: 'b.md', born: 10 },
      ]),
    ).toBe(state)
  })

  it('never takes over a path that has an icon, nor moves one whose item is still there', () => {
    const state: TreeIcons = {
      'old.md': { icon: 'star', born: 10 },
      'new.md': { icon: 'heart', born: 10 },
      'here.md': { icon: 'sun', born: 20 },
    }
    expect(
      rehomedIcons(state, on(['new.md', 'here.md', 'copy.md']), [
        { path: 'new.md', born: 10 },
        { path: 'copy.md', born: 20 },
      ]),
    ).toBe(state)
  })

  it('an entry with no birth time is left where it is', () => {
    const state: TreeIcons = { 'old.md': { icon: 'star' } }
    expect(rehomedIcons(state, on(['new.md']), [{ path: 'new.md', born: 10 }])).toBe(state)
  })
})

describe('prunedIcons', () => {
  it('keeps every entry for an item that is there, and only the latest ones for items gone', () => {
    const state: TreeIcons = { 'gone1.md': { icon: 'a' }, 'here.md': { icon: 'b' }, 'gone2.md': { icon: 'c' }, 'gone3.md': { icon: 'd' } }
    expect(Object.keys(prunedIcons(state, (p) => p === 'here.md', 2))).toEqual(['here.md', 'gone2.md', 'gone3.md'])
    expect(prunedIcons(state, (p) => p === 'here.md', 3)).toBe(state)
  })
})
