import { useCallback, useRef } from 'react'
import { commands } from '../commands'
import { SECTIONS, type SectionId } from '../sections'
import { Icon } from '../../ui/Icon'
import { Tip } from '../../ui/Tip'

/**
 * The whole left column: vault header, the three section tabs, a search box,
 * the section's list, and a footer.
 *
 * The section tabs live here rather than in a separate icon rail because
 * switching section switches the entire workspace - it is a mode change, and it
 * belongs at the top of the thing whose contents it changes.
 */

const SIDEBAR_MIN = 200
const SIDEBAR_MAX = 520

type Props = {
  vaultName: string
  activeSection: SectionId
  onSelectSection: (id: SectionId) => void
  query: string
  onQueryChange: (query: string) => void
  width: number
  onResize: (width: number) => void
  onNew: () => void
  /** Only the Data section has folders; omitted elsewhere. */
  onNewFolder?: (() => void) | undefined
  /**
   * One control, two meanings: with any folder open it closes them, with all of
   * them shut it opens them. Two buttons meant one of them was always the wrong
   * one to press, and the pair read as a single unlabelled glyph anyway.
   */
  onToggleFolders?: (() => void) | undefined
  foldersOpen?: boolean
  onTidy?: (() => void) | undefined
  onOpenArchive: () => void
  onOpenSettings: () => void
  onCollapse: () => void
  /**
   * Right-click on the panel itself - not on a row, which has its own menu -
   * opens the colour picker. A surface you can recolour should say so when you
   * ask it what it can do.
   */
  onThemePick: (at: { x: number; y: number }) => void
  children?: React.ReactNode
}

