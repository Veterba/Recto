import katex from 'katex'

/**
 * A note's LaTeX as a document's equation: MathML for the printable page (Chromium draws it with the
 * Mac's own math font), and Word's own equations (Office Math, OMML) for the .docx, so an equation
 * there is one Word can edit, not a picture or its source. KaTeX - already the editor's - reads the
 * LaTeX into MathML; `toOmml` carries that MathML over, element by element.
 */

/** The equation as MathML (`<math>…</math>`); a LaTeX error shows as KaTeX writes it, in red, not as a failed export. */
export function texToMathml(tex: string, display: boolean): string {
  const html = katex.renderToString(tex, { output: 'mathml', displayMode: display, throwOnError: false })
  const start = html.indexOf('<math')
  const end = html.lastIndexOf('</math>')
  const math = start < 0 || end < 0 ? html : html.slice(start, end + '</math>'.length)
  // The LaTeX KaTeX keeps beside it: not drawn, but it would be in the PDF's text, copied out with it.
  return math.replace(/<annotation[^>]*>[\s\S]*?<\/annotation>/g, '')
}

type El = { name: string; attrs: Record<string, string>; kids: Node[] }
type Node = El | string

const ENTITIES: Record<string, string> = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'", nbsp: ' ' }
const decode = (s: string): string =>
  s.replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (m, e: string) =>
    e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) : (ENTITIES[e] ?? m),
  )

