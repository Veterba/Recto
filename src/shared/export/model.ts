/**
 * A note as a document to export: the blocks and runs a .docx and the print
 * preview are both drawn from, so the two cannot disagree. Made from the
 * note's Markdown by `fromMarkdown` (renderer/features/export/from-markdown.ts).
 */

export type Run =
  | {
      kind: 'text'
      text: string
      bold?: boolean
      italic?: boolean
      strike?: boolean
      code?: boolean
      highlight?: boolean
      /** A web address: a link in the document. A link to a note is only its text. */
      link?: string
    }
  | { kind: 'image'; src: string; alt: string }
  /** `$…$`: an equation in the line, its LaTeX. */
  | { kind: 'math'; tex: string }
  /** `[^id]`: a footnote, with what its definition (`[^id]: …`) says. Numbered where it is written out. */
  | { kind: 'footnote'; id: string; blocks: Block[] }
  | { kind: 'break' }

export type Align = 'left' | 'center' | 'right' | null

export type ListItem = {
  /** null: not a task; true / false: ticked or not. */
  task: boolean | null
  blocks: Block[]
}

export type Block = (
  | { kind: 'heading'; level: number; runs: Run[] }
  | { kind: 'para'; runs: Run[] }
  | { kind: 'list'; ordered: boolean; start: number; items: ListItem[] }
  | { kind: 'quote'; blocks: Block[]; callout?: { type: string; title: string } }
  | { kind: 'code'; text: string; lang: string }
  | { kind: 'math'; tex: string }
  | { kind: 'table'; align: Align[]; rows: Run[][][]; caption?: string }
  | { kind: 'rule' }
  /**
   * `![[Note]]` alone on its line, `#Heading` or `#^block` after the name as `anchor`: the note's text,
   * put in before the document is made (renderer/features/export/build.ts); until then, or when it
   * cannot be, its name.
   */
  | { kind: 'embed'; target: string; anchor: string | null }
  /** A ```calendar block, its settings: drawn from the Mac's calendars and the vault's dated notes before the document is made (build.ts). */
  | { kind: 'calendar'; source: string }
) & {
  /** The note's line the block starts on (0-based). */
  line: number
  /** Its Obsidian block id (`^id` at its end, not shown): what `![[Note#^id]]` puts in. */
  id?: string
}

/** One note in the document: a chapter when there are several. */
export type Section = { path: string; title: string; blocks: Block[] }

export type Paper = 'letter' | 'a4'

/**
 * How the pages look. A manuscript is the submission form: Times 12 pt,
 * double-spaced, indented, "Surname / Title / page" at the top. Recto's look
 * reads like the note does in the app: sans-serif, spaced paragraphs,
 * headings in their sizes, the page number at the foot.
 */
export type ExportStyle = 'manuscript' | 'recto'

export const STYLES: Record<ExportStyle, { label: string; hint: string }> = {
  manuscript: {
    label: 'Manuscript',
    hint: 'Manuscript form: Times New Roman 12 pt, double-spaced, the surname, title and page number at the top of each page.',
  },
  recto: {
    label: 'Recto look',
    hint: 'Helvetica Neue 11 pt (Arial in Word), paragraphs spaced apart, headings in their sizes, the page number at the foot of each page.',
  },
}

/** Countries that print on US Letter; everywhere else uses A4. */
const LETTER_COUNTRIES = new Set(['US', 'CA', 'MX', 'PH', 'CL', 'CO', 'VE', 'PR'])

/** The paper a country prints on, from its two-letter code (the Mac's region). */
export const paperFor = (country: string): Paper => (LETTER_COUNTRIES.has(country.toUpperCase()) ? 'letter' : 'a4')

export type ExportOptions = {
  style: ExportStyle
  paper: Paper
  titlePage: boolean
  title: string
  author: string
  /** Each note's name as a heading over it, when there are several. */
  noteTitles: boolean
}

/** Page sizes and margins in twentieths of a point (twips): the .docx and the preview read the same numbers. */
export const PAPERS: Record<Paper, { width: number; height: number; margin: number; label: string }> = {
  letter: { width: 12240, height: 15840, margin: 1440, label: 'US Letter' },
  a4: { width: 11906, height: 16838, margin: 1440, label: 'A4' },
}

