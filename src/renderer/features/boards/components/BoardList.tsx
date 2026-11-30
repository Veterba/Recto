import { useCallback, useEffect, useState } from 'react'
import { NameWarning } from '../../../ui/NameWarning'
import type { BoardSummaryInfo } from '@shared/index-results'
import { IPC } from '@shared/ipc'
import { api } from '../../../app/api'
import { noteIndexChanged } from '../../../app/note-bus'
import { ContextMenu, useContextMenu, type MenuItem } from '../../../ui/ContextMenu'
import { Icon } from '../../../ui/Icon'
import { IconPicker, colourStyle, useTreeIcons } from '../../file-tree'
import { Tip } from '../../../ui/Tip'
import { fuzzyMatch } from '../../../ui/fuzzy'
import { boardMade, isBoardPath, refreshBoards, useBoards } from '../boards-store'
import { createBoard } from '../create-card'
import { requestBoardDelete } from './DeleteBoardDialog'
import { folderOf } from './NewCardPopover'

/**
 * The Tasks sidebar: the vault's boards, which are notes.
 *
 * Deliberately the same shape as the file tree next door — a list you pick
 * from — because Tasks is a workspace like Data, not a different kind of app.
 * Boards are notes in Recto/Boards/, which the Data tree hides, so this list
 * is where they are made, renamed, deleted and opened. A board's name is its
 * note's name: renaming it here renames the note and its folder.
 */

/** A failed copy (clipboard permission refused) is not worth a dialog. */
const copy = (text: string): void => void navigator.clipboard.writeText(text).catch(() => {})

type Props = {
  /** The board note on screen. */
  activeBoard: string | null
  /** The sidebar's search box, shared with the file tree next door. */
  query: string
  onOpen: (path: string) => void
  /** For "Copy full path". */
  vaultPath: string
  /** A board note was renamed: its tabs follow. */
  onRenamed: (from: string, to: string) => void
}