export function Sidebar({
  vaultName,
  activeSection,
  onSelectSection,
  query,
  onQueryChange,
  width,
  onResize,
  onNew,
  onNewFolder,
  onToggleFolders,
  foldersOpen = false,
  onTidy,
  onOpenArchive,
  onOpenSettings,
  onCollapse,
  onThemePick,
  children,
}: Props): React.ReactElement {
  const searchRef = useRef<HTMLInputElement | null>(null)

  const startDrag = useCallback(
    (ev: React.PointerEvent) => {
      ev.preventDefault()
      const startX = ev.clientX
      const startWidth = width

      const onMove = (move: PointerEvent): void => {
        // Never past a sliver of window: a 520px sidebar in a 720px window
        // leaves a column of note too narrow to read, and the only way back is
        // to drag a handle that is no longer where you expect it.
        const room = Math.max(SIDEBAR_MIN, Math.round(window.innerWidth * 0.45))
        onResize(Math.min(SIDEBAR_MAX, room, Math.max(SIDEBAR_MIN, startWidth + move.clientX - startX)))
      }
      const onUp = (): void => {
        window.removeEventListener('pointermove', onMove)
        window.removeEventListener('pointerup', onUp)
        document.body.classList.remove('is-resizing')
      }
      document.body.classList.add('is-resizing')
      window.addEventListener('pointermove', onMove)
      window.addEventListener('pointerup', onUp)
    },
    [width, onResize],
  )

  const section = SECTIONS.find((s) => s.id === activeSection) ?? SECTIONS[0]!

  return (
    <aside
      className="sidebar"
      style={{ width, ['--sidebar-w' as string]: `${width}px` }}
      aria-label="Sidebar"
      onContextMenu={(event) => {
        // Rows stop propagation for their own menus, so anything arriving here
        // is empty panel.
        event.preventDefault()
        onThemePick({ x: event.clientX, y: event.clientY })
      }}
    >
      <header className="sidebar__vault">
        <span className="sidebar__vault-name" title={vaultName}>
          {vaultName}
        </span>
        <Tip label="Hide sidebar" shortcut={commands.label('app:toggle-sidebar') ?? undefined}>
          <button className="icon-btn" onClick={onCollapse} aria-label="Hide sidebar">
            <Icon name="panel-left-close" size={15} />
          </button>
        </Tip>
      </header>

      <div className="segmented" role="tablist" aria-label="Workspace">
        {SECTIONS.map((item) => (
          <Tip key={item.id} label={item.label} shortcut={commands.label(`section:${item.id}`) ?? undefined} placement="top">
            <button
              role="tab"
              aria-selected={item.id === activeSection}
              className={`segmented__tab${item.id === activeSection ? ' is-active' : ''}`}
              onClick={() => onSelectSection(item.id)}
            >
              <Icon name={item.icon} size={17} />
              <span>{item.label}</span>
            </button>
          </Tip>
        ))}
      </div>

      <div className="sidebar__search">
        <Icon name="search" size={14} className="sidebar__search-icon" />
        <input
          ref={searchRef}
          className="sidebar__search-input"
          type="search"
          spellCheck={false}
          placeholder={section.searchPlaceholder}
          value={query}
          onChange={(ev) => onQueryChange(ev.target.value)}
          onKeyDown={(ev) => {
            ev.stopPropagation()
            if (ev.key === 'Escape') onQueryChange('')
          }}
        />
      </div>

      {/* Tools sit under the search rather than beside it: three controls
          crammed against a text field left none of them room to be read. */}
      {(onToggleFolders !== undefined || onTidy !== undefined) && (
        <div className="sidebar__tools">
          {onToggleFolders !== undefined && (
            <Tip label={foldersOpen ? 'Collapse all folders' : 'Expand all folders'} hint="Sidebar only — opens and closes nothing">
              <button
                className="tool-btn"
                onClick={onToggleFolders}
                aria-label={foldersOpen ? 'Collapse all folders' : 'Expand all folders'}
              >
                <Icon name={foldersOpen ? 'chevrons-down-up' : 'chevrons-up-down'} size={14} />
              </button>
            </Tip>
          )}

          <span className="sidebar__tools-gap" />

          {onTidy !== undefined && (
            <Tip label="Tidy" hint="File loose notes into folders — shows a preview first">
              <button className="tool-btn tool-btn--label" onClick={onTidy}>
                <Icon name="brush" size={14} />
                <span>Tidy</span>
              </button>
            </Tip>
          )}
        </div>
      )}

      <div className="sidebar__body">{children}</div>

      {/* One row, one button shape. The old version mixed labelled buttons with
          bare icons at two different sizes, which read as three separate bars
          crammed together. */}
      <footer className="sidebar__footer">
        {section.newLabel !== '' && (
          // ⌘N makes a note; in Tasks this button makes a card instead.
          <Tip
            label={`New ${section.newLabel.toLowerCase()}`}
            shortcut={section.id === 'data' ? (commands.label('vault:new-note') ?? undefined) : undefined}
          >
            <button className="footer-btn" onClick={onNew}>
              <Icon name="plus" size={15} />
              <span>{section.newLabel}</span>
            </button>
          </Tip>
        )}
        {onNewFolder !== undefined && (
          <Tip label="New folder" shortcut={commands.label('vault:new-folder') ?? undefined}>
            <button className="footer-btn" onClick={onNewFolder}>
              <Icon name="folder-plus" size={15} />
              <span>Folder</span>
            </button>
          </Tip>
        )}
        <span className="sidebar__footer-gap" />
        <Tip label="Archive" hint="Deleted notes, kept for 10 days">
          <button className="footer-btn footer-btn--icon" onClick={onOpenArchive} aria-label="Archive">
            <Icon name="archive" size={15} />
          </button>
        </Tip>
        <Tip label="Settings" shortcut={commands.label('app:settings') ?? undefined}>
          <button className="footer-btn footer-btn--icon" onClick={onOpenSettings} aria-label="Settings">
            <Icon name="settings" size={15} />
          </button>
        </Tip>
      </footer>

      <div className="sidebar__resize" role="separator" aria-orientation="vertical" aria-label="Resize sidebar" onPointerDown={startDrag} />
    </aside>
  )
}

/** The thin strip that brings the sidebar back when it is collapsed. */
export function SidebarStub({ onExpand }: { onExpand: () => void }): React.ReactElement {
  return (
    <div className="sidebar-stub">
      <Tip label="Show sidebar" shortcut={commands.label('app:toggle-sidebar') ?? undefined} placement="right">
        <button className="icon-btn" onClick={onExpand} aria-label="Show sidebar">
          <Icon name="panel-left-open" size={16} />
        </button>
      </Tip>
    </div>
  )
}
