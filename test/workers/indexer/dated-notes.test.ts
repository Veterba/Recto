import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { closeDb, open, requireDb } from '../../../src/workers/indexer/db'
import { writeNote } from '../../../src/workers/indexer/index'
import { datedNotes } from '../../../src/workers/indexer/queries'

/** A calendar's notes: those whose date property falls in the range, in a folder when asked. Real SQLite. */

let root = ''
afterEach(() => {
  closeDb()
  fs.rmSync(root, { recursive: true, force: true })
})

describe('notes on a calendar', () => {
  it('are those dated in the range, by the property asked for, in the folder asked for', () => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'recto-dated-'))
    open(root, path.join(root, '.recto', 'index.db'))
    const notes: Record<string, string> = {
      'Trips/Kyoto.md': '---\ndate: 2026-11-24\n---\n# Kyoto\n',
      'Trips/Oslo.md': '---\ndate: 2026-11-30T09:00\n---\n# Oslo\n',
      'Trips/Later.md': '---\ndate: 2026-12-02\n---\n# Later\n',
      'Work/Review.md': '---\ndate: 2026-11-25\ndue: 2026-11-26\n---\n# Review\n',
      'Loose.md': '---\ndate: soon\n---\n# Loose\n',
      'Recto/Chats/Old chat.md': '---\ndate: 2026-11-25\n---\n',
    }
    for (const [p, text] of Object.entries(notes)) requireDb().transaction(() => writeNote(p, text, 1, text.length))()
    expect(datedNotes('date', '2026-11-23', '2026-12-01', null).map((n) => n.path)).toEqual(['Trips/Kyoto.md', 'Work/Review.md', 'Trips/Oslo.md'])
    expect(datedNotes('date', '2026-11-23', '2026-12-01', 'Trips').map((n) => n.path)).toEqual(['Trips/Kyoto.md', 'Trips/Oslo.md'])
    expect(datedNotes('due', '2026-11-23', '2026-12-01', null).map((n) => [n.path, n.date])).toEqual([['Work/Review.md', '2026-11-26']])
  })
})
