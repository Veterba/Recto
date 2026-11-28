import { texToOmml } from './math'
import { opensWithItsName, PAPERS, WIDE_TABLE_COLUMNS, roundedWords, wordCount, type Block, type Document, type ExportStyle, type Run } from './model'

/**
 * A document as the parts of a .docx (Office Open XML), path to content; the
 * main process zips them (main/export.ts). Written by hand, no library: the
 * format is plain XML, and only what a manuscript needs is here.
 *
 * Manuscript form, as Word-Smith (an Obsidian plugin, MIT) and the usual
 * submission guidelines have it: Times New Roman 12 pt, double-spaced, the
 * first line indented, a header of "Surname / Title / page" from the second
 * page on. Recto's look (as the printable page has it, html.ts): Arial
 * 11 pt, paragraphs spaced apart, headings in their sizes, the page number
 * centred in the footer. Either way headings are Word's own (so its
 * navigation pane and a table of contents find them), lists are Word's lists
 * (numbering.xml), page numbers a PAGE field.
 */

export type ImagePart = {
  bytes: Uint8Array
  width: number
  height: number
  ext: 'png' | 'jpeg' | 'gif'
  /** An SVG picture's own file: Word draws it, and `bytes` (a PNG of it) where it cannot. */
  svg?: Uint8Array
}

const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

const W_NS =
  'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"'
const MATH_NS = 'xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math"'
const DRAW_NS =
  'xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"'

/** Points to EMUs (pictures' unit), and pixels at 96 dpi to EMUs. */
const EMU_PER_PX = 9525

type Ctx = {
  rels: string[]
  media: Map<string, { name: string; rid: string; part: ImagePart; svg?: { name: string; rid: string } }>
  images: ReadonlyMap<string, ImagePart>
  /** Each list gets its own numbering instance, so a numbered list starts at its own number. */
  nums: { abstract: 0 | 1; start: number }[]
  textWidth: number
  drawingId: number
  style: ExportStyle
  /** The footnotes, as `footnotes.xml` has them; a footnote's id is its place here plus one. */
  footnotes: string[]
}

function rid(ctx: Ctx, type: string, target: string, external = false): string {
  const id = `rId${ctx.rels.length + 10}`
  ctx.rels.push(
    `<Relationship Id="${id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/${type}" Target="${esc(target)}"${external ? ' TargetMode="External"' : ''}/>`,
  )
  return id
}

function textRun(r: Extract<Run, { kind: 'text' }>): string {
  const props = [
    r.bold === true ? '<w:b/>' : '',
    r.italic === true ? '<w:i/>' : '',
    r.strike === true ? '<w:strike/>' : '',
    r.code === true ? '<w:rStyle w:val="InlineCode"/>' : '',
    r.highlight === true ? '<w:highlight w:val="yellow"/>' : '',
    r.link !== undefined ? '<w:rStyle w:val="Hyperlink"/>' : '',
  ].join('')
  return `<w:r>${props === '' ? '' : `<w:rPr>${props}</w:rPr>`}<w:t xml:space="preserve">${esc(r.text)}</w:t></w:r>`
}

