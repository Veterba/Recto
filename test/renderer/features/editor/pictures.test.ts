import { describe, expect, it } from 'vitest'
import { splitAlt, widthOf, withWidth } from '../../../../src/renderer/features/editor/pictures'

/** A picture's width, read from and written into its link the way Obsidian does. */

describe('picture width in the link', () => {
  it('reads it from either form', () => {
    expect(widthOf('420')).toBe(420)
    expect(widthOf('420x300')).toBe(420)
    expect(widthOf(null)).toBeNull()
    expect(widthOf('wide')).toBeNull()
    expect(splitAlt('A cat|300')).toEqual({ alt: 'A cat', width: 300 })
    expect(splitAlt('A cat')).toEqual({ alt: 'A cat', width: null })
  })

  it('writes it into an embed, replacing one there, and takes it away', () => {
    expect(withWidth('![[pic.png]] and more', 420)).toBe('![[pic.png|420]]')
    expect(withWidth('![[pic.png|200x100]]', 420)).toBe('![[pic.png|420]]')
    expect(withWidth('![[pic.png|420]]', null)).toBe('![[pic.png]]')
  })

  it('keeps a table cell’s escaped pipe', () => {
    expect(withWidth('![[pic.png\\|200]] |', 420)).toBe('![[pic.png\\|420]]')
  })

  it('writes it after a markdown image’s alt', () => {
    expect(withWidth('![A cat](img/cat.png)', 300)).toBe('![A cat|300](img/cat.png)')
    expect(withWidth('![A cat|300](img/cat.png)', null)).toBe('![A cat](img/cat.png)')
  })

  it('leaves text that is not a picture alone', () => {
    expect(withWidth('[[Note]]', 300)).toBeNull()
  })
})
