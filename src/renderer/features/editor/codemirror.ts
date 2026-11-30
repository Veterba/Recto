import { defaultKeymap, history, historyKeymap, redo, undo } from '@codemirror/commands'
import { commands } from '../../app/commands'
import { normalizeChord } from '../../app/hotkeys'
import { indentListItems, newlineFromIndent } from './list-indent'
import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import { languages } from '@codemirror/language-data'
import { foldedRanges, indentOnInput, syntaxTree } from '@codemirror/language'
import { Compartment, EditorState, type Extension } from '@codemirror/state'
import { EditorView, drawSelection, dropCursor, highlightActiveLine, keymap, rectangularSelection, type KeyBinding } from '@codemirror/view'
import { vim } from '@replit/codemirror-vim'
import { activeFormats } from './active-formats'
import { markedLines } from './marked-lines'
import { blockDecorations } from './blocks'
import { imageDrop } from './images'
import { embedSource } from './rich-widgets'
import { noSetextHeadings, obsidianSyntax } from './obsidian-syntax'
import { noteStructure } from './structure'
import { blockHandles } from './block-handles'
import { foldAll, foldedLines, restoreFolds, toggleFoldAt, unfoldAll } from './folding'
import { authorAnnotation, authorField, fromStored, setAuthorRanges, toStored } from './authorship'
import { setWritingConfig, writingTools } from './writing'
import { markdownDecorations, setUnresolvedTargets, unresolvedField } from './decorations'
import { livePreview, livePreviewCompartment } from './live-preview'
import { propertiesSlot } from './block-hiding'
import { setLivePreview } from './live-preview-state'
import { linkCompletion, type LinkCandidate } from './link-complete'
import { editorTheme, markdownHighlighting } from './theme'
import { findInNote, openFind } from './find'
import { tableEditing } from './table-editor'
import type { EditorHandle } from './editor-handle'
import { pressOrDrag } from '../../ui/press-or-drag'
import { isCrlf, toLf, withEndings } from '@shared/line-endings'

/**
 * The CodeMirror wrapper.
 *
 * This module is the ONLY place in the app that imports CodeMirror. Everything
 * outside it sees the `EditorHandle` below - plain strings and callbacks. That
 * is deliberate: Obsidian's public API re-exports CM types and is consequently
 * frozen on a beta version of it forever.
 *
 * React mounts the container and never touches inside it; CodeMirror owns that
 * DOM entirely.
 */

type EditorOptions = {
  doc: string
  onChange: (value: string) => void
  /** Cmd+S. Autosave already runs, so this is a "flush now" affordance. */
  onSave: () => void
  /** Called when a wikilink is clicked, with the target and any `#heading`. */
  onOpenLink: (target: string, heading: string | null) => void
  /** A link was dragged rather than clicked, and the pointer is now at x, y. */
  onDragLink?: (target: string, heading: string | null, x: number, y: number) => void
  /** The pointer came to rest on a link to a note (or left it: null), for its preview. */
  onLinkHover?: (link: { target: string; heading: string | null; element: HTMLElement } | null) => void
  readOnly?: boolean
  /** Note names offered after typing `[[`. Read lazily, so it stays current. */
  getLinkCandidates?: () => readonly LinkCandidate[]
  /** The file the text is in, for links written into it: picked after `[[`, or an image dropped. */
  getLinkSource?: () => string
  /** Fires when the cursor moves, so the toolbar can update. */
  onSelectionChange?: () => void
  vim?: boolean
  /** Fires when a section or list item is folded or unfolded. */
  onFoldsChange?: (lines: number[]) => void
  /** Fires when authorship changes - text marked, or a marked passage edited. */
  onAuthorsChange?: () => void
  /** Focus entered this editor - its text or its find bar. */
  onFocus?: () => void
  /** Where the note's properties are drawn, in place of its frontmatter (block-hiding.ts). */
  propertiesSlot?: HTMLElement
  /** Lines (0-based) shown as marked: a suggestion's preview (marked-lines.ts). */
  markedLines?: readonly number[]
}

