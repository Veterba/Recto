import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { zip } from '../../../src/main/zip'
import { toDocx } from '../../../src/shared/export/docx'
import { toHtml } from '../../../src/shared/export/html'
import type { Block, Document } from '../../../src/shared/export/model'
import { fromMarkdown } from '../../../src/renderer/features/export/from-markdown'

/** Footnotes: Word's own in the .docx, the chapter's notes at its end in the PDF. */

const NOTE = 'Soil is key[^1] and so is sun[^sun].\n\n[^1]: Compost, loam and grit.\n[^sun]: Six hours a day,\n    at least.\n\nA missing one[^none].\n\nAfter.\n'
const blocks = fromMarkdown(NOTE)
const doc: Document = { options: { style: 'manuscript', paper: 'a4', titlePage: false, title: 'F', author: '', noteTitles: true }, sections: [{ path: 'F.md', title: 'F', blocks }] }
const words = (b: Block): string => (b.kind === 'para' ? b.runs.map((r) => (r.kind === 'text' ? r.text : r.kind === 'footnote' ? `<${r.id}>` : '')).join('') : b.kind)

describe('footnotes read from a note', () => {
  it('a reference carries what its definition says; the definitions are not text of their own', () => {
    expect(blocks.map(words)).toEqual(['Soil is key<1> and so is sun<sun>.', 'A missing one[^none].', 'After.'])
    const sun = blocks[0]!.kind === 'para' ? blocks[0]!.runs.find((r) => r.kind === 'footnote' && r.id === 'sun') : undefined
    expect(sun?.kind === 'footnote' ? sun.blocks.map(words) : []).toEqual(['Six hours a day, at least.'])
  })

  it('the lines after keep their numbers', () => {
    expect(blocks.map((b) => b.line)).toEqual([0, 6, 8])
  })
})

describe('footnotes written out', () => {
  it('the .docx: Word’s footnotes, with their references in the text', () => {
    const parts = toDocx(doc, new Map())
    const body = parts.get('word/document.xml') as string
    const notes = parts.get('word/footnotes.xml') as string
    expect(body.match(/<w:footnoteReference w:id="\d+"\/>/g)).toHaveLength(2)
    expect(notes).toContain('w:type="separator"')
    expect(notes).toContain('<w:footnote w:id="1">')
    expect(notes).toContain('Compost, loam and grit.')
    expect(notes).toContain('Six hours a day, at least.')
    expect(parts.get('word/_rels/document.xml.rels')).toContain('Target="footnotes.xml"')
    expect(parts.get('[Content_Types].xml')).toContain('/word/footnotes.xml')
  })

  it('a note’s list and code are kept in Word’s footnote, as well as its paragraphs', () => {
    const listed = fromMarkdown('See[^1].\n\n[^1]: Three kinds:\n    - loam\n    - clay\n\n    ```\n    pH 6.5\n    ```\n')
    const notes = toDocx({ ...doc, sections: [{ path: 'L.md', title: 'L', blocks: listed }] }, new Map()).get('word/footnotes.xml') as string
    expect(notes).toContain('Three kinds:')
    expect(notes).toContain('loam')
    expect(notes).toContain('clay')
    expect(notes).toContain('pH 6.5')
  })

  it('a document with none has no footnotes part', () => {
    const plain = toDocx({ ...doc, sections: [{ path: 'P.md', title: 'P', blocks: fromMarkdown('No notes.\n') }] }, new Map())
    expect(plain.has('word/footnotes.xml')).toBe(false)
  })

  it.skipIf(process.platform !== 'darwin')('the .docx opens in another program', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'recto-fn-'))
    try {
      const file = path.join(dir, 'F.docx')
      fs.writeFileSync(file, zip([...toDocx(doc, new Map())]))
      expect(execFileSync('textutil', ['-convert', 'txt', '-stdout', file], { encoding: 'utf8' })).toContain('Soil is key')
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })

  it('the PDF: numbers in the text, the notes at the chapter’s end, in order', () => {
    const html = toHtml(doc, () => null)
    expect(html).toContain('Soil is key<sup class="fn">1</sup> and so is sun<sup class="fn">2</sup>.')
    expect(html).toMatch(/<section class="notes"><p class="notes-title">Notes<\/p><ol><li>Compost, loam and grit.<\/li><li>Six hours a day, at least.<\/li><\/ol><\/section><\/section>/)
  })
})
