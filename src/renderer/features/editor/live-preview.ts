import { codeRanges, inCode } from './code-ranges'
import { highlightsIn } from './highlights'
import { syntaxTree } from '@codemirror/language'
import { writingConfig } from './writing'
import { Compartment, RangeSetBuilder, StateEffect, type Extension } from '@codemirror/state'
import { EmbedWidget, embedPath, FootnoteWidget, MathWidget } from './rich-widgets'
import { onVaultFiles } from '../../app/vault-url'
import { CalloutHeader } from './callout-widget'
import { Decoration, EditorView, ViewPlugin, type DecorationSet, type ViewUpdate } from '@codemirror/view'
import { livePreviewEnabled, isLivePreviewOn, setLivePreview } from './live-preview-state'
import { bullet, mdLink, hidden, TaskBox, ImageWidget, LinkLabel } from './live-preview-widgets'
import { blockHiding } from './block-hiding'
import { inlineTag, InlineHtmlWidget } from './html-blocks'
import { linkKindOf, onLinkKinds } from '../../app/link-kinds'
import { aliasOf, WIKILINK } from '@shared/link-syntax'

/** The boards' link icons changed (a card moved, a board was made): redraw the links. */
const linkKindsChanged = StateEffect.define<null>()
/** The vault's file list changed (read at first, a file added or renamed): pictures find their files again. */
const filesChanged = StateEffect.define<null>()

/**
 * Live Preview: the markdown markers are hidden until the cursor reaches them.
 *
 * The document is never rewritten. Everything here is a *view* decoration, so
 * the file on disk stays exactly what was typed - this is the whole argument for
 * CodeMirror over a rich-text model, and Live Preview is where that argument
 * gets cashed.
 *
 * The one rule that makes it usable, and the one most clones get wrong:
 * **a line that the selection touches shows its raw syntax.** Otherwise the
 * markers you need to edit are the markers you cannot see.
 */

/** Markdown syntax node names whose marker text should be hidden. */
const MARKERS = new Set([
  'HeaderMark',
  'EmphasisMark',
  'StrikethroughMark',
  'CodeMark',
  'QuoteMark',
  'LinkMark',
  'URL',
  // `%%` around a comment: the comment itself stays, dimmed, the way Obsidian's
  // Live Preview shows it.
  'CommentMark',
])

const IMAGE = /!\[([^\]]*)\]\(([^)\s]+)\)/g
/** `![[target|size]]`; in a table the pipe is `\|`. */
const EMBED = /!\[\[([^\]|]+?)\\?(?:\|([^\]]+))?\]\]/g
/** `> [!type]` with an optional fold sign and title. */
export const CALLOUT_HEAD = /^(\s*>\s*)\[!([\w-]+)\]([+-]?)(.*)$/
const TASK = /^(\s*[-*+]\s+)(\[[ xX]\])/
/**
 * `[text](a path with spaces.md)`.
 *
 * CommonMark says a destination with a space in it must be escaped or wrapped
 * in `<>`, so the grammar does not see this as a link at all - but it is what
 * people type, and Obsidian follows it. Handled here, the way wikilinks and
 * tasks are, and only for the spaced case: anything the grammar does recognise
 * is left to it.
 */
const LOOSE_LINK = /(?<!!)\[([^\]\n]+)\]\(([^)\n]*\s[^)\n]*)\)/g

/**
 * Line numbers the selection touches. Those lines are left raw - unless the
 * view is read-only: nobody is editing there, so every line is rendered.
 */
function activeLines(view: EditorView): Set<number> {
  const lines = new Set<number>()
  if (!view.state.facet(EditorView.editable)) return lines
  for (const range of view.state.selection.ranges) {
    const from = view.state.doc.lineAt(range.from).number
    const to = view.state.doc.lineAt(range.to).number
    for (let n = from; n <= to; n++) lines.add(n)
  }
  return lines
}

