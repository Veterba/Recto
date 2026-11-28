import { texToMathml } from './math'
import { opensWithItsName, PAPERS, WIDE_TABLE_COLUMNS, roundedWords, wordCount, type Block, type Document, type ExportStyle, type Paper, type Run } from './model'

/**
 * A document as a printable HTML page: what Chromium prints to the PDF
 * (main/export.ts), and so what the preview shows - in the same style as the
 * .docx (docx.ts). A manuscript: Times 12 pt, double-spaced, the first line
 * indented, "Surname / Title / page" at the top right of each page but the
 * title page, which is not counted. Recto's look: sans-serif, spaced
 * paragraphs, the page number at the foot.
 */

const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** A picture's address in the page (a data: URL), or null when it could not be read. */
export type ImageUrl = (src: string) => string | null

/**
 * What writing a chapter needs as it goes: its pictures, its style, and its footnotes - numbered as they
 * come, written out as the chapter's notes at its end (Chromium cannot set a note at a page's foot; the
 * .docx has Word's own footnotes).
 */
type Out = { image: ImageUrl; style: ExportStyle; notes: string[] }

function runs(rs: readonly Run[], out: Out): string {
  return rs
    .map((r) => {
      if (r.kind === 'break') return '<br>'
      if (r.kind === 'math') return texToMathml(r.tex, false)
      if (r.kind === 'footnote') {
        const note = r.blocks.map((b) => (b.kind === 'para' ? runs(b.runs, out) : blocks([b], out))).join(' ')
        const n = out.notes.push(note)
        return `<sup class="fn">${n}</sup>`
      }
      if (r.kind === 'image') {
        const url = out.image(r.src)
        return url === null ? `<em>[Picture: ${esc(r.alt || r.src)}]</em>` : `<img src="${url}" alt="${esc(r.alt)}">`
      }
      let t = esc(r.text)
      if (r.code === true) t = `<code>${t}</code>`
      if (r.bold === true) t = `<strong>${t}</strong>`
      if (r.italic === true) t = `<em>${t}</em>`
      if (r.strike === true) t = `<s>${t}</s>`
      if (r.highlight === true) t = `<mark>${t}</mark>`
      if (r.link !== undefined) t = `<a href="${esc(r.link)}">${t}</a>`
      return t
    })
    .join('')
}

function blocks(bs: readonly Block[], out: Out): string {
  return bs
    .map((b) => {
      switch (b.kind) {
        case 'heading':
          return `<h${Math.min(6, b.level)}>${runs(b.runs, out)}</h${Math.min(6, b.level)}>`
        case 'para': {
          const only = b.runs.length === 1 && b.runs[0]!.kind === 'image'
          return `<p${only ? ' class="figure"' : ''}>${runs(b.runs, out)}</p>`
        }
        case 'calendar':
          // Not filled in (build.ts could not read the calendars): nothing, rather than its settings.
          return ''
        case 'embed':
          // Not put in (build.ts could not): its name, as Obsidian shows a missing embed.
          return `<p class="embed"><em>${esc(b.target.split('/').pop() ?? b.target)}</em></p>`
        case 'rule':
          return out.style === 'manuscript' ? '<p class="break">#</p>' : '<hr>'
        case 'code':
          return `<pre>${esc(b.text)}</pre>`
        case 'math':
          return `<div class="math">${texToMathml(b.tex, true)}</div>`
        case 'quote':
          return `<blockquote${b.callout === undefined ? '' : ` class="callout"`}>${b.callout === undefined ? '' : `<p class="callout-title">${esc(b.callout.title)}</p>`}${blocks(b.blocks, out)}</blockquote>`
        case 'list': {
          const tag = b.ordered ? 'ol' : 'ul'
          const items = b.items
            .map((item) => {
              if (item.task === null) return `<li>${blocks(item.blocks, out)}</li>`
              // The box on the item's first line, in its paragraph: before it, it stood on a line of its own.
              const box = item.task ? '☑ ' : '☐ '
              const [first, ...rest] = item.blocks
              if (first?.kind !== 'para') return `<li class="task">${box}${blocks(item.blocks, out)}</li>`
              return `<li class="task"><p>${box}${runs(first.runs, out)}</p>${blocks(rest, out)}</li>`
            })
            .join('')
          return `<${tag}${b.ordered && b.start !== 1 ? ` start="${b.start}"` : ''}>${items}</${tag}>`
        }
        case 'table': {
          const cell = (tag: string, row: readonly Run[][], c: number): string => {
            const a = b.align[c]
            // An empty cell holds a space, so a row of them keeps its height (as it does in Word).
            const inner = runs(row[c] ?? [], out)
            return `<${tag}${a === null || a === undefined ? '' : ` style="text-align:${a}"`}>${inner === '' ? '&nbsp;' : inner}</${tag}>`
          }
          const cols = Math.max(1, ...b.rows.map((r) => r.length))
          const [head, ...rest] = b.rows
          const row = (tag: string, r: readonly Run[][]): string => `<tr>${Array.from({ length: cols }, (_, c) => cell(tag, r, c)).join('')}</tr>`
          return `<table${cols >= WIDE_TABLE_COLUMNS ? ' class="wide"' : ''}>${b.caption === undefined ? '' : `<caption>${esc(b.caption)}</caption>`}${head === undefined ? '' : `<thead>${row('th', head)}</thead>`}<tbody>${rest.map((r) => row('td', r)).join('')}</tbody></table>`
        }
      }
    })
    .join('')
}

