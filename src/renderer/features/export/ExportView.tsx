import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { getDocument, GlobalWorkerOptions, type PDFDocumentProxy } from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import { IPC } from '@shared/ipc'
import { toDocx } from '@shared/export/docx'
import { toHtml } from '@shared/export/html'
import { PAPERS, roundedWords, STYLES, wordCount, type Document, type ExportOptions, type ExportStyle, type Paper, type Section } from '@shared/export/model'
import { chapters as chaptersOf, parseState, withShown, type Chapter, type ExportState } from '@shared/export/state'
import type { FileNode } from '@shared/vault'
import { api } from '../../app/api'
import { useNoteBus } from '../../app/note-bus'
import { ContextMenu, type MenuItem } from '../../ui/ContextMenu'
import { Icon } from '../../ui/Icon'
import { Toggle } from '../../ui/Toggle'
import { defaultOptions, forgetPictures, nameOf, notesOf, readPictures, readTexts, sectionOf, withCalendars, withEmbeds } from './build'
import './export.css'

/**
 * A note or a folder as a document: a manuscript or in Recto's look, saved as Word or PDF. One glass
 * tool bar - the formatting bar's own buttons - floats over the pages; a folder's notes are its
 * chapters, put in order and left out from there. The text is only ever edited in the note; the pages
 * follow it.
 *
 * The preview is the PDF itself - Chromium lays the printable page out (main/export.ts) and its pages
 * are drawn here - so what is shown is what is saved. Word lays the .docx out its own way, from the
 * same document (shared/export/docx.ts), so its page breaks can differ by a line or two.
 */

GlobalWorkerOptions.workerSrc = workerUrl

// The author and the style are kept for next time; nothing else depends on them.
const AUTHOR_KEY = 'export-author'
const STYLE_KEY = 'export-style'
const readKept = (key: string): string => {
  try {
    return window.localStorage.getItem(key) ?? ''
  } catch {
    return ''
  }
}
const keep = (key: string, value: string): void => {
  try {
    window.localStorage.setItem(key, value)
  } catch {
    // Not kept for next time.
  }
}
const readStyle = (): ExportStyle => (readKept(STYLE_KEY) === 'recto' ? 'recto' : 'manuscript')

/** The pages are drawn this wide and shown at most this wide; narrower when the pane is. */
const PAGE_PX = 760

/** A page: drawn once it comes near the screen, an empty sheet of its size until then. */
function Page({ pdf, number, ratio }: { pdf: PDFDocumentProxy; number: number; ratio: number }): React.ReactElement {
  const canvas = useRef<HTMLCanvasElement | null>(null)
  const sheet = useRef<HTMLDivElement | null>(null)
  const [near, setNear] = useState(false)
  useEffect(() => {
    const el = sheet.current
    if (el === null) return
    const watch = new IntersectionObserver(([entry]) => entry?.isIntersecting === true && setNear(true), { rootMargin: '1200px 0px' })
    watch.observe(el)
    return () => watch.disconnect()
  }, [])
  useEffect(() => {
    if (!near) return
    let cancelled = false
    let task: { cancel: () => void } | null = null
    void pdf.getPage(number).then((page) => {
      if (cancelled || canvas.current === null) return
      const base = page.getViewport({ scale: 1 })
      const viewport = page.getViewport({ scale: (PAGE_PX / base.width) * window.devicePixelRatio })
      // Drawn aside and copied over in one go: the page shown stays until its new one is ready, no blank flash.
      const off = document.createElement('canvas')
      off.width = viewport.width
      off.height = viewport.height
      const render = page.render({ canvas: off, viewport })
      task = render
      render.promise
        .then(() => {
          const el = canvas.current
          if (cancelled || el === null) return
          el.width = off.width
          el.height = off.height
          el.getContext('2d')?.drawImage(off, 0, 0)
        })
        .catch(() => undefined)
    })
    return () => {
      cancelled = true
      task?.cancel()
    }
  }, [pdf, number, near])
  return (
    <div ref={sheet} className="export__sheet" aria-label={`Page ${number}`} style={{ aspectRatio: ratio }}>
      <canvas ref={canvas} className="export__page" />
    </div>
  )
}