function picture(ctx: Ctx, src: string, alt: string): string {
  const part = ctx.images.get(src)
  if (part === undefined) return textRun({ kind: 'text', text: `[Picture: ${alt || src}]`, italic: true })
  let entry = ctx.media.get(src)
  if (entry === undefined) {
    const n = ctx.media.size + 1
    const name = `image${n}.${part.ext === 'jpeg' ? 'jpg' : part.ext}`
    entry = { name, rid: rid(ctx, 'image', `media/${name}`), part }
    if (part.svg !== undefined) entry.svg = { name: `image${n}.svg`, rid: rid(ctx, 'image', `media/image${n}.svg`) }
    ctx.media.set(src, entry)
  }
  // No wider than the text, at most two-thirds of a page high.
  const maxW = (ctx.textWidth / 20) * 12700
  const maxH = 6 * 914400
  let cx = part.width * EMU_PER_PX
  let cy = part.height * EMU_PER_PX
  const scale = Math.min(1, maxW / cx, maxH / cy)
  cx = Math.round(cx * scale)
  cy = Math.round(cy * scale)
  const id = ++ctx.drawingId
  return (
    `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/>` +
    `<wp:docPr id="${id}" name="Picture ${id}" descr="${esc(alt)}"/>` +
    `<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic>` +
    `<pic:nvPicPr><pic:cNvPr id="${id}" name="${esc(entry.name)}"/><pic:cNvPicPr/></pic:nvPicPr>` +
    // An SVG as Word 2016 and later keep one: the drawing itself in an extension of the PNG beside it.
    `<pic:blipFill><a:blip r:embed="${entry.rid}">${entry.svg === undefined ? '' : `<a:extLst><a:ext uri="{96DAC541-7B7A-43D3-8B79-37D633B846F1}"><asvg:svgBlip xmlns:asvg="http://schemas.microsoft.com/office/drawing/2016/SVG/main" r:embed="${entry.svg.rid}"/></a:ext></a:extLst>`}</a:blip><a:stretch><a:fillRect/></a:stretch></pic:blipFill>` +
    `<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>` +
    `</pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`
  )
}

/** A footnote: Word's own, numbered by Word, at the foot of the page its mark is on. */
function footnote(ctx: Ctx, bs: readonly Block[]): string {
  const id = ctx.footnotes.length + 1
  ctx.footnotes.push('')
  const mark = '<w:r><w:rPr><w:rStyle w:val="FootnoteReference"/></w:rPr><w:footnoteRef/></w:r><w:r><w:t xml:space="preserve"> </w:t></w:r>'
  // The mark starts the note's first paragraph, or stands alone before a note that opens with a list or code.
  const [first, ...rest] = bs
  const lead = para('FootnoteText', mark + (first?.kind === 'para' ? runs(ctx, first.runs) : ''))
  const more = blocks(ctx, first?.kind === 'para' ? rest : bs, 0, 'FootnoteText')
  ctx.footnotes[id - 1] = `<w:footnote w:id="${id}">${lead}${more}</w:footnote>`
  return `<w:r><w:rPr><w:rStyle w:val="FootnoteReference"/></w:rPr><w:footnoteReference w:id="${id}"/></w:r>`
}

function runs(ctx: Ctx, rs: readonly Run[]): string {
  let out = ''
  for (const r of rs) {
    if (r.kind === 'break') out += '<w:r><w:br/></w:r>'
    else if (r.kind === 'math') out += texToOmml(r.tex, false)
    else if (r.kind === 'footnote') out += footnote(ctx, r.blocks)
    else if (r.kind === 'image') out += picture(ctx, r.src, r.alt)
    else if (r.link !== undefined) out += `<w:hyperlink r:id="${rid(ctx, 'hyperlink', r.link, true)}">${textRun(r)}</w:hyperlink>`
    else out += textRun(r)
  }
  return out
}

const para = (style: string | null, body: string, extra = ''): string =>
  `<w:p>${style === null && extra === '' ? '' : `<w:pPr>${style === null ? '' : `<w:pStyle w:val="${style}"/>`}${extra}</w:pPr>`}${body}</w:p>`

