import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/** The sidebar's icons in `.recto/icons.json`, on a real folder: picked, carried by a move, found again after a rename outside Recto. */

let root = ''
const sent: unknown[] = []
vi.mock('electron', () => ({
  BrowserWindow: {
    getAllWindows: () => [{ isDestroyed: () => false, webContents: { send: (_: string, icons: unknown) => sent.push(icons) } }],
  },
}))
vi.mock('../../src/main/vault', () => ({ currentVault: () => ({ path: root, name: 'v' }) }))

const { setTreeIcon, treeIconsMoved, rehomeTreeIcons, reconcileTreeIcons } = await import('../../src/main/tree-icons')

const saved = (): Record<string, { icon?: string; color?: string; born?: number }> =>
  JSON.parse(fs.readFileSync(path.join(root, '.recto', 'icons.json'), 'utf8'))
const write = (relative: string): void => {
  fs.mkdirSync(path.dirname(path.join(root, relative)), { recursive: true })
  fs.writeFileSync(path.join(root, relative), '# x\n')
}

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'recto-icons-'))
  sent.length = 0
})
afterEach(() => fs.rmSync(root, { recursive: true, force: true }))

describe('tree icons', () => {
  it('a pick is saved with the item’s birth time and sent to the windows', () => {
    write('Work/plan.md')
    setTreeIcon('Work', { color: '#5aaee0' })
    const entry = saved()['Work']!
    expect(entry.color).toBe('#5aaee0')
    expect(entry.born).toBe(fs.statSync(path.join(root, 'Work')).birthtimeMs)
    expect(sent.at(-1)).toEqual(saved())
  })

  it('nothing is saved for a path that is not there, or outside the vault', () => {
    setTreeIcon('missing.md', { icon: 'star' })
    setTreeIcon('../outside.md', { icon: 'star' })
    expect(fs.existsSync(path.join(root, '.recto', 'icons.json'))).toBe(false)
  })

  it('a folder moved in Recto takes its own entry and those of what is in it', () => {
    write('Work/plan.md')
    setTreeIcon('Work', { color: '#5aaee0' })
    setTreeIcon('Work/plan.md', { icon: 'target' })
    fs.renameSync(path.join(root, 'Work'), path.join(root, 'Jobs'))
    treeIconsMoved('Work', 'Jobs')
    expect(Object.keys(saved())).toEqual(['Jobs', 'Jobs/plan.md'])
  })

  it('a note renamed in the Finder keeps its icon when the watcher reports the new name', () => {
    write('old.md')
    setTreeIcon('old.md', { icon: 'star', color: '#e8cf4a' })
    fs.renameSync(path.join(root, 'old.md'), path.join(root, 'new.md'))
    // As chokidar reports a rename: the old path gone, then the new one added.
    rehomeTreeIcons([{ type: 'unlink', path: 'old.md' }])
    expect(Object.keys(saved())).toEqual(['old.md'])
    rehomeTreeIcons([{ type: 'add', path: 'new.md' }])
    expect(saved()['new.md']).toMatchObject({ icon: 'star', color: '#e8cf4a' })
    expect(saved()['old.md']).toBeUndefined()
  })

  it('a new note is not mistaken for a renamed one', () => {
    write('old.md')
    setTreeIcon('old.md', { icon: 'star' })
    fs.rmSync(path.join(root, 'old.md'))
    write('fresh.md')
    rehomeTreeIcons([{ type: 'add', path: 'fresh.md' }])
    expect(Object.keys(saved())).toEqual(['old.md'])
  })

  it('a folder renamed while Recto was closed is found again when the vault opens', async () => {
    write('Work/plan.md')
    setTreeIcon('Work', { color: '#5cd49a', icon: 'briefcase' })
    fs.renameSync(path.join(root, 'Work'), path.join(root, 'Jobs'))
    await reconcileTreeIcons()
    expect(saved()).toEqual({ Jobs: { icon: 'briefcase', color: '#5cd49a', born: fs.statSync(path.join(root, 'Jobs')).birthtimeMs } })
  })

  it('an item replaced at its path gets the new birth time when the vault opens', async () => {
    write('a.md')
    setTreeIcon('a.md', { icon: 'star' })
    fs.writeFileSync(path.join(root, '.recto', 'icons.json'), JSON.stringify({ 'a.md': { icon: 'star', born: 1 } }))
    await reconcileTreeIcons()
    expect(saved()['a.md']!.born).toBe(fs.statSync(path.join(root, 'a.md')).birthtimeMs)
  })
})