function build(view: EditorView, unresolved: ReadonlySet<string>): DecorationSet {
  if (!isLivePreviewOn(view)) return Decoration.none

  const active = activeLines(view)
  const focus = view.state.field(writingConfig, false)?.focus ?? false
  const head = view.state.selection.main.head
  type Range = { from: number; to: number; deco: Decoration }
  const ranges: Range[] = []

  for (const { from, to } of view.visibleRanges) {
    // --- syntax markers, from the grammar --------------------------------
    syntaxTree(view.state).iterate({
      from,
      to,
      enter: (node) => {
        // Blocks the block field renders whole: nothing inside them should be
        // decorated separately.
        if (node.name === 'MathBlock' || node.name === 'Table' || node.name === 'FencedCode') return false

        if (node.name === 'InlineMath' || node.name === 'FootnoteRef') {
          /*
           * In focus mode the cursor has to be INSIDE the formula, not merely
           * on its line, before the `$...$` comes back.
           *
           * Focus mode moves the cursor down the note a line at a time, and
           * with the ordinary line rule every line it landed on turned its
           * maths into source: the one line you are meant to be reading was
           * the one written in LaTeX. Standing in the formula is still how you
           * edit it.
           */
          const reveal = focus ? head >= node.from && head <= node.to : active.has(view.state.doc.lineAt(node.from).number)
          if (reveal) return false
          const text = view.state.doc.sliceString(node.from, node.to)
          if (node.name === 'InlineMath') {
            const display = text.startsWith('$$')
            const tex = text.slice(display ? 2 : 1, text.length - (display ? 2 : 1))
            // Alone on its line, `$$…$$` is a formula of its own, centred, as Obsidian draws it.
            const alone = display && view.state.doc.lineAt(node.from).text.trim() === text
            ranges.push({ from: node.from, to: node.to, deco: Decoration.replace({ widget: new MathWidget(tex, display, alone) }) })
          } else {
            ranges.push({ from: node.from, to: node.to, deco: Decoration.replace({ widget: new FootnoteWidget(text.slice(2, -1)) }) })
          }
          return false
        }

        if (node.name === 'HTMLTag') {
          // `<br>`, `<sup>…</sup>`, `<sub>…</sub>`, `<kbd>…</kbd>` render in place,
          // sanitised; the pair must close on the same line, or it stays source.
          const line = view.state.doc.lineAt(node.from)
          if (active.has(line.number)) return
          const tag = inlineTag(view.state.doc.sliceString(node.from, node.to))
          if (tag === null || tag.closing) return
          let end = node.to
          if (tag.name !== 'br') {
            const close = new RegExp(`</${tag.name}\\s*>`, 'i').exec(line.text.slice(node.to - line.from))
            if (close === null) return
            end = node.to + close.index + close[0].length
          }
          ranges.push({
            from: node.from,
            to: end,
            deco: Decoration.replace({ widget: new InlineHtmlWidget(view.state.doc.sliceString(node.from, end)) }),
          })
          return
        }

        if (node.name === 'ListMark') {
          if (active.has(view.state.doc.lineAt(node.from).number)) return
          // Only unordered lists. `1.` is content - renumbering it as a dot
          // would lose the one thing an ordered list is for.
          if (!/^[-*+]$/.test(view.state.doc.sliceString(node.from, node.to))) return
          // A task's dash is hidden below, for its checkbox: a dot here too
          // drew a bullet AND a box, where Obsidian shows only the box.
          if (TASK.test(view.state.doc.lineAt(node.from).text)) return
          // The space after the marker goes too, so the dot's box stands for
          // exactly `- ` and the item's hanging indent has one width to match
          // rather than a dot plus a stray space that only shows on the first
          // row.
          const after = view.state.doc.sliceString(node.to, node.to + 1)
          ranges.push({ from: node.from, to: after === ' ' ? node.to + 1 : node.to, deco: bullet })
          return
        }
        if (node.name === 'Link' && !active.has(view.state.doc.lineAt(node.from).number)) {
          // `[text](target)`: mark the text, and keep walking so the brackets
          // and the URL are hidden by the marker rule below.
          const whole = view.state.doc.sliceString(node.from, node.to)
          const close = whole.indexOf('](')
          const end = whole.lastIndexOf(')')
          // A label with its own markup - `[**bold**](x)` - keeps the emphasis
          // hiding it would otherwise swallow: this mark spans the whole label,
          // and the builder drops anything that falls inside it. Such a link is
          // still clickable; the handler finds it in the syntax tree instead.
          const plainLabel = !/[*_`~=[\]]/.test(whole.slice(1, close))
          if (close > 1 && end > close && plainLabel) {
            ranges.push({
              from: node.from + 1,
              to: node.from + close,
              deco: mdLink(whole.slice(close + 2, end).trim()),
            })
          }
        }
        // `URL` is hidden as the target of `[text](url)` and `![alt](url)`. A bare address - on a line of
        // its own, after words, or in `<...>` - is the same node outside a link: hidden, it was gone,
        // nothing left to select or copy. It stays text, drawn as a link, as Obsidian draws it.
        if (node.name === 'URL') {
          const parent = node.node.parent?.name
          if (parent !== 'Link' && parent !== 'Image') {
            ranges.push({ from: node.from, to: node.to, deco: mdLink(view.state.doc.sliceString(node.from, node.to)) })
            return
          }
        }
        if (!MARKERS.has(node.name)) return
        if (active.has(view.state.doc.lineAt(node.from).number)) return
        if (node.to <= node.from) return

        // A heading's '##' is followed by a space that should go too, or the
        // text starts one column in from the margin.
        let end = node.to
        if (node.name === 'HeaderMark' || node.name === 'QuoteMark') {
          const next = view.state.doc.sliceString(node.to, node.to + 1)
          if (next === ' ') end = node.to + 1
        }
        ranges.push({ from: node.from, to: end, deco: hidden })
      },
    })

    // --- wikilinks and tasks, which the grammar does not know ------------
    const startLine = view.state.doc.lineAt(from).number
    const endLine = view.state.doc.lineAt(to).number
    const code = codeRanges(view.state, from, to)

    for (let n = startLine; n <= endLine; n++) {
      if (active.has(n)) continue
      const line = view.state.doc.line(n)
      const lineStart = ranges.length

      const task = TASK.exec(line.text)
      if (task?.[1] !== undefined && task[2] !== undefined) {
        const boxFrom = line.from + task[1].length
        // The `- ` goes too. A checkbox already reads as a list item, so the
        // dash beside it is a second bullet for the same thing - and it left a
        // gap to the left of every box.
        const indent = task[1].length - task[1].trimStart().length
        ranges.push({ from: line.from + indent, to: boxFrom, deco: hidden })
        ranges.push({
          from: boxFrom,
          to: boxFrom + task[2].length,
          deco: Decoration.replace({
            widget: new TaskBox(task[2] !== '[ ]', boxFrom),
          }),
        })
      }

      // `==highlight==` is not in the markdown grammar, so the markers have to
      // be hidden here by hand. The highlight itself is painted in blocks.ts,
      // which runs in Source mode too.
      // Images before wikilinks: `![alt](x)` contains no [[ ]], but matching
      // it first keeps the overlap rule from dropping it.
      for (const match of line.text.matchAll(IMAGE)) {
        const start = line.from + (match.index ?? 0)
        ranges.push({
          from: start,
          to: start + match[0].length,
          deco: Decoration.replace({ widget: new ImageWidget(match[2] ?? '', match[1] ?? '') }),
        })
      }

      for (const match of line.text.matchAll(LOOSE_LINK)) {
        const start = line.from + (match.index ?? 0)
        const label = match[1] ?? ''
        const href = (match[2] ?? '').trim()
        if (href === '') continue
        ranges.push({ from: start, to: start + 1, deco: hidden })
        ranges.push({ from: start + 1, to: start + 1 + label.length, deco: mdLink(href) })
        ranges.push({ from: start + 1 + label.length, to: start + match[0].length, deco: hidden })
      }

      // Obsidian's embed, `![[file]]` or `![[file|300]]`. Before the wikilink
      // pass: it contains a wikilink, and the longer range has to win.
      for (const match of line.text.matchAll(EMBED)) {
        const start = line.from + (match.index ?? 0)
        ranges.push({
          from: start,
          to: start + match[0].length,
          deco: Decoration.replace({ widget: new EmbedWidget(match[1]?.trim() ?? '', match[2]?.trim() ?? null, embedPath(view, match[1] ?? '')) }),
        })
      }

      // A callout's first line: `> [!note] Title` becomes an icon and a title.
      // The colour for the whole callout comes from blocks.ts, in both modes.
      const callout = CALLOUT_HEAD.exec(line.text)
      if (callout !== null) {
        const start = line.from + (callout[1]?.length ?? 0)
        ranges.push({
          from: start,
          to: line.to,
          deco: Decoration.replace({ widget: new CalloutHeader(callout[2] ?? 'note', (callout[4] ?? '').trim()) }),
        })
      }

      // The marks, and a colour's emoji with the opening ones (highlights.ts).
      for (const h of highlightsIn(line.text, line.from)) {
        ranges.push({ from: h.from, to: h.textFrom, deco: hidden })
        ranges.push({ from: h.textTo, to: h.to, deco: hidden })
      }

      for (const match of line.text.matchAll(WIKILINK)) {
        const start = line.from + (match.index ?? 0)
        const end = start + match[0].length
        const target = match[1]?.trim() ?? ''
        const alias = aliasOf(match[3])?.trim()
        // A canvas shows as its name, as Obsidian shows it; the text keeps `.canvas`.
        const label = alias !== undefined && alias !== '' ? alias : target.replace(/\.canvas$/i, '')
        const heading = match[2]?.trim() ?? ''
        ranges.push({
          from: start,
          to: end,
          deco: Decoration.replace({
            widget: new LinkLabel(label, unresolved.has(target.normalize('NFC').toLowerCase()), linkKindOf(target), `${target}${heading}`),
          }),
        })
      }

      // Nothing of this line's drawn over code: a fence's `- [ ]`, an inline `[[x]]`, stay as written.
      for (let i = ranges.length - 1; i >= lineStart; i--) if (inCode(code, ranges[i]!.from, ranges[i]!.to)) ranges.splice(i, 1)
    }
  }

  /**
   * Sorted, non-overlapping - and at the same start position, the LONGER range
   * wins.
   *
   * These are replacements, so the outermost one is the one that means
   * something. An image is the case that exposed it: the grammar contributes a
   * `LinkMark` covering the `![` at offset 0, and with shortest-first that
   * two-character marker was added before the widget covering the whole
   * `![alt](src)` - which was then dropped as overlapping, so images silently
   * never rendered.
   */
  ranges.sort((a, b) => a.from - b.from || b.to - a.to)
  const builder = new RangeSetBuilder<Decoration>()
  let lastTo = -1
  for (const range of ranges) {
    if (range.from < lastTo) continue
    // A replacement that crosses a line break is refused by CodeMirror when it
    // comes from a plugin - and it throws while the editor is being built,
    // which took the whole window down to a blank frame. The grammar can
    // produce one: inline maths, say, runs across lines inside one paragraph.
    // Such a range is left as source.
    if (range.to > view.state.doc.lineAt(range.from).to) continue
    builder.add(range.from, range.to, range.deco)
    lastTo = range.to
  }
  return builder.finish()
}

/**
 * @param getUnresolved reads the unresolved-target set from editor state, so
 * Live Preview and source mode agree on which links are broken.
 */
export function livePreview(getUnresolved: (view: EditorView) => ReadonlySet<string>): Extension {
  return [
    livePreviewEnabled,
    // The mode as a class, so CSS can tell the two apart - the active-line tint
    // belongs to Source mode only.
    EditorView.editorAttributes.compute([livePreviewEnabled], (state) => ({
      class: state.field(livePreviewEnabled) ? 'cm-live' : 'cm-source',
    })),
    blockHiding,
    ViewPlugin.fromClass(
      class {
        decorations: DecorationSet

        /** Links to boards and cards change their icon when a card moves, with no edit here. */
        private readonly offKinds: () => void
        private readonly offFiles: () => void

        constructor(view: EditorView) {
          this.decorations = build(view, getUnresolved(view))
          this.offKinds = onLinkKinds(() => view.dispatch({ effects: linkKindsChanged.of(null) }))
          this.offFiles = onVaultFiles(() => view.dispatch({ effects: filesChanged.of(null) }))
        }

        update(update: ViewUpdate): void {
          // Selection changes matter as much as document changes: moving the
          // cursor onto a line is what reveals its syntax.
          const toggled = update.transactions.some((tr) =>
            tr.effects.some((effect) => effect.is(setLivePreview) || effect.is(linkKindsChanged) || effect.is(filesChanged)),
          )
          if (update.docChanged || update.viewportChanged || update.selectionSet || toggled) {
            this.decorations = build(update.view, getUnresolved(update.view))
          }
        }

        destroy(): void {
          this.offKinds()
          this.offFiles()
        }
      },
      {
        decorations: (plugin) => plugin.decorations,
        // Hidden markers behave as one unit for cursor movement, so arrowing
        // through a heading does not stop inside invisible '##' characters.
        provide: (plugin) => EditorView.atomicRanges.of((view) => view.plugin(plugin)?.decorations ?? Decoration.none),
      },
    ),
  ]
}

/** Lets the mode be swapped at runtime without rebuilding the editor. */
export const livePreviewCompartment = new Compartment()
