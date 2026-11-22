import { describe, expect, it } from 'vitest'
import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import { ensureSyntaxTree } from '@codemirror/language'
import { EditorState, type TransactionSpec } from '@codemirror/state'
import { blockAt, deleteBlock, duplicateBlock, moveBlock, turnInto } from '../../../../src/renderer/features/editor/block-handles'
import { obsidianSyntax } from '../../../../src/renderer/features/editor/obsidian-syntax'

const state = (doc: string): EditorState => {
  const s = EditorState.create({ doc, extensions: [markdown({ base: markdownLanguage, extensions: [obsidianSyntax] })] })
  ensureSyntaxTree(s, s.doc.length, 5000)
  return s
}

const after = (s: EditorState, spec: TransactionSpec | null): string => (spec === null ? s.doc.toString() : s.update(spec).state.doc.toString())
const text = (s: EditorState, line: number): string | undefined => {
  const b = blockAt(s, line)
  return b === null ? undefined : s.doc.sliceString(b.from, b.to)
}

describe('the block on a line', () => {
  it('is the whole paragraph, table or code block, and a list item with what is under it', () => {
    const s = state('one\ntwo\n\n| a | b |\n| - | - |\n| 1 | 2 |\n\n```js\nx\n```\n\n- a\n  - b\n- c')
    expect(text(s, 2)).toBe('one\ntwo')
    expect(blockAt(s, 2)?.kind).toBe('text')
    expect(text(s, 5)).toBe('| a | b |\n| - | - |\n| 1 | 2 |')
    expect(blockAt(s, 9)?.kind).toBe('whole')
    expect(text(s, 9)).toBe('```js\nx\n```')
    expect(text(s, 12)).toBe('- a\n  - b')
    expect(text(s, 13)).toBe('  - b')
    expect(blockAt(s, 13)?.kind).toBe('list')
    expect(blockAt(s, 3)?.kind).toBe('empty')
  })

  it('is not the front matter', () => {
    expect(blockAt(state('---\na: 1\n---\ntext'), 2)).toBeNull()
  })
})

describe('moving a block', () => {
  it('keeps a blank line between paragraphs, and leaves no double gap behind', () => {
    const s = state('A\n\nB\n\nC')
    const a = blockAt(s, 1)!
    const c = blockAt(s, 5)!
    expect(after(s, moveBlock(s, a, s.doc.length, c))).toBe('B\n\nC\n\nA')
    expect(after(s, moveBlock(s, c, 0, a))).toBe('C\n\nA\n\nB')
  })

  it('puts a list item among others as it is, indented as its new neighbour', () => {
    const s = state('- a\n- b\n  - c\n- d')
    const c = blockAt(s, 3)!
    const a = blockAt(s, 1)!
    expect(after(s, moveBlock(s, c, 0, a))).toBe('- c\n- a\n- b\n- d')
    const b = blockAt(s, 2)!
    expect(after(s, moveBlock(s, b, s.doc.length, blockAt(s, 4)!))).toBe('- a\n- d\n- b\n  - c')
  })

  it('does nothing dropped where it already is', () => {
    const s = state('A\n\nB')
    const a = blockAt(s, 1)!
    expect(moveBlock(s, a, 0, a)).toBeNull()
    expect(moveBlock(s, a, 2, a)).toBeNull()
  })

  it('a paragraph dropped against another gets the blank line it needs', () => {
    const s = state('# T\nA\n\nB')
    expect(after(s, moveBlock(s, blockAt(s, 4)!, s.doc.line(2).from, blockAt(s, 2)!))).toBe('# T\n\nB\n\nA')
  })
})

describe('the block menu', () => {
  it('deletes, duplicates and turns a block into another', () => {
    const s = state('A\n\nB\n\nC')
    const b = blockAt(s, 3)!
    expect(after(s, deleteBlock(s, b))).toBe('A\n\nC')
    expect(after(s, duplicateBlock(s, b))).toBe('A\n\nB\n\nB\n\nC')
    expect(after(s, turnInto(s, b, () => '## '))).toBe('A\n\n## B\n\nC')
    const list = state('- [ ] task\n  - sub')
    expect(after(list, turnInto(list, blockAt(list, 1)!, () => '# '))).toBe('# task\n  - sub')
    expect(after(list, turnInto(list, blockAt(list, 1)!, () => ''))).toBe('task\n  - sub')
  })
})
