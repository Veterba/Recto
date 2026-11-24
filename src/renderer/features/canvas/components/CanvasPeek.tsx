import { renderPeek } from '../../editor/components/MarkdownView'
import { NoteBodyEditor } from '../../editor/components/NoteBodyEditor'
import { Icon } from '../../../ui/Icon'

type Card = {
  id: string
  text: string
  /** The canvas the card is on, for the links written into it. */
  canvas: string
  onChange: (text: string) => void
  onOpenLink: (target: string) => void
  /** "Make it a note": the card's text becomes a note, the node that note. */
  onMakeNote: () => void
}

/**
 * A file opened from the canvas, beside it, as Notion's side peek: no tab of
 * its own, the canvas staying where it was. Links followed in it open in it
 * (`onOpen`); ↗ opens it as a page in the canvas's tab, ← there coming back.
 *
 * Or a text card, written in at a page's width: its text stays in the canvas
 * until "Make it a note" makes it a file. The bar says which of the two it is.
 */
export function CanvasPeek(
  props: { onClose: () => void } & (
    | { path: string; onOpen: (path: string) => void; onExpand: () => void }
    | { card: Card }
  ),
): React.ReactElement {
  const card = 'card' in props ? props.card : null
  return (
    <aside className={`canvas-peek${card !== null ? ' is-card' : ''}`} aria-label="Side peek">
      <header className="canvas-peek__bar">
        <button className="canvas-peek__button" aria-label="Close side peek" title="Close side peek" onClick={props.onClose}>
          <Icon name="chevrons-right" size={16} />
        </button>
        {card === null && 'onExpand' in props && (
          <button className="canvas-peek__button" aria-label="Open as a page" title="Open as a page" onClick={props.onExpand}>
            <Icon name="maximize" size={14} />
          </button>
        )}
        <span className="canvas-peek__kind">
          <Icon name={card !== null ? 'sticky-note' : 'file-text'} size={13} />
          {card !== null ? 'Card on this canvas' : 'Note'}
        </span>
        {card !== null && (
          <button className="btn btn--sm canvas-peek__make" onClick={card.onMakeNote}>
            <Icon name="file-plus" size={13} />
            Make it a note
          </button>
        )}
      </header>
      <div className="canvas-peek__body">
        {card !== null ? (
          <div className="canvas-peek__card">
            <NoteBodyEditor
              key={card.id}
              docKey={`canvas-peek:${card.id}`}
              value={card.text}
              placeholder="Write here…"
              onChange={card.onChange}
              linkSource={card.canvas}
              onOpenLink={(target) => card.onOpenLink(target)}
            />
          </div>
        ) : (
          'path' in props && (
            <div className="canvas-peek__leaf">{renderPeek(props.path, { onOpenPath: props.onOpen, onRenamed: props.onOpen })}</div>
          )
        )}
      </div>
    </aside>
  )
}
