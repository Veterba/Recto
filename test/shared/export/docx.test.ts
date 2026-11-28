import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { zip } from '../../../src/main/zip'
import { toDocx } from '../../../src/shared/export/docx'
import { toHtml } from '../../../src/shared/export/html'
import { paperFor, svgSize, type Document } from '../../../src/shared/export/model'
import { fromMarkdown } from '../../../src/renderer/features/export/from-markdown'

/**
 * A note as a .docx: well-formed parts, and a file another program reads - the
 * Mac's own `textutil` opens it, as Word or Pages would.
 */

const NOTE = `---
tags: draft
---
# The garden

The **soil** wants *compost*, see [the guide](https://example.org) and [[Basil|the basil]].

1. Dig
2. Plant
   - deep
- [x] Water

| Plant | Rows |
|:------|-----:|
| Basil | 3 |

> [!tip] Remember
> Mulch in autumn.

\`\`\`
code here
\`\`\`
`

const doc: Document = {
  options: { style: 'manuscript', paper: 'a4', titlePage: true, title: 'Garden', author: 'Ada Lovelace', noteTitles: true },
  sections: [{ path: 'Garden.md', title: 'Garden', blocks: fromMarkdown(NOTE) }],
}

describe('a note as a Word document', () => {
  const parts = toDocx(doc, new Map())

  it('has the parts Word needs, each well-formed XML', () => {
    expect([...parts.keys()].sort()).toEqual([
      '[Content_Types].xml',
      '_rels/.rels',
      'docProps/core.xml',
      'word/_rels/document.xml.rels',
      'word/document.xml',
      'word/header1.xml',
      'word/numbering.xml',
      'word/styles.xml',
    ])
    const parser = (xml: string): boolean => {
      // Every tag that opens closes, in order.
      const stack: string[] = []
      for (const m of xml.replace(/<\?[^>]*\?>/g, '').matchAll(/<(\/?)([\w:]+)[^>]*?(\/?)>/g)) {
        if (m[3] === '/') continue
        if (m[1] === '/') {
          if (stack.pop() !== m[2]) return false
        } else stack.push(m[2]!)
      }
      return stack.length === 0
    }
    for (const [name, content] of parts) if (typeof content === 'string') expect(parser(content), name).toBe(true)
  })

  it('heads in Word’s own heading styles, real lists, the header with the surname and page', () => {
    const body = parts.get('word/document.xml') as string
    expect(body).toContain('<w:pStyle w:val="Heading1"/>')
    expect(body).toContain('<w:numPr><w:ilvl w:val="1"/>')
    expect(body).toContain('☑ ')
    expect(body).toContain('w:val="right"')
    expect(parts.get('word/header1.xml')).toContain('Lovelace / Garden / ')
    expect(parts.get('word/header1.xml')).toContain('PAGE')
  })

  it.skipIf(process.platform !== 'darwin')('opens in another program, with its words', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'recto-docx-'))
    try {
      const file = path.join(dir, 'Garden.docx')
      fs.writeFileSync(file, zip([...parts]))
      const text = execFileSync('textutil', ['-convert', 'txt', '-stdout', file], { encoding: 'utf8' })
      for (const words of ['Garden', 'by Ada Lovelace', 'The soil wants compost', 'the basil', 'Dig', 'Basil', 'Mulch in autumn.', 'code here'])
        expect(text).toContain(words)
      expect(text).not.toContain('tags: draft')
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })

  it('the printable page has the paper, the header and no count on the title page', () => {
    const html = toHtml(doc, () => null)
    expect(html).toMatch(/size: 8\.268\d*in 11\.69\d*in/)
    expect(html).toContain('"Lovelace / Garden / " counter(page)')
    expect(html).toContain('@page :first { counter-reset: page 0;')
  })
})