const cssString = (s: string): string => `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`

const inches = (twips: number): string => `${twips / 1440}in`

function manuscriptCss(paper: Paper, titlePage: boolean, header: string): string {
  const size = PAPERS[paper]
  return `
@page { size: ${inches(size.width)} ${inches(size.height)}; margin: ${inches(size.margin)};
  @top-right { content: ${header}; font: 12pt "Times New Roman", Times, serif; vertical-align: bottom; padding-bottom: 0.25in; } }
${titlePage ? '@page :first { counter-reset: page 0; @top-right { content: none; } }' : ''}
html { font: 12pt/2 "Times New Roman", Times, serif; color: #000; }
body { margin: 0; }
p { margin: 0; text-indent: 0.5in; orphans: 2; widows: 2; }
h1, h2, h3, h4, h5, h6 { font-size: 12pt; margin: 1em 0; break-after: avoid; line-height: 2; }
h1 { text-align: center; font-size: 14pt; }
h2 { font-size: 13pt; }
h1 + p, h2 + p, h3 + p, h4 + p, h5 + p, h6 + p, .break + p { text-indent: 0; }
.new-page { break-before: page; }
.title-page { height: ${inches(size.height - 2 * size.margin)}; display: flex; flex-direction: column; justify-content: center; text-align: center; }
.title-page .title { font-size: 16pt; margin: 0 0 1em; }
.title-page .byline { text-indent: 0; }
.break { text-align: center; text-indent: 0; }
.figure { text-indent: 0; text-align: center; }
img { max-width: 100%; max-height: 6in; }
blockquote { margin: 0 0.5in; }
blockquote p { text-indent: 0; }
.callout { border-left: 3px solid #888; padding-left: 0.2in; }
.callout-title { font-weight: bold; }
ul, ol { margin: 0; padding-left: 0.5in; }
li p { text-indent: 0; }
li.task { list-style: none; }
sup.fn { font-size: 0.7em; line-height: 0; }
.notes { margin-top: 2em; break-inside: auto; }
.notes-title { text-align: center; text-indent: 0; }
.notes ol { margin: 0; padding-left: 0.5in; }
.notes li { text-indent: 0; }
pre { font: 10pt/1.3 "Courier New", Courier, monospace; white-space: pre-wrap; margin: 0.5em 0 0.5em 0.25in; }
div.math { margin: 0.6em 0; text-align: center; text-indent: 0; }
math { font-family: 'STIX Two Math', 'Cambria Math', math; }
code { font: 11pt "Courier New", Courier, monospace; }
table { border-collapse: collapse; width: 100%; margin: 0.5em 0; line-height: 1.3; }
th, td { border: 1px solid #808080; padding: 2pt 5pt; text-align: left; vertical-align: top; }
th p, td p { text-indent: 0; }
tr { break-inside: avoid; }
table.wide { font-size: 0.8em; }
caption { font-weight: bold; text-align: left; padding-bottom: 0.3em; }
table.wide th, table.wide td { overflow-wrap: anywhere; padding: 2pt 4pt; }
thead { display: table-header-group; }
mark { background: #ff0; }
a { color: #0563c1; }
`
}