/** A folder's chapters: dragged into order, ticked in or out. */
function Chapters({ list, root, onChange }: { list: Chapter[]; root: string; onChange: (next: Chapter[]) => void }): React.ReactElement {
  const [dragging, setDragging] = useState<number | null>(null)
  const [before, setBefore] = useState<number | null>(null)
  const move = (from: number, to: number): void => {
    const next = [...list]
    const [moved] = next.splice(from, 1)
    next.splice(to > from ? to - 1 : to, 0, moved!)
    onChange(next)
  }
  return (
    <ol className="export__chapters" aria-label="Chapters">
      {list.map((c, i) => {
        const inner = c.path.slice(root.length + 1)
        const folder = inner.includes('/') ? inner.slice(0, inner.lastIndexOf('/')) : null
        return (
          <li
            key={c.path}
            className={`export__chapter${dragging === i ? ' is-dragging' : ''}${before === i ? ' is-drop-before' : ''}${before === list.length && i === list.length - 1 ? ' is-drop-after' : ''}`}
            draggable
            onDragStart={(ev) => {
              setDragging(i)
              ev.dataTransfer.effectAllowed = 'move'
            }}
            onDragOver={(ev) => {
              if (dragging === null) return
              ev.preventDefault()
              const box = ev.currentTarget.getBoundingClientRect()
              setBefore(ev.clientY < box.top + box.height / 2 ? i : i + 1)
            }}
            onDrop={(ev) => {
              ev.preventDefault()
              if (dragging !== null && before !== null && before !== dragging && before !== dragging + 1) move(dragging, before)
              setDragging(null)
              setBefore(null)
            }}
            onDragEnd={() => {
              setDragging(null)
              setBefore(null)
            }}
          >
            <Icon name="grip-vertical" size={13} className="export__chapter-grip" />
            <input
              type="checkbox"
              checked={c.included}
              aria-label={`Include ${nameOf(c.path)}`}
              onChange={() => onChange(list.map((x, j) => (j === i ? { ...x, included: !x.included } : x)))}
            />
            <span className={`export__chapter-name${c.included ? '' : ' is-out'}`}>{nameOf(c.path)}</span>
            {folder !== null && <span className="export__chapter-folder">{folder}</span>}
          </li>
        )
      })}
    </ol>
  )
}

