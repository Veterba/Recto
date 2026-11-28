import { describe, expect, it } from 'vitest'
import { anchored, type Block } from '../../../src/shared/export/model'
import { fromMarkdown } from '../../../src/renderer/features/export/from-markdown'

/** `![[Note]]` in an export: read as an embed to put in, and the part of the note it asks for. */

const text = (b: Block): string => (b.kind === 'heading' || b.kind === 'para' ? b.runs.map((r) => (r.kind === 'text' ? r.text : '')).join('') : b.kind)

describe('embeds read from a note', () => {
  it('alone on its line: an embed, with the heading or block it names', () => {
    const blocks = fromMarkdown('![[Soil]]\n\n![[Soil#Mix]]\n\n![[Garden/Soil#^ph|the pH]]\n')
    expect(blocks.map((b) => (b.kind === 'embed' ? [b.target, b.anchor, b.line] : null))).toEqual([
      ['Soil', null, 0],
      ['Soil', 'Mix', 2],
      ['Garden/Soil', '^ph', 4],
    ])
  })

  it('in a sentence, or a picture: not an embed', () => {
    const blocks = fromMarkdown('See ![[Soil]] here.\n\n![[photo.png]]\n')
    expect(blocks.map((b) => b.kind)).toEqual(['para', 'para'])
    expect(text(blocks[0]!)).toBe('See [Soil] here.')
  })

  it('a block id ends a paragraph unseen, and is kept as its id', () => {
    const [b] = fromMarkdown('Test the pH each spring. ^ph-1\n')
    expect(text(b!)).toBe('Test the pH each spring.')
    expect(b!.id).toBe('ph-1')
  })
})

describe('the part of a note an embed asks for', () => {
  const note = fromMarkdown('# Soil\n\nIntro.\n\n## Mix\n\nCompost.\n\n### Ratio\n\nEqual parts.\n\n## Testing\n\nTest it. ^ph\n')

  it('all of it, with no anchor', () => {
    expect(anchored(note, null)).toHaveLength(note.length)
  })

  it('a heading and what is under it, down to the next heading as high - case and spaces aside', () => {
    expect(anchored(note, 'mix').map(text)).toEqual(['Mix', 'Compost.', 'Ratio', 'Equal parts.'])
    expect(anchored(note, 'Soil#Mix#Ratio').map(text)).toEqual(['Ratio', 'Equal parts.'])
  })

  it('a block by its id', () => {
    expect(anchored(note, '^ph').map(text)).toEqual(['Test it.'])
  })

  it('nothing, when it is not there', () => {
    expect(anchored(note, 'Nope')).toEqual([])
    expect(anchored(note, '^nope')).toEqual([])
  })
})