function rectoCss(paper: Paper, titlePage: boolean): string {
  const size = PAPERS[paper]
  const sans = '"Helvetica Neue", Helvetica, Arial, sans-serif'
  return `
@page { size: ${inches(size.width)} ${inches(size.height)}; margin: ${inches(size.margin)};
  @bottom-center { content: counter(page); font: 9pt ${sans}; color: #666; vertical-align: top; padding-top: 0.25in; } }
${titlePage ? '@page :first { counter-reset: page 0; @bottom-center { content: none; } }' : ''}
html { font: 11pt/1.4 ${sans}; color: #1a1a1a; }
body { margin: 0; }
p { margin: 0 0 0.6em; orphans: 2; widows: 2; }
h1, h2, h3, h4, h5, h6 { font-size: 11pt; margin: 1.2em 0 0.4em; line-height: 1.25; break-after: avoid; }
h1 { font-size: 20pt; }
h2 { font-size: 16pt; }
h3 { font-size: 13pt; }
.new-page { break-before: page; }
.title-page { height: ${inches(size.height - 2 * size.margin)}; display: flex; flex-direction: column; justify-content: center; text-align: center; }
.title-page .title { font-size: 26pt; margin: 0 0 0.6em; }
.title-page .byline { color: #555; font-size: 12pt; }
hr { border: 0; border-top: 1px solid #ccc; margin: 1.2em 0; }
.figure { text-align: center; }
img { max-width: 100%; max-height: 6in; }
blockquote { margin: 0.6em 0; padding-left: 0.2in; border-left: 3px solid #ccc; color: #444; }
blockquote p:last-child { margin-bottom: 0; }
.callout { padding: 0.5em 0.2in; border-left-color: #4a7bd0; background: #eef3fb; color: inherit; border-radius: 4px; }
.callout-title { font-weight: bold; margin-bottom: 0.3em; }
ul, ol { margin: 0 0 0.6em; padding-left: 0.3in; }
li p { margin: 0; }
li.task { list-style: none; }
sup.fn { font-size: 0.7em; line-height: 0; }
.notes { margin-top: 2em; padding-top: 0.6em; border-top: 1px solid #ddd; font-size: 9.5pt; }
.notes-title { font-weight: 600; margin-bottom: 0.3em; }
.notes ol { margin: 0; padding-left: 0.3in; }
pre { font: 9.5pt/1.4 Menlo, "Courier New", monospace; white-space: pre-wrap; margin: 0.6em 0; padding: 0.5em 0.15in; background: #f4f4f4; border-radius: 4px; }
div.math { margin: 0.6em 0; text-align: center; text-indent: 0; }
math { font-family: 'STIX Two Math', 'Cambria Math', math; }
code { font: 10pt Menlo, "Courier New", monospace; background: #f4f4f4; padding: 0 2px; border-radius: 2px; }
table { border-collapse: collapse; width: 100%; margin: 0.6em 0; line-height: 1.3; }
th, td { border: 1px solid #ccc; padding: 3pt 6pt; text-align: left; vertical-align: top; }
th { background: #f2f2f2; }
th p, td p { margin: 0; }
tr { break-inside: avoid; }
table.wide { font-size: 0.8em; }
caption { font-weight: bold; text-align: left; padding-bottom: 0.3em; }
table.wide th, table.wide td { overflow-wrap: anywhere; padding: 2pt 4pt; }
thead { display: table-header-group; }
mark { background: #ff0; }
a { color: #0563c1; }
`
}

export function toHtml(doc: Document, image: ImageUrl): string {
  const { options } = doc
  const surname = options.author.trim().split(/\s+/).pop() ?? ''
  const headerText = [surname, options.title].filter((s) => s !== '').join(' / ')
  const header = `${cssString(headerText === '' ? '' : `${headerText} / `)} counter(page)`

  let body = ''
  if (options.titlePage) {
    body +=
      `<section class="title-page"><h1 class="title">${esc(options.title)}</h1>` +
      (options.author.trim() === '' ? '' : `<p class="byline">by ${esc(options.author)}</p>`) +
      // The word count is a manuscript's, for an editor.
      (options.style === 'manuscript' ? `<p class="byline">about ${roundedWords(wordCount(doc)).toLocaleString('en-US')} words</p>` : '') +
      '</section>'
  }
  doc.sections.forEach((section, i) => {
    const heading = doc.sections.length > 1 && options.noteTitles && !opensWithItsName(section) ? `<h1>${esc(section.title)}</h1>` : ''
    const out: Out = { image, style: options.style, notes: [] }
    const text = blocks(section.blocks, out)
    // The chapter's footnotes, as its notes at its end.
    const notes = out.notes.length === 0 ? '' : `<section class="notes"><p class="notes-title">Notes</p><ol>${out.notes.map((n) => `<li>${n}</li>`).join('')}</ol></section>`
    body += `<section class="note${i > 0 || options.titlePage ? ' new-page' : ''}" data-path="${esc(section.path)}">${heading}${text}${notes}</section>`
  })

  const css = options.style === 'manuscript' ? manuscriptCss(options.paper, options.titlePage, header) : rectoCss(options.paper, options.titlePage)
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(options.title)}</title><style>${css}</style></head><body>${body}</body></html>`
}