describe('in Recto’s look', () => {
  const recto: Document = { ...doc, options: { ...doc.options, style: 'recto' } }
  const parts = toDocx(recto, new Map())

  it('the page number alone in a footer, no header; Arial, spaced paragraphs, no indent', () => {
    expect(parts.has('word/header1.xml')).toBe(false)
    expect(parts.get('word/footer1.xml')).toContain('PAGE')
    expect(parts.get('word/footer1.xml')).not.toContain('Lovelace')
    expect(parts.get('word/_rels/document.xml.rels')).toContain('Target="footer1.xml"')
    expect(parts.get('[Content_Types].xml')).toContain('/word/footer1.xml')
    const styles = parts.get('word/styles.xml') as string
    expect(styles).toContain('w:ascii="Arial"')
    expect(styles).not.toContain('Times New Roman')
    expect(styles).toContain('<w:spacing w:after="160" w:line="336"')
    expect(styles).not.toContain('w:firstLine="720"')
  })

  it('a callout shaded, the table’s first row shaded, no word count on the title page', () => {
    const body = parts.get('word/document.xml') as string
    expect(body).toContain('<w:pStyle w:val="Callout"/>')
    expect(body).toContain('w:fill="F2F2F2"')
    expect(body).not.toContain('words</w:t>')
    expect(parts.get('word/styles.xml')).toContain('w:fill="EEF3FB"')
  })

  it.skipIf(process.platform !== 'darwin')('opens in another program, with its words', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'recto-docx-'))
    try {
      const file = path.join(dir, 'Garden.docx')
      fs.writeFileSync(file, zip([...parts]))
      const text = execFileSync('textutil', ['-convert', 'txt', '-stdout', file], { encoding: 'utf8' })
      for (const words of ['Garden', 'by Ada Lovelace', 'The soil wants compost', 'Remember', 'Mulch in autumn.', 'code here']) expect(text).toContain(words)
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })

  it('a to-do’s box is on its line, with its words', () => {
    const html = toHtml({ ...recto, sections: [{ path: 'A.md', title: 'A', blocks: fromMarkdown('- [ ] Water\n- [x] Dig\n') }] }, () => null)
    expect(html).toContain('<li class="task"><p>☐ Water</p></li>')
    expect(html).toContain('<li class="task"><p>☑ Dig</p></li>')
  })

  it('the printable page: sans-serif, the number at the foot, a line for a rule', () => {
    const html = toHtml({ ...recto, sections: [{ path: 'A.md', title: 'A', blocks: fromMarkdown('One\n\n---\n\nTwo\n') }] }, () => null)
    expect(html).toContain('@bottom-center { content: counter(page);')
    expect(html).not.toContain('@top-right')
    expect(html).not.toContain('Times New Roman')
    expect(html).toContain('<hr>')
    expect(html).not.toContain('words</p>')
  })
})

describe('the paper a region prints on', () => {
  it('US Letter in the US and Canada, A4 in Norway and elsewhere', () => {
    expect(paperFor('US')).toBe('letter')
    expect(paperFor('ca')).toBe('letter')
    expect(paperFor('NO')).toBe('a4')
    expect(paperFor('GB')).toBe('a4')
    expect(paperFor('')).toBe('a4')
  })
})

describe('an SVG picture', () => {
  it('its size from width and height, else its viewBox; none without either', () => {
    expect(svgSize('<svg xmlns="http://www.w3.org/2000/svg" width="120" height="80px"></svg>')).toEqual({ width: 120, height: 80 })
    expect(svgSize('<svg viewBox="0 0 300 150"><rect/></svg>')).toEqual({ width: 300, height: 150 })
    expect(svgSize('<svg width="50%" viewBox="0,0,40,20"/>')).toEqual({ width: 40, height: 20 })
    expect(svgSize('<svg><rect/></svg>')).toBeNull()
    expect(svgSize('not a picture')).toBeNull()
  })

  it('in the .docx: a PNG, and the SVG itself in the extension Word 2016 and later draw', () => {
    const picture: Document = { ...doc, sections: [{ path: 'P.md', title: 'P', blocks: fromMarkdown('![[logo.svg]]\n') }] }
    const svg = new TextEncoder().encode('<svg viewBox="0 0 10 10"/>')
    const parts = toDocx(picture, new Map([['logo.svg', { bytes: new Uint8Array([137, 80, 78, 71]), ext: 'png' as const, width: 10, height: 10, svg }]]))
    expect(parts.get('word/media/image1.png')).toBeDefined()
    expect(parts.get('word/media/image1.svg')).toEqual(svg)
    expect(parts.get('[Content_Types].xml')).toContain('<Default Extension="svg" ContentType="image/svg+xml"/>')
    expect(parts.get('word/document.xml')).toMatch(/<a:blip r:embed="rId\d+"><a:extLst><a:ext uri="\{96DAC541-7B7A-43D3-8B79-37D633B846F1\}"><asvg:svgBlip [^>]*r:embed="rId\d+"\/>/)
    expect(parts.get('word/_rels/document.xml.rels')).toContain('Target="media/image1.svg"')
  })
})

describe('a wide table', () => {
  const table = (cols: number): Document => ({
    ...doc,
    sections: [{ path: 'T.md', title: 'T', blocks: fromMarkdown(`|${' h |'.repeat(cols)}\n|${'---|'.repeat(cols)}\n|${' c |'.repeat(cols)}\n`) }],
  })

  it('five columns or more: set smaller, long words broken, in the PDF and in Word', () => {
    expect(toHtml(table(5), () => null)).toContain('<table class="wide">')
    expect(toDocx(table(5), new Map()).get('word/document.xml')).toContain('<w:pStyle w:val="TableTextWide"/>')
  })

  it('four: as it was', () => {
    expect(toHtml(table(4), () => null)).toContain('<table><thead>')
    expect(toDocx(table(4), new Map()).get('word/document.xml')).not.toContain('TableTextWide')
  })
})