/** `quote`: the paragraph style of the quote, callout or footnote the blocks are in, if any. */
function blocks(ctx: Ctx, bs: readonly Block[], depth = 0, quote: 'Quote' | 'Callout' | 'FootnoteText' | null = null): string {
  let out = ''
  for (const b of bs) {
    switch (b.kind) {
      case 'heading':
        out += para(`Heading${Math.min(6, b.level)}`, runs(ctx, b.runs))
        break
      case 'para':
        out += para(quote ?? 'BodyText', runs(ctx, b.runs))
        break
      case 'calendar':
        break
      case 'embed':
        out += para(quote ?? 'BodyText', textRun({ kind: 'text', text: b.target.split('/').pop() ?? b.target, italic: true }))
        break
      case 'rule':
        // A manuscript's scene break is a #; Recto's look draws a line (the style's border).
        out += para('SceneBreak', ctx.style === 'manuscript' ? '<w:r><w:t>#</w:t></w:r>' : '')
        break
      case 'code':
        out += para('Code', b.text.split('\n').map((l, i) => `${i === 0 ? '' : '<w:r><w:br/></w:r>'}<w:r><w:t xml:space="preserve">${esc(l)}</w:t></w:r>`).join(''))
        break
      case 'math':
        // Word's own equation, on a line of its own: editable in Word, not a picture of one.
        out += `<w:p>${texToOmml(b.tex, true)}</w:p>`
        break
      case 'quote': {
        if (b.callout !== undefined)
          out += para('Callout', `<w:r><w:rPr><w:b/></w:rPr><w:t xml:space="preserve">${esc(b.callout.title)}</w:t></w:r>`)
        out += blocks(ctx, b.blocks, depth, b.callout === undefined ? 'Quote' : 'Callout')
        break
      }
      case 'list': {
        ctx.nums.push({ abstract: b.ordered ? 1 : 0, start: b.start })
        const num = ctx.nums.length
        for (const item of b.items) {
          const [first, ...rest] = item.blocks
          const lead = first !== undefined && (first.kind === 'para' || first.kind === 'heading') ? first.runs : []
          const box = item.task === null ? '' : `<w:r><w:t xml:space="preserve">${item.task ? '☑' : '☐'} </w:t></w:r>`
          const numPr = `<w:numPr><w:ilvl w:val="${Math.min(8, depth)}"/><w:numId w:val="${item.task === null ? num : 0}"/></w:numPr>`
          const indent = item.task === null ? '' : `<w:ind w:left="${720 * (depth + 1)}"/>`
          out += para('ListParagraph', box + runs(ctx, lead), numPr + indent)
          out += blocks(ctx, first !== undefined && lead.length === 0 ? item.blocks : rest, depth + 1, quote)
        }
        break
      }
      case 'table': {
        const cols = Math.max(1, ...b.rows.map((r) => r.length))
        // Columns as wide as what is in them, roughly: a long column gets more room.
        const lengths = Array.from({ length: cols }, (_, c) =>
          Math.max(4, ...b.rows.map((r) => (r[c] ?? []).reduce((n, run) => n + (run.kind === 'text' ? run.text.length : 8), 0))),
        )
        const total = lengths.reduce((a, n) => a + Math.min(n, 60), 0)
        const widths = lengths.map((n) => Math.round((ctx.textWidth * Math.min(n, 60)) / total))
        // A table's caption (a calendar's month): its line, bold, kept with the table.
        if (b.caption !== undefined)
          out += para('TableText', `<w:r><w:rPr><w:b/></w:rPr><w:t xml:space="preserve">${esc(b.caption)}</w:t></w:r>`, '<w:keepNext/><w:spacing w:before="120" w:after="80"/>')
        out +=
          `<w:tbl><w:tblPr><w:tblStyle w:val="Table"/><w:tblW w:w="${ctx.textWidth}" w:type="dxa"/><w:tblLayout w:type="fixed"/></w:tblPr>` +
          `<w:tblGrid>${widths.map((w) => `<w:gridCol w:w="${w}"/>`).join('')}</w:tblGrid>`
        b.rows.forEach((row, r) => {
          out += `<w:tr>${r === 0 ? '<w:trPr><w:tblHeader/><w:cantSplit/></w:trPr>' : '<w:trPr><w:cantSplit/></w:trPr>'}`
          for (let c = 0; c < cols; c++) {
            const align = b.align[c]
            const cellRuns = (row[c] ?? []).map((run) => (r === 0 && run.kind === 'text' ? { ...run, bold: true } : run))
            out +=
              `<w:tc><w:tcPr><w:tcW w:w="${widths[c]}" w:type="dxa"/>${r === 0 && ctx.style === 'recto' ? '<w:shd w:val="clear" w:color="auto" w:fill="F2F2F2"/>' : ''}</w:tcPr>` +
              para(cols >= WIDE_TABLE_COLUMNS ? 'TableTextWide' : 'TableText', runs(ctx, cellRuns), align === null || align === undefined ? '' : `<w:jc w:val="${align === 'center' ? 'center' : align === 'right' ? 'right' : 'left'}"/>`) +
              '</w:tc>'
          }
          out += '</w:tr>'
        })
        // A paragraph after a table: Word needs one, and it keeps the next table apart.
        out += '</w:tbl><w:p/>'
        break
      }
    }
  }
  return out
}

