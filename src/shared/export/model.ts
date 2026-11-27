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
  | { kind: 'table'; align: Align[]; rows: Run[][][] }
  | { kind: 'rule' }
) & {
  /** The note's line the block starts on (0-based), for a click in the preview to find it. */
  line: number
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
