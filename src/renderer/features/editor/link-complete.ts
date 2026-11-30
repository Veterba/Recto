import { nameProblem } from '@shared/vault'
import {
  autocompletion,
  insertCompletionText,
  type Completion,
  type CompletionContext,
  type CompletionResult,
} from '@codemirror/autocomplete'
import { Facet, type Extension } from '@codemirror/state'
import { EditorView, ViewPlugin } from '@codemirror/view'
import { IPC } from '@shared/ipc'
import { api } from '../../app/api'
import { noteIndexChanged } from '../../app/note-bus'
import { linkKindOf, type LinkKind } from '../../app/link-kinds'
import { writeLink } from '../../app/link-writer'
import { highlightCompletion } from './highlights'
import { linkIcon } from './link-icons'
import { renderBlockIcon, slashCompletion } from './slash-menu'

/**
 * `[[` autocomplete for note names - and the one autocomplete of the editor:
 * every list it shows (`==` highlight colours too) is the same glass layer as
 * the find bar (styles/complete.css).
 *
 * Candidates come from a callback rather than being baked in: the vault's
 * notes change while the editor stays open.
 */

export type LinkCandidate = { path: string; name: string; folder: string }

/** A completion that shows a folder after its name, and an icon before it for a board or a card. */
type NoteCompletion = Completion & { folder?: string; kind?: LinkKind }

/**
 * Where `[[` finds its notes, for a part of the editor that is not CodeMirror's
 * own text: a table cell being edited (table-link-complete.ts).
 */
export const linkSources = Facet.define<{ candidates: () => readonly LinkCandidate[]; source: () => string }, { candidates: () => readonly LinkCandidate[]; source: () => string } | null>({
  combine: (values) => values[0] ?? null,
})

/** Matches an unfinished wikilink at the cursor: `[[par` with no closing `]]`. */
export const OPEN_LINK = /\[\[([^\]\n]*)$/

/** How long a folder path may be before its middle gives way to an ellipsis. */
const PATH_CHARS = 36

/** `Programming/Projects/Recto app` -> `Programmin…/Recto app`: both ends kept, the middle cut. */
export function middleEllipsis(text: string, max: number): string {
  if (text.length <= max) return text
  const tail = Math.floor((max - 1) / 2)
  const head = max - 1 - tail
  return `${text.slice(0, head)}…${text.slice(text.length - tail)}`
}

function renderFolder(completion: NoteCompletion): Node | null {
  if (completion.folder === undefined) return null
  const span = document.createElement('span')
  span.className = 'cm-completionPath'
  span.textContent = middleEllipsis(completion.folder, PATH_CHARS)
  span.title = completion.folder
  return span
}

function renderKind(completion: NoteCompletion): Node | null {
  return completion.kind === undefined ? null : linkIcon(completion.kind)
}

function renderCreate(completion: Completion): Node | null {
  if (completion.type !== 'create') return null
  const span = document.createElement('span')
  span.className = 'cm-completionPlus'
  span.textContent = '+'
  return span
}

/**
 * The editor's width as a CSS variable on it, for the list: it fits its rows,
 * but is never wider than the editor it opens in.
 */
const editorWidth = ViewPlugin.fromClass(
  class {
    constructor(readonly view: EditorView) {
      this.measure()
    }
    update(update: { geometryChanged: boolean }): void {
      if (update.geometryChanged) this.measure()
    }
    measure(): void {
      this.view.requestMeasure({
        read: (view) => view.dom.clientWidth,
        write: (width, view) => view.dom.style.setProperty('--cm-editor-width', `${width}px`),
      })
    }
  },
)

/** A new, empty note at the vault's top, for a link to a name no note has yet. */
async function createNote(name: string): Promise<void> {
  const created = await api.invoke(IPC.fsCreate, '', `${name}.md`, 'file', 'refuse')
  if (created.ok) noteIndexChanged()
}

/**
 * `[[` and a note picked: the link Obsidian would write there, from the note
 * being edited (`getSource`, '' for none) - the name alone when no other note
 * has it, else its path (or relative, or absolute, or a Markdown link, as the
 * vault's settings say). Notes sharing a name are each offered, by folder.
 */
export function linkCompletion(getCandidates: () => readonly LinkCandidate[], getSource: () => string = () => ''): Extension {
  return [
    editorWidth,
    linkSources.of({ candidates: getCandidates, source: getSource }),
    autocompletion({
      override: [
        (context: CompletionContext): CompletionResult | null => {
          const before = context.state.doc.sliceString(Math.max(0, context.pos - 200), context.pos)
          const match = OPEN_LINK.exec(before)
          if (!match) return null

          const typed = match[1] ?? ''
          // Once a '#' or '|' is typed the user is past the note name.
          if (typed.includes('#') || typed.includes('|')) return null

          const from = context.pos - typed.length
          const candidates = getCandidates()
          // Brackets that are already closed after the cursor - `[[|]]`, the shape
          // you get from typing both pairs first - must not be closed again. That
          // is how `[[Recto]]]]` got into a real vault.
          const after = context.state.doc.sliceString(context.pos, context.pos + 2)
          const close = after === ']]' ? '' : ']]'

          const options: NoteCompletion[] = candidates.map((candidate) => {
            const kind = linkKindOf(candidate.path) ?? linkKindOf(candidate.name)
            return {
              label: candidate.name,
              ...(candidate.folder === '' ? {} : { folder: candidate.folder }),
              ...(kind === undefined ? {} : { kind }),
              // The whole link from its `[[`, closed, so it is complete rather
              // than leaving the user to type ']]' themselves - and closed once
              // when they already did.
              apply: (view, _completion, start, end) => {
                const link = writeLink(candidate.path, getSource(), candidates)
                view.dispatch(insertCompletionText(view.state, link, start - 2, end + (close === '' ? 2 : 0)))
              },
            }
          })

          // No note has this name yet: the last row makes one. A name main
          // would refuse (`a/b` is a path) gets no row.
          const name = typed.trim()
          if (name !== '' && nameProblem(name) === null && !candidates.some((c) => c.name.toLowerCase() === name.toLowerCase())) {
            options.push({
              label: `Create “${name}”`,
              type: 'create',
              boost: -99,
              apply: (view, _completion, start, end) => {
                view.dispatch(insertCompletionText(view.state, `${name}${close}`, start, end))
                void createNote(name)
              },
            })
          }

          return {
            from,
            options,
            // CodeMirror filters and ranks the list; re-filtering here would mean
            // two competing notions of "best match". No `validFor`: the source
            // runs again on every keystroke, so the Create row names what is
            // typed now.
            filter: true,
          }
        },
        // `==` offers the highlight colours (highlights.ts).
        highlightCompletion,
        // `/` offers the blocks a note can hold (slash-menu.ts).
        slashCompletion,
      ],
      // The list is note names, not code: showing it on every keystroke outside a
      // link would be noise.
      activateOnTyping: true,
      closeOnBlur: true,
      icons: false,
      tooltipClass: () => 'glass-surface',
      optionClass: (completion) => (completion.type === 'create' ? 'cm-completion-create' : ''),
      addToOptions: [
        { render: renderBlockIcon, position: 10 },
        { render: renderCreate, position: 20 },
        { render: renderKind, position: 30 },
        { render: renderFolder, position: 80 },
      ],
    }),
  ]
}