/** What differs between the two styles; everything else in styles.xml is the same. */
const LOOK = {
  manuscript: {
    font: 'Times New Roman',
    size: 24,
    /** Line spacing in 240ths of a line, space after a paragraph in twips, a body paragraph's first-line indent. */
    line: 480,
    after: 0,
    indent: 720,
    headings: [28, 26, 24, 24, 24, 24],
    headingSpacing: '<w:spacing w:before="240" w:after="240"/>',
    titleSize: 32,
    quote: '<w:ind w:left="720" w:right="720"/>',
    callout: '',
    code: '',
    sceneBreak: '<w:jc w:val="center"/>',
    list: '',
  },
  recto: {
    font: 'Arial',
    size: 22,
    line: 336,
    after: 160,
    indent: 0,
    headings: [40, 32, 26, 22, 22, 22],
    headingSpacing: '<w:spacing w:before="360" w:after="120" w:line="300" w:lineRule="auto"/>',
    titleSize: 52,
    quote: '<w:pBdr><w:left w:val="single" w:sz="18" w:space="8" w:color="CCCCCC"/></w:pBdr><w:ind w:left="360"/>',
    callout:
      '<w:pBdr><w:left w:val="single" w:sz="18" w:space="8" w:color="4A7BD0"/></w:pBdr><w:shd w:val="clear" w:color="auto" w:fill="EEF3FB"/><w:ind w:left="360"/>',
    code: '<w:shd w:val="clear" w:color="auto" w:fill="F4F4F4"/>',
    sceneBreak: '<w:pBdr><w:bottom w:val="single" w:sz="4" w:space="1" w:color="CCCCCC"/></w:pBdr><w:spacing w:after="240"/>',
    list: '<w:contextualSpacing/>',
  },
} as const