export function BoardList({ activeBoard, query, onOpen, vaultPath, onRenamed }: Props): React.ReactElement {
  const boards = useBoards()
  const [adding, setAdding] = useState(false)
  const [renaming, setRenaming] = useState<string | null>(null)
  /** The name being typed for a new or renamed board, for what to know about it. */
  const [typed, setTyped] = useState('')
  useEffect(() => setTyped(''), [renaming, adding])
  const [error, setError] = useState<string | null>(null)
  /** A new board's name that a note has: the name typed and the note that has it. */
  const [taken, setTaken] = useState<{ name: string; path: string } | null>(null)
  const contextMenu = useContextMenu<BoardSummaryInfo>()
  const icons = useTreeIcons()
  /** The board whose icon and colour are being picked, where its menu was. */
  const [picking, setPicking] = useState<{ path: string; at: { x: number; y: number } } | null>(null)
  const closePicker = useCallback(() => setPicking(null), [])

  const menuFor = (board: BoardSummaryInfo, at: { x: number; y: number }): MenuItem[] => [
    { kind: 'heading', label: 'This board' },
    { kind: 'item', label: 'Open', icon: 'square-kanban', run: () => onOpen(board.path) },
    { kind: 'item', label: 'Rename', icon: 'pencil', run: () => setRenaming(board.path) },
    { kind: 'item', label: 'Icon and colour…', icon: 'palette', run: () => setPicking({ path: board.path, at }) },
    { kind: 'item', label: 'Copy relative path', icon: 'copy', run: () => copy(board.path) },
    {
      kind: 'item',
      label: 'Copy full path',
      icon: 'clipboard-copy',
      run: () => copy(vaultPath === '' ? board.path : `${vaultPath}/${board.path}`),
    },
    { kind: 'item', label: 'Reveal in Finder', icon: 'external-link', run: () => void api.invoke(IPC.fsReveal, board.path) },
    { kind: 'separator' },
    { kind: 'item', label: 'Delete board…', icon: 'trash', danger: true, run: () => requestBoardDelete(board.path) },
  ]

  const add = async (name: string): Promise<void> => {
    const trimmed = name.trim()
    setAdding(false)
    if (trimmed === '') return
    const created = await createBoard(trimmed)
    if (!created.ok) {
      if ('exists' in created) {
        setError(null)
        setTaken({ name: trimmed, path: created.exists })
      } else setError(created.error)
      return
    }
    setError(null)
    setTaken(null)
    boardMade(created.path)
    onOpen(created.path)
  }

  const rename = async (board: BoardSummaryInfo, name: string): Promise<void> => {
    setRenaming(null)
    const trimmed = name.trim()
    if (trimmed === '' || trimmed === board.name) return
    const result = await api.invoke(IPC.boardsRename, board.path, trimmed)
    if (!result.ok) {
      setError(result.error)
      return
    }
    setError(null)
    // Listed at once: the index reads the moved folder a moment later.
    boardMade(result.path)
    onRenamed(board.path, result.path)
    noteIndexChanged()
    refreshBoards()
  }

  const trimmed = query.trim()
  const shown = trimmed === '' ? boards : boards.filter((board) => fuzzyMatch(trimmed, board.name) !== null)

  return (
    <div className="boards">
      {shown.map((board) => (
        <div
          className={`boards__row${board.path === activeBoard ? ' is-active' : ''}`}
          key={board.path}
          onContextMenu={(event) => contextMenu.open(event, board)}
        >
          {renaming === board.path ? (
            <input
              className="boards__rename"
              defaultValue={board.name}
              aria-label="Board name"
              autoFocus
              onChange={(event) => setTyped(event.target.value === board.name ? '' : event.target.value)}
              onBlur={(event) => void rename(board, event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') event.currentTarget.blur()
                if (event.key === 'Escape') setRenaming(null)
              }}
            />
          ) : (
            <>
              <button
                className="boards__name"
                title={board.path}
                onClick={() => onOpen(board.path)}
                onDoubleClick={() => setRenaming(board.path)}
              >
                <Icon name={icons[board.path]?.icon ?? 'square-kanban'} size={14} style={colourStyle(icons[board.path])} />
                <span className="boards__label">{board.name}</span>
              </button>
              <Tip label="Delete this board" hint="Asks about its cards">
                <button className="boards__remove" aria-label={`Delete ${board.name}`} onClick={() => requestBoardDelete(board.path)}>
                  <Icon name="x" size={12} />
                </button>
              </Tip>
            </>
          )}
        </div>
      ))}
      {renaming !== null && <NameWarning name={typed} />}

      {boards.length === 0 && !adding && (
        <p className="sidebar__empty">No boards yet. A board is a note; it opens in Obsidian's Kanban plugin too.</p>
      )}
      {boards.length > 0 && shown.length === 0 && <p className="sidebar__empty">No board matches “{trimmed}”.</p>}
      {error !== null && (
        <p className="sidebar__empty boards__error" role="alert">
          {error}
        </p>
      )}

      {taken !== null && !adding && (
        <div className="boards__taken" role="alert">
          <p className="sidebar__empty">
            A note “{taken.name}” already exists in {folderOf(taken.path)}.
          </p>
          <div className="boards__taken-choices">
            {isBoardPath(taken.path) && (
              <button
                className="btn btn--sm"
                onClick={() => {
                  setTaken(null)
                  onOpen(taken.path)
                }}
              >
                Open that board
              </button>
            )}
            <button className="btn btn--ghost btn--sm" onClick={() => setAdding(true)}>
              Choose another name
            </button>
          </div>
        </div>
      )}

      {adding ? (
        <>
          <input
            className="boards__rename"
            defaultValue={taken?.name ?? ''}
            onFocus={(event) => event.currentTarget.select()}
            placeholder="Board name"
            aria-label="New board name"
            autoFocus
            onChange={(event) => setTyped(event.target.value)}
            onBlur={(event) => void add(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') event.currentTarget.blur()
              if (event.key === 'Escape') {
                setAdding(false)
                setTaken(null)
              }
            }}
          />
          <NameWarning name={typed} />
        </>
      ) : (
        <button className="boards__add" onClick={() => setAdding(true)}>
          <Icon name="plus" size={13} />
          New board
        </button>
      )}

      {contextMenu.menu !== null && (
        <ContextMenu items={menuFor(contextMenu.menu.subject, contextMenu.menu.at)} at={contextMenu.menu.at} onClose={contextMenu.close} />
      )}
      {picking !== null && <IconPicker path={picking.path} fallback="square-kanban" at={picking.at} onClose={closePicker} />}
    </div>
  )
}