export type Document = { options: ExportOptions; sections: Section[] }

/** The words of the document, for the title page's "about N words". */
export function wordCount(doc: Document): number {
  let n = 0
  const runs = (rs: Run[]): void => {
    for (const r of rs) if (r.kind === 'text') n += r.text.split(/\s+/).filter((w) => /\w/.test(w)).length
  }
  const blocks = (bs: Block[]): void => {
    for (const b of bs) {
      if (b.kind === 'heading' || b.kind === 'para') runs(b.runs)
      else if (b.kind === 'list') for (const item of b.items) blocks(item.blocks)
      else if (b.kind === 'quote') blocks(b.blocks)
      else if (b.kind === 'table') for (const row of b.rows) for (const cell of row) runs(cell)
    }
  }
  for (const s of doc.sections) blocks(s.blocks)
  return n
}

/** Manuscript rounding: to the nearest hundred, or the nearest ten below a thousand. */
export const roundedWords = (n: number): number => (n < 1000 ? Math.round(n / 10) * 10 : Math.round(n / 100) * 100)

/** A table this wide is set smaller, its long words broken, to stay on the page (both writers). */
export const WIDE_TABLE_COLUMNS = 5

/** FNV-1a, as a short base-36 string: a fingerprint, not a secret. */
export function fingerprint(text: string): string {
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return (h >>> 0).toString(36)
}

/** A note that opens with its own name as a heading (as most do): its chapter heading would say it twice. */
export function opensWithItsName(section: Section): boolean {
  const first = section.blocks[0]
  if (first?.kind !== 'heading') return false
  const text = first.runs.map((r) => (r.kind === 'text' ? r.text : '')).join('')
  return text.trim().toLowerCase() === section.title.trim().toLowerCase()
}

const plainText = (runs: readonly Run[]): string => runs.map((r) => (r.kind === 'text' ? r.text : '')).join('')
const sameHeading = (a: string, b: string): boolean => a.trim().replace(/\s+/g, ' ').toLowerCase() === b.trim().replace(/\s+/g, ' ').toLowerCase()

/**
 * The part of a note an embed asks for: all of it; `Heading` - that heading and what is under it, up to
 * the next heading as high (of `A#B`, the last); `^id` - the block with that id. Nothing when it is not there.
 */
export function anchored(blocks: readonly Block[], anchor: string | null): Block[] {
  if (anchor === null) return [...blocks]
  if (anchor.startsWith('^')) {
    const block = blocks.find((b) => b.id === anchor.slice(1))
    return block === undefined ? [] : [block]
  }
  const name = anchor.split('#').pop() ?? anchor
  const at = blocks.findIndex((b) => b.kind === 'heading' && sameHeading(plainText(b.runs), name))
  const head = blocks[at]
  if (head?.kind !== 'heading') return []
  let end = at + 1
  while (end < blocks.length) {
    const b = blocks[end]!
    if (b.kind === 'heading' && b.level <= head.level) break
    end++
  }
  return blocks.slice(at, end)
}

/**
 * An SVG's size in pixels, from its `width`/`height` (px or plain numbers) or else its `viewBox`; null when
 * it has neither, or is not an SVG.
 */
export function svgSize(text: string): { width: number; height: number } | null {
  const tag = /<svg\b[^>]*>/i.exec(text)?.[0]
  if (tag === undefined) return null
  const attr = (name: string): string | undefined => new RegExp(`\\s${name}\\s*=\\s*["']([^"']*)["']`, 'i').exec(tag)?.[1]
  const px = (v: string | undefined): number | null => (v !== undefined && /^\s*[\d.]+\s*(px)?\s*$/.test(v) ? parseFloat(v) : null)
  const box = attr('viewBox')?.trim().split(/[\s,]+/).map(Number)
  const boxW = box !== undefined && box.length === 4 && box[2]! > 0 ? box[2]! : null
  const boxH = box !== undefined && box.length === 4 && box[3]! > 0 ? box[3]! : null
  const width = px(attr('width')) ?? boxW
  const height = px(attr('height')) ?? boxH
  return width === null || height === null || width <= 0 || height <= 0 ? null : { width, height }
}