const editable = new Compartment()
/**
 * Vim lives in a compartment so the setting can be flipped without rebuilding
 * the editor - which would lose the cursor, the scroll position and the undo
 * history every time someone tried it out.
 */
const vimMode = new Compartment()
/**
 * No status line. Vim's status panel reads its plugin while being built, and
 * switched on through the compartment - which is how it always arrives - the
 * panel is built first, throws, and CodeMirror turns off panels for the whole
 * editor: no find bar, and no prompt for Vim's own `/`. The status line never
 * showed for the same reason.
 */
const vimExtension = (): Extension => vim({ status: false })

export function createEditor(parent: HTMLElement, options: EditorOptions): EditorHandle {
  /** Where a `[text](target)` link goes, given a position inside its label. */
  const markdownHrefAt = (view: EditorView, pos: number): string | null => {
    let node = syntaxTree(view.state).resolveInner(pos, 1)
    while (node.parent !== null && node.name !== 'Link') node = node.parent
    if (node.name !== 'Link') return null
    // The label only: a click in the URL half is someone editing it.
    const whole = view.state.doc.sliceString(node.from, node.to)
    const close = whole.indexOf('](')
    if (close < 0 || pos > node.from + close) return null
    const end = whole.lastIndexOf(')')
    return end > close ? whole.slice(close + 2, end).trim() : null
  }

  /**
   * Clicking a link follows it; clicking elsewhere is a normal click.
   *
   * Both spellings work. `[[wikilinks]]` carry their target as their own text;
   * `[text](target)` hides the target in Live Preview, so the decoration puts
   * it in `data-href` - and when the label is too complicated to decorate, the
   * syntax tree still knows where the link goes. An `http(s)` target leaves for
   * the browser through the window-open handler, which is the one path in the
   * app allowed to open anything outside it.
   */
  /**
   * Follow a link when the press is released, or hand it over as a drag when
   * the pointer moves first - dragged onto a pane, it opens there. The press
   * itself is swallowed either way, so the caret never lands in the link.
   */
  const followOrDrag = (event: MouseEvent, target: string, heading: string | null): void => {
    const open = (): void => options.onOpenLink(target, heading)
    const drag = options.onDragLink
    if (drag === undefined) open()
    else pressOrDrag(event, { onClick: open, onDrag: (x, y) => drag(target, heading, x, y) })
  }

  /**
   * The note a rendered link points at, from its decoration alone - enough
   * for a preview, which only rendered links get. Links out of the vault have
   * no note to preview.
   */
  const noteLinkOf = (element: HTMLElement): { target: string; heading: string | null } | null => {
    if (element.classList.contains('cm-wikilink')) {
      const parsed = /^([^#|]+)(?:#([^|]+))?/.exec((element.dataset['target'] ?? element.textContent ?? '').trim())
      const name = parsed?.[1]?.trim()
      return name === undefined || name === '' ? null : { target: name, heading: parsed?.[2]?.trim() ?? null }
    }
    const href = element.getAttribute('data-href')
    if (href === null || /^[a-z][a-z0-9+.-]*:/i.test(href)) return null
    const hash = href.indexOf('#')
    const path = (hash === -1 ? href : href.slice(0, hash)).trim()
    if (path === '') return null
    let decoded = path
    try {
      decoded = decodeURIComponent(path)
    } catch {
      // A stray '%' is not an escape; take the path as written.
    }
    const heading = hash === -1 ? '' : href.slice(hash + 1).trim()
    return { target: decoded.replace(/\.md$/i, ''), heading: heading === '' ? null : heading }
  }
  let hovered: HTMLElement | null = null
  const linkHover = EditorView.domEventHandlers({
    mouseover: (event) => {
      const element = (event.target as HTMLElement | null)?.closest<HTMLElement>('.cm-wikilink, .cm-mdlink') ?? null
      if (element === hovered) return false
      hovered = element
      const link = element === null ? null : noteLinkOf(element)
      options.onLinkHover?.(link === null || element === null ? null : { ...link, element })
      return false
    },
    mouseleave: () => {
      if (hovered === null) return false
      hovered = null
      options.onLinkHover?.(null)
      return false
    },
  })

  const linkClick = EditorView.domEventHandlers({
    mousedown: (event, view) => {
      const target = event.target as HTMLElement | null
      // The link itself, or its board or card icon inside it.
      const wikilink = target?.closest<HTMLElement>('.cm-wikilink') ?? null
      if (wikilink !== null) {
        // The decoration spans the whole inside of the brackets, so the
        // element's own text is the link - no need to re-scan the line. A link
        // drawn inside a widget (a table cell) shows its alias and carries its target.
        const inner = wikilink.dataset['target'] ?? wikilink.textContent ?? ''
        const parsed = /^([^#|]+)(?:#([^|]+))?/.exec(inner.trim())
        const name = parsed?.[1]?.trim()
        if (name === undefined || name === '') return false
        event.preventDefault()
        followOrDrag(event, name, parsed?.[2]?.trim() ?? null)
        return true
      }

      const marked = target?.closest('.cm-mdlink')?.getAttribute('data-href') ?? null
      let href = marked
      if (href === null) {
        // No decoration here: either the label carries its own markup, or the
        // line is showing raw syntax because the cursor is on it. The second is
        // editing, not following, so only a rendered line navigates.
        const pos = view.posAtCoords({ x: event.clientX, y: event.clientY })
        if (pos === null) return false
        const line = view.state.doc.lineAt(pos).number
        const caret = view.state.doc.lineAt(view.state.selection.main.head).number
        if (line === caret) return false
        href = markdownHrefAt(view, pos)
      }
      if (href === null || href === '') return false

      event.preventDefault()
      if (/^https?:\/\//i.test(href)) {
        // Denied as a window by the main process, which hands it to the OS.
        window.open(href, '_blank', 'noopener,noreferrer')
        return true
      }
      if (/^[a-z][a-z0-9+.-]*:/i.test(href)) return true
      const hash = href.indexOf('#')
      const path = (hash === -1 ? href : href.slice(0, hash)).trim()
      const heading = hash === -1 ? null : href.slice(hash + 1).trim()
      if (path === '') return true
      let decoded = path
      try {
        decoded = decodeURIComponent(path)
      } catch {
        // A stray '%' is not an escape; take the path as written.
      }
      followOrDrag(event, decoded.replace(/\.md$/i, ''), heading === '' ? null : heading)
      return true
    },
  })

  /**
   * Open with the cursor at the start of the body, past any frontmatter.
   *
   * The cursor defaults to position 0, which is inside the frontmatter block -
   * so Live Preview's reveal rule would show raw YAML every time a note opened,
   * which is both ugly and not where anyone wants to start typing.
   */
  const bodyStart = ((): number => {
    const lines = options.doc.split(/\r?\n/)
    if (!/^---\s*$/.test(lines[0] ?? '')) return 0
    for (let i = 1; i < lines.length; i++) {
      if (/^---\s*$/.test(lines[i] ?? '')) {
        // Sum the lines consumed, plus their newlines.
        return lines.slice(0, i + 1).reduce((total, line) => total + line.length + 1, 0)
      }
    }
    return 0
  })()

  /**
   * CodeMirror keeps `\n` inside. A CRLF note is handed back CRLF, or opening
   * and closing one rewrote every line of it with nothing typed.
   */
  let crlf = isCrlf(options.doc)
  const outward = (text: string): string => withEndings(text, crlf)

  const view = new EditorView({
    parent,
    state: EditorState.create({
      doc: options.doc,
      selection: { anchor: Math.min(bodyStart, options.doc.length) },
      extensions: [
        options.propertiesSlot === undefined ? [] : propertiesSlot.of(options.propertiesSlot),
        history(),
        drawSelection(),
        dropCursor(),
        rectangularSelection(),
        highlightActiveLine(),
        // `highlightSelectionMatches()` used to be here. Selecting a word lit up
        // every other occurrence of it - in CodeMirror's own default green,
        // because nothing in this app styles `.cm-selectionMatch`. Two
        // problems, and the second is the instructive one: an extension with
        // built-in styling will happily paint a colour that exists nowhere in
        // the palette. ⌘F highlighting is unaffected; that is `search()`.
        indentOnInput(),
        // Fold arrows beside headings and list items, and indentation guides.
        noteStructure(),
        // Notion's `+` and `⋮⋮` beside the block under the pointer.
        blockHandles,
        // iA Writer's tools: focus, typewriter, syntax, style, authors.
        writingTools(),
        findInNote(),
        tableEditing(),
        ...(options.getLinkCandidates === undefined ? [] : [linkCompletion(options.getLinkCandidates, options.getLinkSource)]),
        EditorState.allowMultipleSelections.of(true),
        // Markdown with GFM-ish extensions; the grammar is CM's own, so
        // highlighting stays incremental as you type.
        // `languages` lazy-loads a grammar the first time a fence names it, so
        // a vault with no code costs nothing and ```python highlights properly.
        // This is what `codeLanguages: []` was a placeholder for.
        // Plus Obsidian's own syntax - maths, comments, footnotes - in the
        // grammar, so a note copied out of Obsidian parses the same here.
        markdown({ base: markdownLanguage, codeLanguages: languages, addKeymap: true, extensions: [obsidianSyntax, noSetextHeadings] }),
        markdownHighlighting(),
        markdownDecorations(),
        blockDecorations(),
        // Live Preview sits in a compartment so the mode can be switched at
        // runtime without rebuilding the editor and losing undo history.
        livePreviewCompartment.of(livePreview((v) => v.state.field(unresolvedField, false) ?? new Set<string>())),
        editorTheme(),
        // The caret kept clear of the format bar floating over the foot of the text (MarkdownView), when there is one.
        EditorView.scrollMargins.of((view) => {
          const bar = view.dom.closest('.md__body')?.querySelector<HTMLElement>(':scope > .formatbar--floating')
          // A bar turned off in Settings is still in the page, hidden: its box is all zeros, and its "top" of 0
          // made the margin the whole editor's height, so every select, delete or keystroke scrolled the note away.
          const box = bar?.getBoundingClientRect()
          return box === undefined || box.height === 0 ? null : { bottom: view.dom.getBoundingClientRect().bottom - box.top + 8 }
        }),
        imageDrop(options.getLinkSource ?? (() => '')),
        embedSource.of(options.getLinkSource ?? (() => '')),
        linkClick,
        linkHover,
        EditorView.lineWrapping,
        editable.of(EditorView.editable.of(options.readOnly !== true)),
        options.markedLines === undefined ? [] : markedLines(options.markedLines),
        // Before the default keymap, or Vim's bindings lose every collision.
        vimMode.of(options.vim === true ? vimExtension() : []),
        // App shortcuts are registered in the command registry and handled by
        // the window listener, so only editor-native bindings live here.
        keymap.of([
          ...historyKeymap,
          // No `foldKeymap`: folding is app commands now (⌘. and ⌘⌥[ / ⌘⌥]),
          // and CodeMirror's own ⌘⌥[ folded by different rules - it would have
          // claimed the chord first and folded a section with its trailing
          // blank lines.
          // Tab, ours rather than CodeMirror's `indentWithTab`: inside a list
          // it moves the item a level, and anywhere else it is one plain unit.
          // The language's own answer next to a list was six spaces, which is
          // an indented code block, not an indent.
          {
            key: 'Tab',
            run: (view) => {
              const spec = indentListItems(view.state, 1)
              if (spec === null) return false
              view.dispatch(spec)
              return true
            },
            shift: (view) => {
              const spec = indentListItems(view.state, -1)
              if (spec === null) return false
              view.dispatch(spec)
              return true
            },
          },
          // From an indented blank line: ⇧Enter repeats the indent (the guides
          // stack into a column), Enter starts empty at the margin. Both leave
          // the line behind them as it was; everything else is the markdown
          // keymap's business, bullets and numbering included.
          ...[
            { key: 'Enter', carry: false },
            { key: 'Shift-Enter', carry: true },
          ].map(({ key, carry }) => ({
            key,
            run: (view: EditorView) => {
              const spec = newlineFromIndent(view.state, carry)
              if (spec === null) return false
              view.dispatch(spec)
              return true
            },
          })),
          ...yieldToCommands(defaultKeymap),
        ]),
        EditorView.updateListener.of((update) => {
          if (update.docChanged) options.onChange(outward(update.state.doc.toString()))
          // The toolbar needs to know on both, because typing can enter or
          // leave a format without the cursor being moved by hand.
          if (update.docChanged || update.selectionSet) options.onSelectionChange?.()
          if (update.startState.field(authorField, false) !== update.state.field(authorField, false)) {
            options.onAuthorsChange?.()
          }
          if (foldedRanges(update.startState) !== foldedRanges(update.state)) {
            options.onFoldsChange?.(foldedLines(update.state))
          }
        }),
      ],
    }),
  })

  // `focusin` rather than CodeMirror's focus handler, which only sees the text:
  // the find bar is part of this editor too.
  view.dom.addEventListener('focusin', () => options.onFocus?.())

  return {
    getValue: () => outward(view.state.doc.toString()),

    setValue: (value) => {
      crlf = isCrlf(value)
      const next = toLf(value)
      const current = view.state.doc.toString()
      if (next === current) return
      /**
       * Replace only what differs, and carry the caret THROUGH the change.
       *
       * This used to swap the whole document and put the caret back at the
       * same numeric offset. Positions do not survive edits that way: adding
       * the first property to a note inserts a `---` block at offset 0, the
       * caret stayed at 0 - now inside the frontmatter - and Live Preview,
       * which shows raw syntax on the caret's line, put the YAML on screen.
       *
       * A minimal change (common prefix and suffix left alone) lets CodeMirror
       * map the selection itself, with text inserted at the caret landing
       * BEFORE it. It also keeps decorations and scroll steady, and makes the
       * edit one small undo step rather than a whole-document replacement.
       */
      let start = 0
      const limit = Math.min(current.length, next.length)
      while (start < limit && current.charCodeAt(start) === next.charCodeAt(start)) start++
      let end = 0
      while (end < limit - start && current.charCodeAt(current.length - 1 - end) === next.charCodeAt(next.length - 1 - end)) {
        end++
      }
      const changes = view.state.changes({
        from: start,
        to: current.length - end,
        insert: next.slice(start, next.length - end),
      })
      view.dispatch({ changes, selection: view.state.selection.map(changes, 1) })
    },

    run: (action) => {
      const spec = action(view.state)
      if (!spec) return false
      view.dispatch(spec)
      view.focus()
      return true
    },

    setUnresolved: (targets) => {
      view.dispatch({ effects: setUnresolvedTargets.of(targets) })
    },

    /**
     * Put the cursor on a heading and centre it.
     *
     * Matched on text rather than a stored position because the note may have
     * been edited since the link was written; a missing heading is a no-op
     * rather than a jump to the wrong place.
     */
    revealHeading: (heading) => {
      const wanted = heading.trim().toLowerCase()
      for (let n = 1; n <= view.state.doc.lines; n++) {
        const line = view.state.doc.line(n)
        const match = /^#{1,6}\s+(.*)$/.exec(line.text)
        if (match?.[1]?.trim().toLowerCase() !== wanted) continue
        view.dispatch({
          selection: { anchor: line.from },
          effects: EditorView.scrollIntoView(line.from, { y: 'center' }),
        })
        view.focus()
        return true
      }
      return false
    },

    revealLine: (n) => {
      const line = view.state.doc.line(Math.min(Math.max(1, n), view.state.doc.lines))
      // At the END of the line: a caret at the start of a heading shows its raw
      // `#` in Live Preview, and the end is where you would carry on writing.
      // Landing there also opens a fold that was hiding the line.
      view.dispatch({ selection: { anchor: line.to }, effects: EditorView.scrollIntoView(line.from, { y: 'start', yMargin: 48 }) })
      view.focus()
    },
    getCursorLine: () => view.state.doc.lineAt(view.state.selection.main.head).number,
    getPlace: () => ({
      // The line at the scroller's top edge: documentTop moves with the scroll already.
      scroll: view.lineBlockAtHeight(Math.max(0, view.scrollDOM.getBoundingClientRect().top - view.documentTop)).from,
      cursor: view.state.selection.main.head,
    }),
    setPlace: (place) => {
      const length = view.state.doc.length
      view.dispatch({
        selection: { anchor: Math.min(place.cursor, length) },
        // The line that was at the top goes back to the top - by position, not pixels.
        effects: EditorView.scrollIntoView(Math.min(place.scroll, length), { y: 'start' }),
      })
    },
    save: () => options.onSave(),
    setWriting: (settings) => {
      view.dispatch({ effects: setWritingConfig.of(settings) })
    },
    setAuthors: (stored) => {
      view.dispatch({ effects: setAuthorRanges.of(fromStored(view.state.doc, stored)) })
    },
    getAuthors: () => toStored(view.state.doc, view.state.field(authorField)),
    insertAs: (author, text) => {
      const range = view.state.selection.main
      view.dispatch({
        changes: { from: range.from, to: range.to, insert: text },
        selection: { anchor: range.from + text.length },
        annotations: authorAnnotation.of(author),
        scrollIntoView: true,
        userEvent: 'input.paste',
      })
      view.focus()
    },
    markSelection: (author) => {
      if (view.state.selection.ranges.every((range) => range.empty)) return false
      view.dispatch({ annotations: authorAnnotation.of(author) })
      return true
    },
    toggleFold: () => toggleFoldAt(view, view.state.doc.lineAt(view.state.selection.main.head).number),
    foldAll: () => foldAll(view),
    unfoldAll: () => unfoldAll(view),
    getFolds: () => foldedLines(view.state),
    setFolds: (lines) => restoreFolds(view, lines),

    getActiveFormats: () => activeFormats(view.state),
    getState: () => view.state,
    coordsAt: (pos) => view.coordsAtPos(pos),

    setLivePreview: (on) => {
      view.dispatch({ effects: setLivePreview.of(on) })
    },

    setVim: (on) => {
      view.dispatch({ effects: vimMode.reconfigure(on ? vimExtension() : []) })
    },

    focus: () => view.focus(),
    undo: () => {
      undo(view)
    },
    redo: () => {
      redo(view)
    },
    openFind: (replace) => openFind(view, replace),
    destroy: () => view.destroy(),
  }
}

/**
 * CodeMirror's default keys, each stepping aside when a command is bound to
 * the same chord and can run right now.
 *
 * The editor sees a key before the window's command handler does, so its
 * defaults used to win and the command ran as well: ⌘⇧K (wikilink) also
 * deleted the line, ⌘/ (the shortcut sheet) also wrapped the line in a
 * comment, ⌥↑ moved the line twice. Checked on every press rather than once,
 * so a rebinding in Settings takes effect without rebuilding any editor.
 */
function yieldToCommands(bindings: readonly KeyBinding[]): KeyBinding[] {
  const owned = (key: string): boolean =>
    commands.usersOf(normalizeChord(key.replace(/-(?!$)/g, '+'))).some((id) => commands.get(id)?.isAvailable?.() ?? true)
  type Run = NonNullable<KeyBinding['run']>
  const wrap =
    (key: string, run: Run): Run =>
    (view) =>
      owned(key) ? false : run(view)
  return bindings.map((binding) => {
    const key = binding.mac ?? binding.key
    if (key === undefined) return binding
    const out: KeyBinding = { ...binding }
    if (binding.run !== undefined) out.run = wrap(key, binding.run)
    if (binding.shift !== undefined) out.shift = wrap(`Shift-${key}`, binding.shift)
    return out
  })
}
