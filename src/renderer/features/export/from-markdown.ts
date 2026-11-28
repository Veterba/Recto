import { GFM, parser as baseParser } from '@lezer/markdown'
import type { SyntaxNode } from '@lezer/common'
import { parseFrontmatter } from '@shared/frontmatter'
import type { Align, Block, ListItem, Run } from '@shared/export/model'
import { noSetextHeadings, obsidianSyntax } from '../editor/obsidian-syntax'

/**
 * A note's Markdown as the blocks of a document (shared/export/model.ts), read
 * with the editor's own grammar - GFM and Obsidian's math, comments and
 * footnote marks - so a note exports as it is drawn: lists nested, tables with
 * their alignment, a callout as a callout.
 *
 * What a document cannot hold is reduced, never dropped silently: a link to a
 * note keeps its words, an embed that is not a picture its name. Properties and
 * `%%` comments are left out, as they are not part of the text.
 */

const parser = baseParser.configure([GFM, obsidianSyntax, noSetextHeadings])

const WIKILINK = /!?\[\[([^\]|#^]*)(?:[#^][^\]|]*)?(?:\|([^\]]*))?\]\]/g
/** `![[Note]]`, `![[Note#Heading]]`, `![[Note#^block]]` - a whole paragraph of it, and not a picture. */
const EMBED_LINE = /^!\[\[([^\]|#^]+?)(?:#(\^?[^\]|]+))?(?:\|[^\]]*)?\]\]$/
/** An Obsidian block id ending a paragraph: ` ^abc-1`. */
const BLOCK_ID = /\s+\^([\w-]+)$/
const CALLOUT = /^\[!([\w-]+)\][+-]?\s*(.*)$/

type Marks = Omit<Extract<Run, { kind: 'text' }>, 'kind' | 'text'>

/** `[^id]: text` starting a line: a footnote's definition; lines indented under it go on with it. */
const FOOTNOTE_DEF = /^\[\^([^\]\s]+)\]:[ \t]?(.*)$/

/**
 * The footnotes' definitions, taken out of the text: their lines left blank (so every other block keeps
 * its line), what they say kept by id, to go with each `[^id]`.
 */
function footnoteDefinitions(lines: string[]): Map<string, string> {
  const defs = new Map<string, string>()
  for (let i = 0; i < lines.length; i++) {
    const m = FOOTNOTE_DEF.exec(lines[i]!)
    if (m === null) continue
    const text = [m[2]!]
    lines[i] = ''
    // An indented line goes on with it, also after a blank line (a second paragraph, a list, code).
    const indented = (j: number): boolean => j < lines.length && /^(\t| {2,})\S/.test(lines[j]!)
    while (indented(i + 1) || (lines[i + 1]?.trim() === '' && indented(i + 2))) {
      text.push(lines[i + 1]!.replace(/^(\t| {1,4})/, ''))
      lines[++i] = ''
    }
    if (!defs.has(m[1]!)) defs.set(m[1]!, text.join('\n'))
  }
  return defs
}

export function fromMarkdown(text: string): Block[] {
  const lines = text.split(/\r?\n/)
  const skip = parseFrontmatter(text).bodyStart
  const bodyLines = lines.slice(skip)
  const defs = footnoteDefinitions(bodyLines)
  const body = bodyLines.join('\n')
  const tree = parser.parse(body)
  const lineAt = (pos: number): number => skip + body.slice(0, pos).split('\n').length - 1
  const slice = (n: SyntaxNode): string => body.slice(n.from, n.to)

  /** Plain text: `==` turns highlighting on and off, `[[link|words]]` keeps its words. */
  const plain = (s: string, marks: Marks, state: { mark: boolean }, out: Run[]): void => {
    const parts = s.split('==')
    parts.forEach((part, i) => {
      if (i > 0) state.mark = !state.mark
      if (part !== '') out.push({ kind: 'text', text: part, ...marks, ...(state.mark ? { highlight: true } : {}) })
    })
  }

  /** `[[note|words]]` and `![[picture]]`: the grammar reads their inner `[...]` as a link, so they are found first and kept whole. */
  const wikis = (from: number, to: number): { from: number; to: number; target: string; alias?: string; embed: boolean }[] =>
    [...body.slice(from, to).matchAll(WIKILINK)].map((m) => ({
      from: from + m.index,
      to: from + m.index + m[0].length,
      target: m[1]!.trim(),
      ...(m[2] === undefined ? {} : { alias: m[2] }),
      embed: m[0].startsWith('!'),
    }))

  const inline = (node: SyntaxNode, from: number, to: number, marks: Marks, state: { mark: boolean }, out: Run[]): void => {
    let at = from
    const links = wikis(from, to)
    const kids: SyntaxNode[] = []
    for (let child = node.firstChild; child !== null; child = child.nextSibling)
      if (child.from >= from && child.to <= to && !links.some((w) => child.from < w.to && child.to > w.from)) kids.push(child)
    const items = [...kids.map((k) => ({ from: k.from, node: k as SyntaxNode | null, wiki: null as (typeof links)[number] | null })), ...links.map((w) => ({ from: w.from, node: null, wiki: w }))].sort((a, b) => a.from - b.from)
    for (const item of items) {
      if (item.wiki !== null) {
        const w = item.wiki
        if (w.from > at) plain(body.slice(at, w.from), marks, state, out)
        at = w.to
        if (w.embed && /\.(png|jpe?g|gif|webp|svg)$/i.test(w.target)) out.push({ kind: 'image', src: w.target, alt: w.alias ?? w.target })
        else out.push({ kind: 'text', text: w.embed ? `[${w.target}]` : (w.alias ?? w.target.split('/').pop() ?? w.target), ...marks, ...(state.mark ? { highlight: true } : {}) })
        continue
      }
      const child = item.node!
      if (child.from > at) plain(body.slice(at, child.from), marks, state, out)
      at = child.to
      switch (child.name) {
        case 'Emphasis':
          inline(child, child.from + 1, child.to - 1, { ...marks, italic: true }, state, out)
          break
        case 'StrongEmphasis':
          inline(child, child.from + 2, child.to - 2, { ...marks, bold: true }, state, out)
          break
        case 'Strikethrough':
          inline(child, child.from + 2, child.to - 2, { ...marks, strike: true }, state, out)
          break
        case 'InlineCode':
          out.push({ kind: 'text', text: slice(child).replace(/^`+\s?|\s?`+$/g, ''), ...marks, code: true })
          break
        case 'InlineMath':
          out.push({ kind: 'math', tex: slice(child).replace(/^\$+|\$+$/g, '').trim() })
          break
        case 'Escape':
          out.push({ kind: 'text', text: slice(child).slice(1), ...marks })
          break
        case 'HardBreak':
          out.push({ kind: 'break' })
          break
        case 'Comment':
        case 'HTMLTag':
          break
        case 'FootnoteRef': {
          // A footnote with its definition; one with none stays as it is written.
          const id = /^\[\^([^\]]+)\]$/.exec(slice(child))?.[1]
          const def = id === undefined ? undefined : defs.get(id)
          if (id !== undefined && def !== undefined) out.push({ kind: 'footnote', id, blocks: fromMarkdown(def) })
          else out.push({ kind: 'text', text: slice(child), ...marks })
          break
        }
        case 'Image': {
          const raw = slice(child)
          const embed = /^!\[\[([^\]|#]+)(?:[|#][^\]]*)?\]\]$/.exec(raw)
          const url = child.getChild('URL')
          if (embed !== null) out.push({ kind: 'image', src: embed[1]!.trim(), alt: embed[1]!.trim() })
          else if (url !== null) {
            const alt = /^!\[([^\]]*)\]/.exec(raw)?.[1] ?? ''
            out.push({ kind: 'image', src: decodeURI(slice(url)), alt })
          } else plain(raw, marks, state, out)
          break
        }
        case 'Link': {
          const url = child.getChild('URL')
          const marksNode = child.getChildren('LinkMark')
          const textEnd = marksNode[1]?.from ?? child.to
          const href = url === null ? '' : slice(url)
          const words: Run[] = []
          inline(child, child.from + 1, textEnd, marks, state, words)
          // A web address is kept as a link; a link to a note or a heading is only its words.
          for (const w of words) out.push(w.kind === 'text' && /^(https?|mailto):/.test(href) ? { ...w, link: href } : w)
          break
        }
        case 'URL':
        case 'Autolink': {
          const href = slice(child).replace(/^<|>$/g, '')
          out.push({ kind: 'text', text: href, ...marks, ...(/^(https?|mailto):/.test(href) ? { link: href } : {}) })
          break
        }
        default:
          plain(slice(child), marks, state, out)
      }
    }
    if (at < to) plain(body.slice(at, to), marks, state, out)
  }

  const runsOf = (node: SyntaxNode, from = node.from, to = node.to): Run[] => {
    const out: Run[] = []
    inline(node, from, to, {}, { mark: false }, out)
    // Soft line breaks are spaces, as they are when the note is read; runs marked alike are one run.
    const merged: Run[] = []
    for (const r of out) {
      const run = r.kind === 'text' ? { ...r, text: r.text.replace(/\n[ \t>]*/g, ' ') } : r
      const last = merged[merged.length - 1]
      if (run.kind === 'text' && last?.kind === 'text' && sameMarks(last, run)) merged[merged.length - 1] = { ...last, text: last.text + run.text }
      else merged.push(run)
    }
    return merged
  }

  const children = (node: SyntaxNode): SyntaxNode[] => {
    const out: SyntaxNode[] = []
    for (let c = node.firstChild; c !== null; c = c.nextSibling) out.push(c)
    return out
  }

  const block = (node: SyntaxNode, out: Block[]): void => {
    const line = lineAt(node.from)
    const name = node.name
    if (/^ATXHeading[1-6]$/.test(name)) {
      const mark = node.getChild('HeaderMark')
      const end = node.getChildren('HeaderMark')[1]
      out.push({ kind: 'heading', level: Number(name.slice(-1)), runs: trim(runsOf(node, mark?.to ?? node.from, end?.from ?? node.to)), line })
    } else if (name === 'Paragraph') {
      const embed = EMBED_LINE.exec(slice(node).trim())
      if (embed !== null && !/\.(png|jpe?g|gif|webp|svg)$/i.test(embed[1]!)) {
        out.push({ kind: 'embed', target: embed[1]!.trim(), anchor: embed[2] ?? null, line })
        return
      }
      const runs = trim(runsOf(node))
      // A block id is not shown (as in Obsidian's reading view), but kept: it is what `#^id` embeds.
      const last = runs[runs.length - 1]
      const id = last?.kind === 'text' ? BLOCK_ID.exec(last.text) : null
      if (id !== null && last?.kind === 'text') runs[runs.length - 1] = { ...last, text: last.text.slice(0, id.index) }
      if (runs.length > 0) out.push({ kind: 'para', runs, line, ...(id === null ? {} : { id: id[1]! }) })
    } else if (name === 'BulletList' || name === 'OrderedList') {
      const items: ListItem[] = []
      let start = 1
      for (const item of node.getChildren('ListItem')) {
        const mark = item.getChild('ListMark')
        if (items.length === 0 && name === 'OrderedList' && mark !== null) start = parseInt(slice(mark), 10) || 1
        const task = item.getChild('Task')
        const blocks: Block[] = []
        let ticked: boolean | null = null
        for (const c of children(item)) {
          if (c.name === 'ListMark') continue
          if (c.name === 'Task') {
            const marker = c.getChild('TaskMarker')
            ticked = marker !== null && /x/i.test(slice(marker))
            const runs = trim(runsOf(c, marker?.to ?? c.from, c.to))
            blocks.push({ kind: 'para', runs, line: lineAt(c.from) })
          } else block(c, blocks)
        }
        items.push({ task: task === null ? null : ticked, blocks })
      }
      out.push({ kind: 'list', ordered: name === 'OrderedList', start, items, line })
    } else if (name === 'Blockquote') {
      // `> [!type] Title` on the first line: a callout, its title from that line, its text from the lines after.
      const lineEnd = body.indexOf('\n', node.from)
      const head = CALLOUT.exec(body.slice(node.from, lineEnd === -1 ? node.to : lineEnd).replace(/^\s*>\s?/, ''))
      const inner: Block[] = []
      for (const c of children(node)) {
        if (c.name === 'QuoteMark') continue
        if (head !== null && c.name === 'Paragraph' && c.from < lineEnd) {
          // Past the next line's `>`.
          const next = lineEnd + 1 + (/^[ \t]*>?[ \t]?/.exec(body.slice(lineEnd + 1))?.[0].length ?? 0)
          if (lineEnd !== -1 && next < c.to) {
            const runs = trim(runsOf(c, next, c.to))
            if (runs.length > 0) inner.push({ kind: 'para', runs, line: lineAt(next) })
          }
          continue
        }
        block(c, inner)
      }
      if (head === null) out.push({ kind: 'quote', blocks: inner, line })
      else {
        const type = head[1]!.toLowerCase()
        const title = head[2]!.trim() || type.charAt(0).toUpperCase() + type.slice(1)
        out.push({ kind: 'quote', callout: { type, title }, blocks: inner, line })
      }
    } else if (name === 'FencedCode') {
      const info = node.getChild('CodeInfo')
      const code = node.getChild('CodeText')
      const lang = info === null ? '' : slice(info)
      // A calendar is drawn from its settings, not printed as them: build.ts fills it in (shared/export/calendar.ts).
      if (lang.trim().toLowerCase() === 'calendar') out.push({ kind: 'calendar', source: code === null ? '' : slice(code), line })
      else out.push({ kind: 'code', lang, text: code === null ? '' : slice(code), line })
    } else if (name === 'CodeBlock') {
      out.push({ kind: 'code', lang: '', text: slice(node).replace(/^( {4}|\t)/gm, ''), line })
    } else if (name === 'MathBlock') {
      out.push({ kind: 'math', tex: slice(node).replace(/^\s*\$\$|\$\$\s*$/g, '').trim(), line })
    } else if (name === 'HorizontalRule') {
      out.push({ kind: 'rule', line })
    } else if (name === 'Table') {
      const delimiter = node.getChild('TableDelimiter')
      const align: Align[] = delimiter === null
        ? []
        : slice(delimiter)
            .replace(/^\||\|$/g, '')
            .split('|')
            .map((c) => {
              const t = c.trim()
              return t.startsWith(':') && t.endsWith(':') ? 'center' : t.endsWith(':') ? 'right' : t.startsWith(':') ? 'left' : null
            })
      const rows: Run[][][] = []
      for (const row of children(node)) {
        if (row.name !== 'TableHeader' && row.name !== 'TableRow') continue
        rows.push(row.getChildren('TableCell').map((cell) => trim(runsOf(cell))))
      }
      out.push({ kind: 'table', align, rows, line })
    } else if (name === 'HTMLBlock' || name === 'CommentBlock' || name === 'LinkReference' || name === 'ProcessingInstructionBlock') {
      // Not text a reader sees.
    } else {
      const runs = trim(runsOf(node))
      if (runs.length > 0) out.push({ kind: 'para', runs, line })
    }
  }

  const out: Block[] = []
  for (const c of children(tree.topNode)) block(c, out)
  return out
}

const MARKS = ['bold', 'italic', 'strike', 'code', 'highlight', 'link'] as const
const sameMarks = (a: Extract<Run, { kind: 'text' }>, b: Extract<Run, { kind: 'text' }>): boolean => MARKS.every((m) => a[m] === b[m])

/** No spaces at the ends of a paragraph. */
function trim(runs: Run[]): Run[] {
  const out = [...runs]
  const first = out[0]
  if (first?.kind === 'text') out[0] = { ...first, text: first.text.trimStart() }
  const last = out[out.length - 1]
  if (last?.kind === 'text') out[out.length - 1] = { ...last, text: last.text.trimEnd() }
  return out.filter((r) => r.kind !== 'text' || r.text !== '')
}
