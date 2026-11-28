import { describe, expect, it } from 'vitest'
import { toDocx } from '../../../src/shared/export/docx'
import { toHtml } from '../../../src/shared/export/html'
import { texToMathml, texToOmml } from '../../../src/shared/export/math'
import type { Document } from '../../../src/shared/export/model'
import { fromMarkdown } from '../../../src/renderer/features/export/from-markdown'

/** Equations in an export: MathML for the PDF, Word's own (OMML) for the .docx - each a structure, not text. */

/** Every tag that opens closes, in order. */
function wellFormed(xml: string): boolean {
  const stack: string[] = []
  for (const m of xml.matchAll(/<(\/?)([\w:]+)[^>]*?(\/?)>/g)) {
    if (m[3] === '/') continue
    if (m[1] === '/') {
      if (stack.pop() !== m[2]) return false
    } else stack.push(m[2]!)
  }
  return stack.length === 0
}

describe('a LaTeX equation as Word’s own', () => {
  const cases: [string, string, RegExp[]][] = [
    ['a fraction', '\\frac{a}{b}', [/<m:f><m:num><m:r><m:t[^>]*>a<\/m:t><\/m:r><\/m:num><m:den><m:r><m:t[^>]*>b<\/m:t>/]],
    ['a binomial: a fraction with no bar, in brackets', '\\binom{n}{k}', [/<m:begChr m:val="\("\/>/, /<m:type m:val="noBar"\/>/]],
    ['a square root, its degree hidden', '\\sqrt{x}', [/<m:rad><m:radPr><m:degHide m:val="1"\/><\/m:radPr><m:deg\/><m:e>/]],
    ['a cube root', '\\sqrt[3]{x}', [/<m:rad><m:deg><m:r><m:t[^>]*>3<\/m:t>/]],
    ['powers and indices', 'x_i^2 + y^2', [/<m:sSubSup>/, /<m:sSup>/]],
    ['a sum with its limits over and under', '\\sum_{i=1}^{n} i^2', [/<m:nary><m:naryPr><m:chr m:val="∑"\/><m:limLoc m:val="undOvr"\/><\/m:naryPr><m:sub>.*<m:t[^>]*>=<\/m:t>.*<\/m:sub><m:sup>.*n.*<\/m:sup><m:e><m:sSup>/]],
    ['an integral, its limits beside it', '\\int_0^1 x\\,dx', [/<m:chr m:val="∫"\/><m:limLoc m:val="subSup"\/>/]],
    ['brackets that stretch', '\\left(\\frac{a}{b}\\right)', [/<m:d><m:dPr><m:begChr m:val="\("\/><m:endChr m:val="\)"\/><\/m:dPr><m:e><m:f>/]],
    ['a matrix', '\\begin{pmatrix}a&b\\\\c&d\\end{pmatrix}', [/<m:m>.*<m:count m:val="2"\/>.*<\/m:mPr><m:mr><m:e>.*a.*<\/m:e><m:e>.*b.*<\/m:e><\/m:mr><m:mr>/]],
    ['cases: a brace on the left only', 'f=\\begin{cases}1&x>0\\\\0&\\text{otherwise}\\end{cases}', [/<m:begChr m:val="\{"\/><m:endChr m:val=""\/>/, /<m:sty m:val="p"\/><\/m:rPr><m:t[^>]*>otherwise/]],
    ['accents', '\\hat{x}+\\vec{v}', [/<m:acc><m:accPr><m:chr m:val="\u0302"\/>/, /<m:chr m:val="\u20d7"\/>/]],
    ['a bar over', '\\overline{AB}', [/<m:bar><m:barPr><m:pos m:val="top"\/>/]],
    ['a limit under lim, which stays upright', '\\lim_{x\\to 0} f(x)', [/<m:limLow><m:e><m:r><m:rPr><m:sty m:val="p"\/><\/m:rPr><m:t[^>]*>lim<\/m:t>/]],
    ['a function’s name upright, a letter in italics', '\\sin\\alpha', [/<m:sty m:val="p"\/><\/m:rPr><m:t[^>]*>sin<\/m:t>/, /<m:r><m:t[^>]*>α<\/m:t><\/m:r>/]],
    ['symbols kept as they are', 'a \\le b \\ne \\infty', [/≤/, /≠/, /∞/]],
  ]
  for (const [what, tex, shapes] of cases)
    it(what, () => {
      const omml = texToOmml(tex, true)
      expect(wellFormed(omml), omml).toBe(true)
      expect(omml.startsWith('<m:oMathPara><m:oMath>')).toBe(true)
      for (const shape of shapes) expect(omml, tex).toMatch(shape)
    })

  it('in a line: an <m:oMath> of its own, no paragraph', () => {
    expect(texToOmml('x^2', false)).toMatch(/^<m:oMath><m:sSup>/)
  })

  it('LaTeX it cannot read is not a failed export: it is written as it is', () => {
    const omml = texToOmml('\\frac{a}{', true)
    expect(wellFormed(omml)).toBe(true)
  })
})

describe('equations in a document', () => {
  const doc: Document = {
    options: { style: 'manuscript', paper: 'a4', titlePage: false, title: 'M', author: '', noteTitles: true },
    sections: [{ path: 'M.md', title: 'M', blocks: fromMarkdown('Euler: $e^{i\\pi}+1=0$ holds.\n\n$$\n\\int_0^1 x\\,dx = \\frac{1}{2}\n$$\n') }],
  }

  it('the .docx: Word’s equations, in the line and on their own, its namespace declared', () => {
    const body = toDocx(doc, new Map()).get('word/document.xml') as string
    expect(body).toContain('xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math"')
    expect(body).toMatch(/Euler: <\/w:t><\/w:r><m:oMath><m:sSup>/)
    expect(body).toMatch(/<w:p><m:oMathPara><m:oMath><m:nary>/)
    expect(wellFormed(body)).toBe(true)
    expect(body).not.toContain('\\frac')
  })

  it('the printable page: MathML, drawn by the browser, not the LaTeX', () => {
    const html = toHtml(doc, () => null)
    expect(html).toContain('<math')
    expect(html).toContain('<div class="math"><math')
    expect(html).toContain('<mfrac>')
    expect(html).not.toContain('\\frac')
    expect(texToMathml('x', false)).toMatch(/^<math[^>]*>.*<\/math>$/)
  })
})