function styles(style: ExportStyle): string {
  const look = LOOK[style]
  const font = `<w:rFonts w:ascii="${look.font}" w:hAnsi="${look.font}" w:cs="${look.font}" w:eastAsia="${look.font}"/>`
  const mono = '<w:rFonts w:ascii="Courier New" w:hAnsi="Courier New" w:cs="Courier New"/>'
  const heading = (n: number, size: number): string =>
    `<w:style w:type="paragraph" w:styleId="Heading${n}"><w:name w:val="heading ${n}"/><w:basedOn w:val="Normal"/><w:next w:val="BodyText"/><w:qFormat/>` +
    `<w:pPr><w:keepNext/><w:keepLines/>${look.headingSpacing}${n === 1 && style === 'manuscript' ? '<w:jc w:val="center"/>' : ''}<w:ind w:firstLine="0"/><w:outlineLvl w:val="${n - 1}"/></w:pPr>` +
    `<w:rPr><w:b/><w:sz w:val="${size}"/></w:rPr></w:style>`
  return (
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles ${W_NS}>` +
    `<w:docDefaults><w:rPrDefault><w:rPr>${font}<w:sz w:val="${look.size}"/><w:szCs w:val="${look.size}"/><w:lang w:val="en-US"/></w:rPr></w:rPrDefault>` +
    `<w:pPrDefault><w:pPr><w:spacing w:after="${look.after}" w:line="${look.line}" w:lineRule="auto"/><w:widowControl/></w:pPr></w:pPrDefault></w:docDefaults>` +
    `<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>` +
    `<w:style w:type="paragraph" w:styleId="BodyText"><w:name w:val="Body Text"/><w:basedOn w:val="Normal"/><w:qFormat/>${look.indent === 0 ? '' : `<w:pPr><w:ind w:firstLine="${look.indent}"/></w:pPr>`}</w:style>` +
    look.headings.map((size, i) => heading(i + 1, size)).join('') +
    `<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/><w:qFormat/><w:pPr><w:jc w:val="center"/></w:pPr><w:rPr><w:b/><w:sz w:val="${look.titleSize}"/></w:rPr></w:style>` +
    `<w:style w:type="paragraph" w:styleId="Subtitle"><w:name w:val="Subtitle"/><w:basedOn w:val="Normal"/><w:pPr><w:jc w:val="center"/></w:pPr>${style === 'recto' ? '<w:rPr><w:color w:val="555555"/><w:sz w:val="24"/></w:rPr>' : ''}</w:style>` +
    `<w:style w:type="paragraph" w:styleId="Quote"><w:name w:val="Quote"/><w:basedOn w:val="Normal"/><w:qFormat/><w:pPr>${look.quote}</w:pPr>${style === 'recto' ? '<w:rPr><w:color w:val="444444"/></w:rPr>' : ''}</w:style>` +
    `<w:style w:type="paragraph" w:styleId="Callout"><w:name w:val="Callout"/><w:basedOn w:val="Quote"/>${look.callout === '' ? '' : `<w:pPr>${look.callout}</w:pPr><w:rPr><w:color w:val="1A1A1A"/></w:rPr>`}</w:style>` +
    `<w:style w:type="paragraph" w:styleId="ListParagraph"><w:name w:val="List Paragraph"/><w:basedOn w:val="Normal"/><w:qFormat/>${look.list === '' ? '' : `<w:pPr>${look.list}</w:pPr>`}</w:style>` +
    `<w:style w:type="paragraph" w:styleId="SceneBreak"><w:name w:val="Scene Break"/><w:basedOn w:val="Normal"/><w:pPr>${look.sceneBreak}</w:pPr></w:style>` +
    `<w:style w:type="paragraph" w:styleId="Code"><w:name w:val="Code"/><w:basedOn w:val="Normal"/><w:pPr>${look.code}<w:spacing w:before="120" w:after="120" w:line="240" w:lineRule="auto"/><w:ind w:left="360"/></w:pPr><w:rPr>${mono}<w:sz w:val="20"/></w:rPr></w:style>` +
    `<w:style w:type="paragraph" w:styleId="TableText"><w:name w:val="Table Text"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr></w:style>` +
    `<w:style w:type="paragraph" w:styleId="TableTextWide"><w:name w:val="Table Text Wide"/><w:basedOn w:val="TableText"/><w:rPr><w:sz w:val="${Math.round(look.size * 0.8)}"/></w:rPr></w:style>` +
    `<w:style w:type="paragraph" w:styleId="Header"><w:name w:val="header"/><w:basedOn w:val="Normal"/><w:pPr><w:jc w:val="right"/><w:spacing w:line="240" w:lineRule="auto"/></w:pPr></w:style>` +
    `<w:style w:type="paragraph" w:styleId="Footer"><w:name w:val="footer"/><w:basedOn w:val="Normal"/><w:pPr><w:jc w:val="center"/><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr><w:rPr><w:color w:val="666666"/><w:sz w:val="18"/></w:rPr></w:style>` +
    `<w:style w:type="character" w:styleId="InlineCode"><w:name w:val="Inline Code"/><w:rPr>${mono}<w:sz w:val="${look.size - 2}"/>${style === 'recto' ? '<w:shd w:val="clear" w:color="auto" w:fill="F4F4F4"/>' : ''}</w:rPr></w:style>` +
    `<w:style w:type="paragraph" w:styleId="FootnoteText"><w:name w:val="footnote text"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr><w:rPr><w:sz w:val="${look.size - 4}"/></w:rPr></w:style>` +
    `<w:style w:type="character" w:styleId="FootnoteReference"><w:name w:val="footnote reference"/><w:rPr><w:vertAlign w:val="superscript"/></w:rPr></w:style>` +
    `<w:style w:type="character" w:styleId="Hyperlink"><w:name w:val="Hyperlink"/><w:rPr><w:color w:val="0563C1"/><w:u w:val="single"/></w:rPr></w:style>` +
    `<w:style w:type="table" w:styleId="Table"><w:name w:val="Table Grid"/><w:tblPr><w:tblBorders>` +
    ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map((s) => `<w:${s} w:val="single" w:sz="4" w:space="0" w:color="${style === 'recto' ? 'CCCCCC' : '808080'}"/>`).join('') +
    `</w:tblBorders><w:tblCellMar><w:left w:w="100" w:type="dxa"/><w:right w:w="100" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style>` +
    `</w:styles>`
  )
}

function numbering(nums: Ctx['nums']): string {
  const level = (abstract: 0 | 1, i: number): string => {
    const bullets = ['•', '◦', '▪']
    const formats = ['decimal', 'lowerLetter', 'lowerRoman']
    const fmt = abstract === 0 ? 'bullet' : formats[i % 3]!
    const text = abstract === 0 ? bullets[i % 3]! : `%${i + 1}.`
    return `<w:lvl w:ilvl="${i}"><w:start w:val="1"/><w:numFmt w:val="${fmt}"/><w:lvlText w:val="${text}"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="${720 * (i + 1)}" w:hanging="360"/></w:pPr></w:lvl>`
  }
  const abstracts = ([0, 1] as const)
    .map((a) => `<w:abstractNum w:abstractNumId="${a}"><w:multiLevelType w:val="hybridMultilevel"/>${Array.from({ length: 9 }, (_, i) => level(a, i)).join('')}</w:abstractNum>`)
    .join('')
  const instances = nums
    .map((n, i) => `<w:num w:numId="${i + 1}"><w:abstractNumId w:val="${n.abstract}"/><w:lvlOverride w:ilvl="0"><w:startOverride w:val="${n.start}"/></w:lvlOverride></w:num>`)
    .join('')
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:numbering ${W_NS}>${abstracts}${instances}</w:numbering>`
}

/** The parts of the .docx for this document. */
export function toDocx(doc: Document, images: ReadonlyMap<string, ImagePart>): Map<string, string | Uint8Array> {
  const { options } = doc
  const paper = PAPERS[options.paper]
  const ctx: Ctx = { rels: [], media: new Map(), images, nums: [], textWidth: paper.width - 2 * paper.margin, drawingId: 0, style: options.style, footnotes: [] }
  const pgSz = `<w:pgSz w:w="${paper.width}" w:h="${paper.height}"/><w:pgMar w:top="${paper.margin}" w:right="${paper.margin}" w:bottom="${paper.margin}" w:left="${paper.margin}" w:header="720" w:footer="720" w:gutter="0"/>`

  let body = ''
  if (options.titlePage) {
    const words = roundedWords(wordCount(doc))
    // The title page is a section of its own, its words in the middle of the page, and no header.
    body +=
      para('Title', `<w:r><w:t xml:space="preserve">${esc(options.title)}</w:t></w:r>`) +
      (options.author.trim() === '' ? '' : para('Subtitle', `<w:r><w:t xml:space="preserve">by ${esc(options.author)}</w:t></w:r>`)) +
      // The word count is a manuscript's, for an editor; the section ends either way.
      para(
        'Subtitle',
        options.style === 'manuscript' ? `<w:r><w:t xml:space="preserve">about ${words.toLocaleString('en-US')} words</w:t></w:r>` : '',
        `<w:sectPr>${pgSz}<w:vAlign w:val="center"/></w:sectPr>`,
      )
  }
  doc.sections.forEach((section, i) => {
    const breakBefore = i > 0 ? '<w:pageBreakBefore/>' : ''
    if (doc.sections.length > 1 && options.noteTitles && !opensWithItsName(section)) body += para('Heading1', `<w:r><w:t xml:space="preserve">${esc(section.title)}</w:t></w:r>`, breakBefore)
    else if (breakBefore !== '') body += para(null, '', breakBefore)
    body += blocks(ctx, section.blocks)
  })

  // A manuscript's page number is in the header, after the surname and title; Recto's look has it alone in the footer.
  const surname = options.author.trim().split(/\s+/).pop() ?? ''
  const headerText = [surname, options.title].filter((s) => s !== '').join(' / ')
  const pageField = '<w:fldSimple w:instr=" PAGE "><w:r><w:t>1</w:t></w:r></w:fldSimple>'
  const manuscript = options.style === 'manuscript'
  const pagePart = manuscript ? 'header1.xml' : 'footer1.xml'
  const pageXml = manuscript
    ? `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:hdr ${W_NS}>` +
      para('Header', `<w:r><w:t xml:space="preserve">${esc(headerText === '' ? '' : `${headerText} / `)}</w:t></w:r>${pageField}`) +
      `</w:hdr>`
    : `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:ftr ${W_NS}>${para('Footer', pageField)}</w:ftr>`
  const pageRid = rid(ctx, manuscript ? 'header' : 'footer', pagePart)
  if (ctx.footnotes.length > 0) rid(ctx, 'footnotes', 'footnotes.xml')
  const sectPr = `<w:sectPr><w:${manuscript ? 'headerReference' : 'footerReference'} w:type="default" r:id="${pageRid}"/>${pgSz}<w:pgNumType w:start="1"/></w:sectPr>`
  const document = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ${W_NS} ${MATH_NS} ${DRAW_NS}><w:body>${body}${sectPr}</w:body></w:document>`

  const files = new Map<string, string | Uint8Array>()
  const mediaTypes = new Set([...ctx.media.values()].map((m) => m.part.ext))
  const svgs = [...ctx.media.values()].some((m) => m.svg !== undefined)
  files.set(
    '[Content_Types].xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
      `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>` +
      [...mediaTypes].map((e) => `<Default Extension="${e === 'jpeg' ? 'jpg' : e}" ContentType="image/${e}"/>`).join('') +
      (svgs ? '<Default Extension="svg" ContentType="image/svg+xml"/>' : '') +
      `<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>` +
      `<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>` +
      `<Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/>` +
      (ctx.footnotes.length === 0 ? '' : `<Override PartName="/word/footnotes.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footnotes+xml"/>`) +
      `<Override PartName="/word/${pagePart}" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.${manuscript ? 'header' : 'footer'}+xml"/>` +
      `<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>` +
      `</Types>`,
  )
  files.set(
    '_rels/.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
      `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>` +
      `<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>` +
      `</Relationships>`,
  )
  files.set(
    'docProps/core.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/">` +
      `<dc:title>${esc(options.title)}</dc:title><dc:creator>${esc(options.author)}</dc:creator></cp:coreProperties>`,
  )
  files.set('word/document.xml', document)
  files.set('word/styles.xml', styles(options.style))
  files.set('word/numbering.xml', numbering(ctx.nums))
  if (ctx.footnotes.length > 0)
    files.set(
      'word/footnotes.xml',
      // Word's own two first: the line over the notes, and the one where a note goes on to the next page.
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:footnotes ${W_NS} ${MATH_NS}>` +
        `<w:footnote w:type="separator" w:id="-1"><w:p><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr><w:r><w:separator/></w:r></w:p></w:footnote>` +
        `<w:footnote w:type="continuationSeparator" w:id="0"><w:p><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr><w:r><w:continuationSeparator/></w:r></w:p></w:footnote>` +
        ctx.footnotes.join('') +
        `</w:footnotes>`,
    )
  files.set(`word/${pagePart}`, pageXml)
  files.set(
    'word/_rels/document.xml.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
      `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` +
      `<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering" Target="numbering.xml"/>` +
      ctx.rels.join('') +
      `</Relationships>`,
  )
  for (const m of ctx.media.values()) {
    files.set(`word/media/${m.name}`, m.part.bytes)
    if (m.svg !== undefined && m.part.svg !== undefined) files.set(`word/media/${m.svg.name}`, m.part.svg)
  }
  return files
}
