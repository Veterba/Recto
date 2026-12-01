// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { EditorState } from '@codemirror/state'
import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import { EditorView } from '@codemirror/view'
import { ensureSyntaxTree } from '@codemirror/language'
import type { FileNode } from '@shared/vault'
import { setVaultFiles, setVaultPath } from '../../../../src/renderer/app/vault-url'
import { livePreview } from '../../../../src/renderer/features/editor/live-preview'
import { noSetextHeadings, obsidianSyntax } from '../../../../src/renderer/features/editor/obsidian-syntax'

/**
 * `![[pic.png]]` in a note open while the app starts: the editor is made before
 * the vault's file list is read. The picture waits quietly - it must not say
 * "Image not found" for a file that is there - and is drawn once the list comes.
 */

const file = (path: string): FileNode => ({ path, name: path.split('/').pop()!, kind: 'file' })

function view(doc: string): EditorView {
  const parent = document.createElement('div')
  document.body.append(parent)
  const state = EditorState.create({
    doc,
    selection: { anchor: doc.length },
    extensions: [markdown({ base: markdownLanguage, extensions: [obsidianSyntax, noSetextHeadings] }), livePreview(() => new Set())],
  })
  ensureSyntaxTree(state, state.doc.length, 5000)
  const v = new EditorView({ state, parent })
  v.dispatch({ selection: { anchor: doc.length } })
  return v
}

afterEach(() => {
  document.body.replaceChildren()
})

describe('a picture before the vault’s file list is read', () => {
  it('waits without saying "not found", and is drawn when the list arrives', () => {
    setVaultPath('/vault')
    setVaultFiles([], false)
    const v = view('Above.\n\n![[pic.png]]\n\n')
    expect(v.contentDOM.querySelector('.cm-image.is-missing')).toBeNull()
    expect(v.contentDOM.querySelector('.cm-image.is-waiting')).not.toBeNull()
    setVaultFiles([{ path: 'attachments', name: 'attachments', kind: 'folder', children: [file('attachments/pic.png')] }], true)
    expect(v.contentDOM.querySelector('.cm-image.is-waiting')).toBeNull()
    expect(v.contentDOM.querySelector<HTMLImageElement>('.cm-image img')?.getAttribute('src')).toBe('recto-file://vault/attachments/pic.png')
    v.destroy()
  })

  it('a file that really is not there says so once the list is read', () => {
    setVaultPath('/vault')
    setVaultFiles([], true)
    const v = view('Above.\n\n![[Not here.png]]\n\n')
    expect(v.contentDOM.querySelector('.cm-image.is-missing')?.textContent).toBe('Image not found: Not here.png')
    v.destroy()
  })

  it('a picture added to the vault while the note is open appears', () => {
    setVaultPath('/vault')
    setVaultFiles([], true)
    const v = view('Above.\n\n![[Later.png]]\n\n')
    expect(v.contentDOM.querySelector('.cm-image.is-missing')).not.toBeNull()
    setVaultFiles([file('Later.png')], true)
    expect(v.contentDOM.querySelector('.cm-image img')).not.toBeNull()
    v.destroy()
  })
})