/** KaTeX's MathML as a tree: well-formed XML, elements, attributes in double quotes, text. */
function parse(xml: string): El {
  const root: El = { name: '#root', attrs: {}, kids: [] }
  const stack: El[] = [root]
  const tokens = /<!--[\s\S]*?-->|<\/([\w:.-]+)\s*>|<([\w:.-]+)((?:\s+[\w:.-]+\s*=\s*"[^"]*")*)\s*(\/?)>|([^<]+)/g
  for (const m of xml.matchAll(tokens)) {
    const top = stack[stack.length - 1]!
    if (m[1] !== undefined) {
      if (stack.length > 1) stack.pop()
    } else if (m[2] !== undefined) {
      const attrs: Record<string, string> = {}
      for (const a of (m[3] ?? '').matchAll(/([\w:.-]+)\s*=\s*"([^"]*)"/g)) attrs[a[1]!] = decode(a[2]!)
      const el: El = { name: m[2], attrs, kids: [] }
      top.kids.push(el)
      if (m[4] !== '/') stack.push(el)
    } else if (m[5] !== undefined) top.kids.push(decode(m[5]))
  }
  return root
}

const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const elements = (el: El): El[] => el.kids.filter((k): k is El => typeof k !== 'string')
const textOf = (n: Node): string => (typeof n === 'string' ? n : n.kids.map(textOf).join(''))

/** Big operators: drawn by Word with their limits above and below (∑) or beside (∫). */
const NARY = new Set('∑∏∐∫∬∭∮∯∰⋃⋂⋁⋀⨁⨂⨀⨄⨆'.split(''))
const INTEGRAL = new Set('∫∬∭∮∯∰'.split(''))
/** The marks KaTeX puts over a letter, as the combining characters Word's accents are. */
const ACCENTS: Record<string, string> = { '^': '̂', ˆ: '̂', ˉ: '̅', '¯': '̅', '⃗': '⃗', '→': '⃗', '˙': '̇', '¨': '̈', '~': '̃', '˜': '̃', ˇ: '̌', '˘': '̆', '´': '́', '`': '̀' }
const LINES = new Set(['‾', '¯', 'ˉ', '_', '―', '−'])
/** Function names under which a limit goes: lim, max, min… */
const LIMITS = new Set(['lim', 'max', 'min', 'sup', 'inf', 'limsup', 'liminf', 'det', 'gcd', 'Pr'])

/** A run of maths text; `upright` for words (a function's name, text), which Word would otherwise set in italics. */
function run(text: string, style: 'p' | 'b' | 'bi' | null): string {
  if (text === '') return ''
  return `<m:r>${style === null ? '' : `<m:rPr><m:sty m:val="${style}"/></m:rPr>`}<m:t xml:space="preserve">${esc(text)}</m:t></m:r>`
}

function token(el: El): string {
  // The invisible "function application" after sin, lim: Word knows a function by its upright name.
  const text = textOf(el).replace(/⁡/g, '')
  const variant = el.attrs['mathvariant']
  if (el.name === 'mtext') return run(text, 'p')
  if (el.name === 'mi') {
    if (variant === 'bold') return run(text, 'b')
    if (variant === 'bold-italic') return run(text, 'bi')
    return run(text, variant === 'normal' || [...text].length > 1 ? 'p' : null)
  }
  return run(text, variant === 'bold' ? 'b' : null)
}

/** The upright name a limit can go under (`lim`), or null. */
function limitName(el: El | undefined): string | null {
  if (el === undefined) return null
  const name = textOf(el).replace(/⁡/g, '').trim()
  return LIMITS.has(name) ? name : null
}

const box = (tag: string, inner: string): string => `<m:${tag}>${inner}</m:${tag}>`

/** A big operator with its limits, and what it applies to (`e`, the element after it, taken along). */
function nary(op: string, sub: El | null, sup: El | null, under: boolean, operand: string): string {
  const limLoc = under && !INTEGRAL.has(op) ? 'undOvr' : 'subSup'
  const pr =
    `<m:naryPr><m:chr m:val="${esc(op)}"/><m:limLoc m:val="${limLoc}"/>` +
    (sub === null ? '<m:subHide m:val="1"/>' : '') +
    (sup === null ? '<m:supHide m:val="1"/>' : '') +
    '</m:naryPr>'
  return `<m:nary>${pr}${box('sub', sub === null ? '' : node(sub))}${box('sup', sup === null ? '' : node(sup))}${box('e', operand)}</m:nary>`
}

/** A row: its elements in turn, a big operator taking the next one as what it applies to, `(` … `)` fences as Word's stretching ones. */
function row(kids: readonly Node[]): string {
  const els = kids.filter((k): k is El => typeof k !== 'string')
  const first = els[0]
  const last = els[els.length - 1]
  const fence = (e: El | undefined): boolean => e?.name === 'mo' && e.attrs['fence'] === 'true'
  if (els.length >= 2 && fence(first)) {
    const closed = fence(last) && last !== first
    const inner = els.slice(1, closed ? -1 : undefined)
    const beg = textOf(first!)
    const end = closed ? textOf(last!) : ''
    return `<m:d><m:dPr><m:begChr m:val="${esc(beg)}"/><m:endChr m:val="${esc(end)}"/></m:dPr><m:e>${row(inner)}</m:e></m:d>`
  }
  let out = ''
  for (let i = 0; i < els.length; i++) {
    const el = els[i]!
    const base = elements(el)[0]
    const op = base?.name === 'mo' ? textOf(base).trim() : ''
    if (['msub', 'msup', 'msubsup', 'munder', 'mover', 'munderover'].includes(el.name) && NARY.has(op)) {
      const [, a, b] = elements(el)
      const sub = el.name === 'msup' || el.name === 'mover' ? null : (a ?? null)
      const sup = el.name === 'msub' || el.name === 'munder' ? null : el.name === 'msup' || el.name === 'mover' ? (a ?? null) : (b ?? null)
      const next = els[i + 1]
      out += nary(op, sub, sup, el.name.startsWith('mu'), next === undefined ? '' : node(next))
      if (next !== undefined) i++
      continue
    }
    out += node(el)
  }
  return out
}

function node(n: Node): string {
  if (typeof n === 'string') return n.trim() === '' ? '' : run(n, null)
  const [a, b, c] = elements(n)
  switch (n.name) {
    case 'mi':
    case 'mn':
    case 'mo':
    case 'mtext':
    case 'ms':
      return token(n)
    case 'mspace':
      return run(' ', null)
    case 'semantics':
      // Its first child is the formula; the rest is its source (annotation).
      return a === undefined ? '' : node(a)
    case 'annotation':
    case 'annotation-xml':
    case 'mphantom':
      return ''
    case 'mfrac': {
      const bar = n.attrs['linethickness'] !== undefined && parseFloat(n.attrs['linethickness']) === 0
      return `<m:f>${bar ? '<m:fPr><m:type m:val="noBar"/></m:fPr>' : ''}${box('num', a === undefined ? '' : node(a))}${box('den', b === undefined ? '' : node(b))}</m:f>`
    }
    case 'msqrt':
      return `<m:rad><m:radPr><m:degHide m:val="1"/></m:radPr><m:deg/>${box('e', row(n.kids))}</m:rad>`
    case 'mroot':
      return `<m:rad>${box('deg', b === undefined ? '' : node(b))}${box('e', a === undefined ? '' : node(a))}</m:rad>`
    case 'msup':
      return `<m:sSup>${box('e', a === undefined ? '' : node(a))}${box('sup', b === undefined ? '' : node(b))}</m:sSup>`
    case 'msub':
    case 'munder': {
      if (n.name === 'munder' && b !== undefined && LINES.has(textOf(b).trim()))
        return `<m:bar><m:barPr><m:pos m:val="bot"/></m:barPr>${box('e', a === undefined ? '' : node(a))}</m:bar>`
      if (n.name === 'munder' || limitName(a) !== null)
        return `<m:limLow>${box('e', a === undefined ? '' : node(a))}${box('lim', b === undefined ? '' : node(b))}</m:limLow>`
      return `<m:sSub>${box('e', a === undefined ? '' : node(a))}${box('sub', b === undefined ? '' : node(b))}</m:sSub>`
    }
    case 'msubsup':
      return `<m:sSubSup>${box('e', a === undefined ? '' : node(a))}${box('sub', b === undefined ? '' : node(b))}${box('sup', c === undefined ? '' : node(c))}</m:sSubSup>`
    case 'mover': {
      const mark = b === undefined ? '' : textOf(b).trim()
      if (LINES.has(mark) && b?.attrs['stretchy'] === 'true') return `<m:bar><m:barPr><m:pos m:val="top"/></m:barPr>${box('e', a === undefined ? '' : node(a))}</m:bar>`
      if (n.attrs['accent'] === 'true' && ACCENTS[mark] !== undefined)
        return `<m:acc><m:accPr><m:chr m:val="${ACCENTS[mark]}"/></m:accPr>${box('e', a === undefined ? '' : node(a))}</m:acc>`
      return `<m:limUpp>${box('e', a === undefined ? '' : node(a))}${box('lim', b === undefined ? '' : node(b))}</m:limUpp>`
    }
    case 'munderover':
      return `<m:limUpp>${box('e', `<m:limLow>${box('e', a === undefined ? '' : node(a))}${box('lim', b === undefined ? '' : node(b))}</m:limLow>`)}${box('lim', c === undefined ? '' : node(c))}</m:limUpp>`
    case 'mtable': {
      const rows = elements(n).filter((r) => r.name === 'mtr' || r.name === 'mlabeledtr')
      const cols = Math.max(1, ...rows.map((r) => elements(r).filter((d) => d.name === 'mtd').length))
      const mr = rows.map((r) => {
        const cells = elements(r).filter((d) => d.name === 'mtd')
        return `<m:mr>${Array.from({ length: cols }, (_, i) => box('e', cells[i] === undefined ? '' : row(cells[i]!.kids))).join('')}</m:mr>`
      })
      return `<m:m><m:mPr><m:mcs><m:mc><m:mcPr><m:count m:val="${cols}"/><m:mcJc m:val="${n.attrs['columnalign']?.startsWith('left') === true ? 'left' : 'center'}"/></m:mcPr></m:mc></m:mcs></m:mPr>${mr.join('')}</m:m>`
    }
    default:
      // math, mrow, mstyle, mpadded, menclose, merror…: what is in them, as a row.
      return row(n.kids)
  }
}

/** The equation as Word's own: `<m:oMath>` inline, in an `<m:oMathPara>` on a line of its own. */
export function texToOmml(tex: string, display: boolean): string {
  const math = elements(parse(texToMathml(tex, display)))[0]
  const inner = math === undefined ? run(tex, null) : row(math.kids)
  return display ? `<m:oMathPara><m:oMath>${inner}</m:oMath></m:oMathPara>` : `<m:oMath>${inner}</m:oMath>`
}
