import { describe, expect, it } from 'vitest'
import { fromMarkdown } from '../../../../src/renderer/features/export/from-markdown'

/** A note's Markdown as a document's blocks: what a .docx and the print preview are drawn from. */

describe('a note as a document', () => {
  it('leaves properties out, and knows each block’s line in the note', () => {
    const blocks = fromMarkdown('---\ntags: a\n---\n# Title\n\nSome **bold** and *italic* text.\n')
    expect(blocks.map((b) => [b.kind, b.line])).toEqual([
      ['heading', 3],
      ['para', 5],
    ])
    expect(blocks[1]).toMatchObject({
      runs: [
        { text: 'Some ' },
        { text: 'bold', bold: true },
        { text: ' and ' },
        { text: 'italic', italic: true },
        { text: ' text.' },
      ],
    })
  })

  it('keeps a link to the web, a note link’s words, highlights and inline code', () => {
    const [p] = fromMarkdown('See [the site](https://example.org), [[Basil|my basil]], ==this== and `code`.')
    expect(p).toMatchObject({
      kind: 'para',
      runs: [
        { text: 'See ' },
        { text: 'the site', link: 'https://example.org' },
        { text: ', my basil, ' },
        { text: 'this', highlight: true },
        { text: ' and ' },
        { text: 'code', code: true },
        { text: '.' },
      ],
    })
  })

  it('nests lists, numbers from their first number, and knows a task’s box', () => {
    const [list] = fromMarkdown('3. one\n   - inner\n4. two\n')
    expect(list).toMatchObject({ kind: 'list', ordered: true, start: 3 })
    expect(list?.kind === 'list' && list.items[0]!.blocks.map((b) => b.kind)).toEqual(['para', 'list'])
    const [tasks] = fromMarkdown('- [x] done\n- [ ] not yet\n')
    expect(tasks?.kind === 'list' && tasks.items.map((i) => i.task)).toEqual([true, false])
    expect(tasks?.kind === 'list' && tasks.items[0]!.blocks[0]).toMatchObject({ kind: 'para', runs: [{ text: 'done' }] })
  })

  it('a table with its columns’ alignment; a callout with its title; code; maths; an embedded picture', () => {
    const blocks = fromMarkdown(
      '| A | B | C |\n|:--|:-:|--:|\n| 1 | 2 | 3 |\n\n> [!warning] Mind\n> the step\n\n```js\nlet a\n```\n\n$$\nx^2\n$$\n\n![[photo.png]]\n',
    )
    expect(blocks.map((b) => b.kind)).toEqual(['table', 'quote', 'code', 'math', 'para'])
    expect(blocks[0]).toMatchObject({ align: ['left', 'center', 'right'], rows: [[[{ text: 'A' }], [{ text: 'B' }], [{ text: 'C' }]], [[{ text: '1' }], [{ text: '2' }], [{ text: '3' }]]] })
    expect(blocks[1]).toMatchObject({ callout: { type: 'warning', title: 'Mind' }, blocks: [{ kind: 'para', runs: [{ text: 'the step' }] }] })
    expect(blocks[2]).toMatchObject({ lang: 'js', text: 'let a' })
    expect(blocks[3]).toMatchObject({ tex: 'x^2' })
    expect(blocks[4]).toMatchObject({ runs: [{ kind: 'image', src: 'photo.png' }] })
  })

  it('leaves %% comments out', () => {
    expect(fromMarkdown('Kept %%hidden%% text.\n\n%%\nblock\n%%\n')).toMatchObject([{ kind: 'para', runs: [{ text: 'Kept  text.' }] }])
  })
})
