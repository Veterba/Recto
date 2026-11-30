import { useLayoutEffect, useState } from 'react'
import { commands } from '../../../app/commands'
import { Icon } from '../../../ui/Icon'
import { Tip } from '../../../ui/Tip'
import { fuzzyFilter } from '../../../ui/fuzzy'
import { writeLink } from '../../../app/link-writer'
import { isChatMedia } from '../chat-pictures'
import { MediaThumb } from './ChatPictures'
import { GlassMenu } from './GlassMenu'
import { ModelChip } from './ModelMenu'

/**
 * The composer: a glass capsule floating over the bottom of the conversation,
 * as wide as the message column - [+], the text, the model, Send. It grows
 * with the text to about eight lines, turning from a capsule into a rounded
 * card, then scrolls. What keeps Send off (no model, Ollama down, a model
 * loading) is one muted line just above it.
 *
 * Typing `[[` lists notes to link, as in the editor. A picture pasted in (or
 * dropped on the chat - its drop target is the whole chat, usePictureDrop)
 * waits above the text, with ✕, and goes with the message.
 */

export type NoteCandidate = { path: string; name: string; folder: string }

/** About eight lines of text, then the field scrolls. */
const MAX_HEIGHT = 8 * 22 + 16
/** Taller than one line: the capsule becomes a card. */
const ONE_LINE = 44