export function ExportView({ path, roots }: { path: string; roots: () => readonly FileNode[]; leafId: string }): React.ReactElement {
  const folder = !path.toLowerCase().endsWith('.md')
  const [options, setOptions] = useState<ExportOptions>(() => ({ ...defaultOptions(path, 'a4', readStyle()), author: readKept(AUTHOR_KEY) }))
  // The paper is the Mac's region's; nothing is printed until it is known, so the preview is not laid out twice.
  const [paperKnown, setPaperKnown] = useState(false)
  const [state, setState] = useState<ExportState | null>(null)
  const [texts, setTexts] = useState<Map<string, string> | null>(null)
  /** `n`: how many times the pages were printed - a new set is in when it goes up. */
  const [pdf, setPdf] = useState<{ doc: PDFDocumentProxy; bytes: Uint8Array; n: number } | null>(null)
  const [printing, setPrinting] = useState(false)
  // A print still going after a moment (a long folder): only then is there a spinner - a quick one never shows it, nor leaves room for it.
  const [slow, setSlow] = useState(false)
  useEffect(() => {
    if (!printing) {
      setSlow(false)
      return
    }
    const timer = window.setTimeout(() => setSlow(true), 400)
    return () => window.clearTimeout(timer)
  }, [printing])
  const [busy, setBusy] = useState(false)
  const [said, setSaid] = useState<{ text: string; saved?: string } | null>(null)
  const [open, setOpen] = useState<'details' | 'chapters' | null>(null)
  // The style or paper menu of the narrow tool bar, opened under its button.
  const [pick, setPick] = useState<{ items: MenuItem[]; at: { x: number; y: number } } | null>(null)
  const { revision } = useNoteBus()
  const barRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    let live = true
    void api.invoke(IPC.exportPaper).then((paper) => {
      if (!live) return
      setOptions((o) => ({ ...o, paper }))
      setPaperKnown(true)
    })
    return () => {
      live = false
    }
  }, [])

  // The notes and the folder's saved chapters, read again when the vault changes (a rename moved them along).
  useEffect(() => {
    let live = true
    forgetPictures()
    void (async () => {
      const [saved, read] = await Promise.all([api.invoke(IPC.stateRead, 'export'), readTexts(notesOf(path, roots()))])
      if (!live) return
      setState(parseState(saved))
      setTexts(read)
    })()
    return () => {
      live = false
    }
  }, [path, roots, revision])

  const save = useCallback((next: ExportState) => {
    setState(next)
    void api.invoke(IPC.stateWrite, 'export', next)
  }, [])

  // The chapters now: a note's one, or a folder's saved order brought up to date with the notes there.
  const chapterList = useMemo<Chapter[] | null>(() => {
    if (texts === null || state === null) return null
    if (!folder) return texts.has(path) ? [{ path, text: '', included: true }] : []
    return chaptersOf([...texts.keys()], state.folders[path]?.chapters ?? [], (p) => texts.get(p) ?? '')
  }, [texts, state, folder, path])

  // Kept as it now is, when that differs from what was saved (a note new, gone, renamed elsewhere, edited).
  useEffect(() => {
    if (!folder || chapterList === null || state === null) return
    if (JSON.stringify(chapterList) === JSON.stringify(state.folders[path]?.chapters ?? [])) return
    save({ ...state, folders: { ...state.folders, [path]: { chapters: chapterList } } })
  }, [folder, chapterList, state, path, save])

  // The chapters' blocks, with the notes they embed put in and their calendars filled in (read, so not at once).
  const [sections, setSections] = useState<Section[] | null>(null)
  useEffect(() => {
    if (chapterList === null || texts === null) return
    let live = true
    void Promise.all(
      chapterList
        .filter((c) => c.included && c.missing !== true)
        .map(async (c) => {
          const section = sectionOf(c.path, texts.get(c.path) ?? '')
          // What could not be read stays as it is: an embed as its name, a calendar left out.
          const embedded = await withEmbeds(section.blocks, c.path).catch(() => section.blocks)
          return { ...section, blocks: await withCalendars(embedded).catch(() => embedded) }
        }),
    ).then((built) => live && setSections(built))
    return () => {
      live = false
    }
  }, [chapterList, texts])

  const doc: Document | null = useMemo(() => (sections === null || !paperKnown ? null : { options, sections }), [sections, options, paperKnown])

  // The preview printed again a moment after anything changes; the pages there stay until the new ones are ready.
  useEffect(() => {
    if (doc === null) return
    let live = true
    const timer = window.setTimeout(() => {
      setPrinting(true)
      void (async () => {
        const { urls } = await readPictures(doc)
        const printed = await api.invoke(IPC.exportPdf, toHtml(doc, (src) => urls.get(src) ?? null), false)
        if (!live) return
        if (!printed.ok) {
          setPrinting(false)
          setSaid({ text: `The preview could not be made: ${printed.error}` })
          return
        }
        // pdf.js takes its copy of the bytes away.
        const opened = await getDocument({ data: printed.data.slice() }).promise
        if (!live) return
        setPdf((prev) => ({ doc: opened, bytes: printed.data, n: (prev?.n ?? 0) + 1 }))
        setPrinting(false)
      })()
    }, typing.current ? 250 : 0)
    typing.current = false
    return () => {
      live = false
      window.clearTimeout(timer)
    }
  }, [doc])

  // A pop-over closes on a press outside the tool bar, or Escape.
  useEffect(() => {
    if (open === null) return
    const away = (ev: PointerEvent): void => {
      if (!(ev.target instanceof Node) || barRef.current?.contains(ev.target) !== true) setOpen(null)
    }
    const key = (ev: KeyboardEvent): void => {
      if (ev.key === 'Escape') setOpen(null)
    }
    window.addEventListener('pointerdown', away)
    window.addEventListener('keydown', key)
    return () => {
      window.removeEventListener('pointerdown', away)
      window.removeEventListener('keydown', key)
    }
  }, [open])

  // Typed into (title, author): printed once the typing pauses. Anything clicked: printed at once.
  const typing = useRef(false)
  const set = <K extends keyof ExportOptions>(key: K, value: ExportOptions[K]): void => {
    typing.current = key === 'title' || key === 'author'
    setOptions((o) => ({ ...o, [key]: value }))
    if (key === 'author' || key === 'style') keep(key === 'author' ? AUTHOR_KEY : STYLE_KEY, value as string)
  }

  const fileName = (options.title.trim() || nameOf(path)).replace(/[/\\:*?"<>|]/g, '-')
  const saved = (result: { ok: true; path: string | null } | { ok: false; error: string }): void => {
    if (!result.ok) setSaid({ text: `Not saved: ${result.error}` })
    else if (result.path !== null) setSaid({ text: `Saved as ${result.path.slice(result.path.lastIndexOf('/') + 1)}`, saved: result.path })
  }
  const saveWord = async (): Promise<void> => {
    if (doc === null) return
    setBusy(true)
    const { parts } = await readPictures(doc)
    saved(await api.invoke(IPC.exportSaveDocx, [...toDocx(doc, parts)], fileName))
    setBusy(false)
  }
  const savePdf = async (): Promise<void> => {
    if (doc === null) return
    setBusy(true)
    // Printed once more as the file to keep: the same pages, tagged and with an outline (see main/export.ts).
    const { urls } = await readPictures(doc)
    const printed = await api.invoke(IPC.exportPdf, toHtml(doc, (src) => urls.get(src) ?? null), true)
    if (!printed.ok) setSaid({ text: `Not saved: ${printed.error}` })
    else saved(await api.invoke(IPC.exportSavePdf, printed.data, fileName))
    setBusy(false)
  }

  const words = doc === null ? 0 : wordCount(doc)
  const pages = pdf?.doc.numPages ?? 0
  const tool = (active: boolean): string => `formatbar__btn export__tool${active ? ' is-active' : ''}`
  /** In a narrow pane a choice of two is one button with a menu (export.css shows it there instead of the pair). */
  const choice = <K extends 'style' | 'paper'>(key: K, all: Record<ExportOptions[K], { label: string }>, name: string): React.ReactElement => (
    <button
      className={`${tool(false)} export__narrow`}
      aria-label={`${name}: ${all[options[key]].label}`}
      aria-haspopup="menu"
      onClick={(ev) => {
        const r = ev.currentTarget.getBoundingClientRect()
        setOpen(null)
        setPick({
          at: { x: r.left, y: r.bottom + 6 },
          items: (Object.keys(all) as ExportOptions[K][]).map((v) => ({
            kind: 'item',
            label: all[v].label,
            ...(v === options[key] ? { icon: 'check' } : {}),
            run: () => set(key, v),
          })),
        })
      }}
    >
      {all[options[key]].label}
      <Icon name="chevron-down" size={13} />
    </button>
  )
  return (
    <div className="export">
      <div className="export__bar-row">
        <div
          ref={barRef}
          className="export__bar glass-surface"
          role="toolbar"
          aria-label="Export"
          // A click does not leave a button holding the keyboard, as in the formatting bar: closing a pop-over
          // with Escape left its button outlined. Tab still goes from button to button, outlined.
          onMouseDown={(ev) => {
            if ((ev.target as HTMLElement).closest('button') !== null) ev.preventDefault()
          }}
        >
          {choice('style', STYLES, 'Style')}
          <span role="radiogroup" aria-label="Style" className="export__group export__wide">
            {(Object.keys(STYLES) as ExportStyle[]).map((s) => (
              <button key={s} role="radio" aria-checked={options.style === s} className={tool(options.style === s)} onClick={() => set('style', s)}>
                {STYLES[s].label}
              </button>
            ))}
          </span>
          <span className="formatbar__sep" />
          {choice('paper', PAPERS, 'Paper')}
          <span role="radiogroup" aria-label="Paper" className="export__group export__wide">
            {(Object.keys(PAPERS) as Paper[]).map((p) => (
              <button key={p} role="radio" aria-checked={options.paper === p} className={tool(options.paper === p)} onClick={() => set('paper', p)}>
                {PAPERS[p].label}
              </button>
            ))}
          </span>
          <span className="formatbar__sep" />
          <button
            className={tool(options.titlePage)}
            aria-label="Title page"
            aria-pressed={options.titlePage}
            title="A title page before the text"
            onClick={() => set('titlePage', !options.titlePage)}
          >
            <Icon name="file-text" size={15} />
            <span className="export__label">Title page</span>
          </button>
          <span className="export__pop">
            <button className={tool(open === 'details')} aria-label="Details" title="Details" aria-expanded={open === 'details'} onClick={() => setOpen(open === 'details' ? null : 'details')}>
              <Icon name="sliders" size={15} />
              <span className="export__label">Details</span>
            </button>
            {open === 'details' && (
              <div className="export__panel" role="dialog" aria-label="Details">
                <p className="export__panel-head">Details</p>
                {/* The properties panel's rows (properties.css): the value in place, a field only on hover and while typing. */}
                <label className="export__row">
                  <span className="export__row-key">
                    <Icon name="type" size={14} />
                    Title
                  </span>
                  <input className="export__row-input" value={options.title} placeholder={nameOf(path)} onChange={(e) => set('title', e.target.value)} />
                </label>
                <label className="export__row">
                  <span className="export__row-key">
                    <Icon name="user-round" size={14} />
                    Author
                  </span>
                  <input className="export__row-input" value={options.author} placeholder="Empty" onChange={(e) => set('author', e.target.value)} />
                </label>
                {folder && (
                  <div className="export__row">
                    <span className="export__row-key">
                      <Icon name="list-tree" size={14} />
                      Chapter titles
                    </span>
                    <span className="export__row-end">
                      <Toggle small on={options.noteTitles} label="Each note’s name as a chapter heading" onChange={() => set('noteTitles', !options.noteTitles)} />
                    </span>
                  </div>
                )}
                <p className="export__panel-foot">
                  <Icon name="info" size={13} />
                  {STYLES[options.style].hint}
                </p>
              </div>
            )}
          </span>
          {folder && (
            <span className="export__pop">
              <button className={tool(open === 'chapters')} aria-label="Chapters" title="Chapters" aria-expanded={open === 'chapters'} onClick={() => setOpen(open === 'chapters' ? null : 'chapters')}>
                <Icon name="list-ordered" size={15} />
                <span className="export__label">Chapters</span>
              </button>
              {open === 'chapters' && chapterList !== null && state !== null && (
                <div className="export__panel export__panel--chapters" role="dialog" aria-label="Chapters">
                  <p className="export__panel-head">
                    Chapters
                    <span className="export__panel-note">drag to reorder</span>
                  </p>
                  {chapterList.every((c) => c.missing === true) ? (
                    <p className="export__hint">No notes in this folder.</p>
                  ) : (
                    <Chapters
                      list={chapterList.filter((c) => c.missing !== true)}
                      root={path}
                      onChange={(list) => save({ ...state, folders: { ...state.folders, [path]: { chapters: withShown(chapterList, list) } } })}
                    />
                  )}
                </div>
              )}
            </span>
          )}
          <span className="formatbar__sep" />
          <span className="export__count" role="status">
            {pdf === null ? (
              'Laying out…'
            ) : (
              <>
                {pages} {pages === 1 ? 'page' : 'pages'}
                <span className="export__words"> · {roundedWords(words).toLocaleString()} words</span>
              </>
            )}
            {slow && pdf !== null && <Icon name="loader" size={12} className="export__spin" />}
          </span>
          <button className="formatbar__btn export__tool export__save" aria-label="Save as Word" disabled={busy || doc === null} onClick={() => void saveWord()}>
            Word
          </button>
          <button className="formatbar__btn export__tool export__save" aria-label="Save as PDF" disabled={busy || doc === null} onClick={() => void savePdf()}>
            PDF
          </button>
        </div>
        {pick !== null && <ContextMenu items={pick.items} at={pick.at} onClose={() => setPick(null)} />}
        {said !== null && (
          <p className="export__said glass-surface" role="status">
            {said.text}
            {said.saved !== undefined && (
              <button className="btn btn--sm" onClick={() => void api.invoke(IPC.exportReveal, said.saved!)}>
                Show in Finder
              </button>
            )}
            <button className="export__said-close" aria-label="Dismiss" onClick={() => setSaid(null)}>
              <Icon name="x" size={12} />
            </button>
          </p>
        )}
      </div>
      <div className="export__preview" aria-label="Preview" data-printed={pdf?.n ?? 0}>
        {pdf !== null && Array.from({ length: pdf.doc.numPages }, (_, i) => <Page key={i} pdf={pdf.doc} number={i + 1} ratio={PAPERS[options.paper].width / PAPERS[options.paper].height} />)}
      </div>
    </div>
  )
}