const OPEN_LINK = /\[\[([^\]\n]*)$/

type Props = {
  draft: string
  onDraft: (text: string) => void
  placeholder: string
  /** An answer is coming: Send is Stop. */
  busy: boolean
  /** An answer is coming: Esc stops it, and so does a Stop beside Send while a next question is typed. */
  answering?: boolean
  /** The model can answer: Send works. */
  canSend: boolean
  onSend: () => void
  onStop: () => void
  onNewTopic: () => void
  status: React.ReactNode
  model: string
  modelMenu: (close: () => void) => React.ReactElement
  notes: () => readonly NoteCandidate[]
  inputRef: React.RefObject<HTMLTextAreaElement | null>
  onFocus: () => void
  onBlur: () => void
  /** For snapshots: a menu open from the start. */
  initialMenu?: 'plus' | 'model' | null
  /** Pictures waiting to go with the message (vault paths), and what takes new ones; none: pictures are not taken here. */
  pictures?: readonly string[]
  onPictures?: (files: File[]) => void
  onRemovePicture?: (path: string) => void
}

const mediaOf = (list: FileList | undefined | null): File[] => [...(list ?? [])].filter(isChatMedia)

export function Composer(props: Props): React.ReactElement {
  const { draft, onDraft, busy, canSend, inputRef } = props
  const [menu, setMenu] = useState<'plus' | 'model' | null>(props.initialMenu ?? null)
  const [multi, setMulti] = useState(false)
  const [link, setLink] = useState<{ query: string; active: number } | null>(null)

  // Fit the field to its text: on typing, and when the draft is cleared on send.
  useLayoutEffect(() => {
    const field = inputRef.current
    if (field === null) return
    field.style.height = 'auto'
    field.style.height = `${Math.min(MAX_HEIGHT, field.scrollHeight)}px`
    setMulti(field.scrollHeight > ONE_LINE)
  }, [draft, inputRef])

  const matches = link === null ? [] : fuzzyFilter(link.query, props.notes(), (n) => n.name).slice(0, 8)

  /** Look for an open `[[` before the caret. */
  const checkLink = (field: HTMLTextAreaElement): void => {
    const open = OPEN_LINK.exec(field.value.slice(0, field.selectionStart))
    setLink(open === null ? null : { query: open[1] ?? '', active: 0 })
  }

  /** A note picked after `[[`: linked as Obsidian links it from no note - its name, or its path when another note has the name. */
  const acceptLink = (note: { path: string }): void => {
    const field = inputRef.current
    if (field === null) return
    const caret = field.selectionStart
    const link = writeLink(note.path, '', props.notes(), { markdown: false })
    const before = field.value.slice(0, caret).replace(OPEN_LINK, () => link)
    const after = field.value.slice(caret).replace(/^\]\]/, '')
    onDraft(before + after)
    setLink(null)
    requestAnimationFrame(() => {
      field.focus()
      field.setSelectionRange(before.length, before.length)
    })
  }

  const pictures = props.pictures ?? []
  const something = draft.trim() !== '' || pictures.length > 0
  const send = (): void => {
    if (busy) props.onStop()
    else if (canSend && something) props.onSend()
  }
  const take = props.onPictures

  return (
    <div className="composer">
      <div className="composer__inner">
        {props.status}
        {menu === 'plus' && (
          <GlassMenu
            className="plus-menu"
            label="Add"
            onClose={() => setMenu(null)}
            entries={[
              {
                kind: 'item',
                key: 'link',
                label: 'Link a note',
                mark: '[[',
                run: () => {
                  setMenu(null)
                  const field = inputRef.current
                  if (field === null) return
                  const caret = field.selectionStart
                  const next = `${draft.slice(0, caret)}[[${draft.slice(caret)}`
                  onDraft(next)
                  setLink({ query: '', active: 0 })
                  requestAnimationFrame(() => {
                    field.focus()
                    field.setSelectionRange(caret + 2, caret + 2)
                  })
                },
              },
              {
                kind: 'item',
                key: 'topic',
                label: 'New topic',
                mark: '+',
                right: commands.label('vault:new-note') ?? '',
                run: () => {
                  setMenu(null)
                  props.onNewTopic()
                },
              },
            ]}
          />
        )}
        {menu === 'model' && props.modelMenu(() => setMenu(null))}
        {link !== null && matches.length > 0 && (
          <div className="glass-menu glass-surface link-menu" role="listbox" aria-label="Notes">
            {matches.map(({ item }, i) => (
              <button
                key={item.path}
                className={`glass-menu__item${i === link.active ? ' is-active' : ''}`}
                role="option"
                aria-selected={i === link.active}
                onMouseDown={(event) => {
                  event.preventDefault()
                  acceptLink(item)
                }}
              >
                <span className="glass-menu__label">
                  <b>{item.name}</b>
                  {item.folder !== '' && <span>{item.folder}</span>}
                </span>
              </button>
            ))}
          </div>
        )}
        {pictures.length > 0 && (
          <div className="composer__pictures" aria-label="Pictures to send">
            {pictures.map((path) => (
              <span key={path} className="composer__picture">
                <MediaThumb path={path} />
                <button aria-label="Remove the picture" onClick={() => props.onRemovePicture?.(path)}>
                  <Icon name="x" size={12} strokeWidth={2.4} />
                </button>
              </span>
            ))}
          </div>
        )}
        <div className={`composer__capsule glass-surface${multi || pictures.length > 0 ? ' is-multi' : ''}`}>
          <Tip label="Add" placement="top">
            <button
              className={`composer__plus${menu === 'plus' ? ' is-open' : ''}`}
              data-menu-anchor=""
              aria-haspopup="menu"
              aria-expanded={menu === 'plus'}
              onClick={() => setMenu((m) => (m === 'plus' ? null : 'plus'))}
            >
              <Icon name="plus" size={18} strokeWidth={2} />
            </button>
          </Tip>
          <textarea
            ref={inputRef}
            className="composer__input"
            rows={1}
            value={draft}
            placeholder={props.placeholder}
            aria-label="Message"
            onFocus={props.onFocus}
            onBlur={() => {
              props.onBlur()
              setLink(null)
            }}
            onChange={(event) => {
              onDraft(event.target.value)
              checkLink(event.target)
            }}
            onKeyDown={(event) => {
              event.stopPropagation()
              if (link !== null && matches.length > 0) {
                if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                  event.preventDefault()
                  const step = event.key === 'ArrowDown' ? 1 : -1
                  setLink({ ...link, active: (link.active + step + matches.length) % matches.length })
                  return
                }
                if (event.key === 'Enter' || event.key === 'Tab') {
                  event.preventDefault()
                  const pick = matches[link.active]
                  if (pick !== undefined) acceptLink(pick.item)
                  return
                }
                if (event.key === 'Escape') {
                  event.preventDefault()
                  setLink(null)
                  return
                }
              }
              if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault()
                if (!busy) send()
              }
              if (event.key === 'Escape' && (busy || props.answering === true)) props.onStop()
            }}
            onSelect={(event) => checkLink(event.currentTarget)}
            onPaste={(event) => {
              const files = mediaOf(event.clipboardData.files)
              if (take === undefined || files.length === 0) return
              event.preventDefault()
              take(files)
            }}
          />
          <ModelChip model={props.model} open={menu === 'model'} onToggle={() => setMenu((m) => (m === 'model' ? null : 'model'))} />
          {props.answering === true && !busy && (
            // Typing the next question while an answer comes: Send queues it, and the answer can still be stopped.
            <Tip label="Stop" shortcut="Esc" placement="top">
              <button className="composer__send is-stop" aria-label="Stop" onClick={props.onStop}>
                <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                  <rect x="5" y="5" width="14" height="14" rx="2.5" />
                </svg>
              </button>
            </Tip>
          )}
          <Tip
            label={busy ? 'Stop' : 'Send'}
            shortcut={busy ? 'Esc' : 'Enter'}
            hint={busy ? undefined : 'Shift+Enter for a new line'}
            placement="top"
          >
            <button
              className={`composer__send${busy ? ' is-stop' : ''}`}
              aria-label={busy ? 'Stop' : 'Send'}
              disabled={!busy && (!canSend || !something)}
              onClick={send}
            >
              {busy ? (
                <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                  <rect x="5" y="5" width="14" height="14" rx="2.5" />
                </svg>
              ) : (
                <Icon name="arrow-up" size={17} strokeWidth={2.3} />
              )}
            </button>
          </Tip>
        </div>
      </div>
    </div>
  )
}
