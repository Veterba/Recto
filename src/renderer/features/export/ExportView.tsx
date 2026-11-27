import { useEffect, useMemo, useRef, useState } from 'react'
import { getDocument, GlobalWorkerOptions, type PDFDocumentProxy } from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import { IPC } from '@shared/ipc'
import { toDocx } from '@shared/export/docx'
import { toHtml } from '@shared/export/html'
import { PAPERS, roundedWords, STYLES, wordCount, type Document, type ExportOptions, type ExportStyle, type Paper, type Section } from '@shared/export/model'
import type { FileNode } from '@shared/vault'
import { api } from '../../app/api'
import { useNoteBus } from '../../app/note-bus'
import { NavArrows } from '../../app/components/NavArrows'
import { Icon } from '../../ui/Icon'
import { Toggle } from '../../ui/Toggle'
import { defaultOptions, nameOf, notesOf, readPictures, readSections } from './build'
import './export.css'

/**
 * A note or a folder as a document: a manuscript or in Recto's look, previewed
 * page by page and saved as Word or PDF. The preview is the PDF itself - Chromium lays the
 * printable page out (main/export.ts) and its pages are drawn here - so what
 * is shown is what is saved; Word lays the .docx out again its own way, from
 * the same document (shared/export/docx.ts), so its page breaks can differ by
 * a line or two.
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

function Page({ pdf, number, width }: { pdf: PDFDocumentProxy; number: number; width: number }): React.ReactElement {
  const canvas = useRef<HTMLCanvasElement | null>(null)
  useEffect(() => {
    let cancelled = false
    let task: { cancel: () => void } | null = null
    void pdf.getPage(number).then((page) => {
      if (cancelled || canvas.current === null) return
      const base = page.getViewport({ scale: 1 })
      const scale = (width / base.width) * window.devicePixelRatio
      const viewport = page.getViewport({ scale })
      const el = canvas.current
      el.width = viewport.width
      el.height = viewport.height
      // As wide as asked, narrower when the pane is (export.css): the height follows the canvas's own proportions.
      el.style.width = `${width}px`
      const render = page.render({ canvas: el, viewport })
      task = render
      render.promise.catch(() => undefined)
    })
    return () => {
      cancelled = true
      task?.cancel()
    }
  }, [pdf, number, width])
  return <canvas ref={canvas} className="export__page" aria-label={`Page ${number}`} />
}

export function ExportView({ path, roots, leafId }: { path: string; roots: () => readonly FileNode[]; leafId: string }): React.ReactElement {
  const folder = !path.toLowerCase().endsWith('.md')
  const [options, setOptions] = useState<ExportOptions>(() => ({ ...defaultOptions(path, 'a4', readStyle()), author: readKept(AUTHOR_KEY) }))
  // The paper is the Mac's region's; nothing is printed until it is known, so the preview is not laid out twice.
  const [paperKnown, setPaperKnown] = useState(false)
  const [sections, setSections] = useState<Section[] | null>(null)
  const [pdf, setPdf] = useState<{ doc: PDFDocumentProxy; bytes: Uint8Array } | null>(null)
  const [busy, setBusy] = useState(false)
  const [said, setSaid] = useState<{ text: string; saved?: string } | null>(null)
  const { revision } = useNoteBus()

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

  // The notes, read again when the vault changes.
  useEffect(() => {
    let live = true
    void readSections(notesOf(path, roots())).then((read) => live && setSections(read))
    return () => {
      live = false
    }
  }, [path, roots, revision])

  const doc: Document | null = useMemo(() => (sections === null || !paperKnown ? null : { options, sections }), [options, sections, paperKnown])

  // The preview printed again a moment after the options or the notes change.
  useEffect(() => {
    if (doc === null) return
    let live = true
    const timer = window.setTimeout(() => {
      void (async () => {
        const { urls } = await readPictures(doc)
        const printed = await api.invoke(IPC.exportPdf, toHtml(doc, (src) => urls.get(src) ?? null))
        if (!live) return
        if (!printed.ok) {
          setSaid({ text: `The preview could not be made: ${printed.error}` })
          return
        }
        // pdf.js takes its copy of the bytes away; the PDF saved is this one.
        const opened = await getDocument({ data: printed.data.slice() }).promise
        if (live) setPdf({ doc: opened, bytes: printed.data })
      })()
    }, 300)
    return () => {
      live = false
      window.clearTimeout(timer)
    }
  }, [doc])

  const set = <K extends keyof ExportOptions>(key: K, value: ExportOptions[K]): void => {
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
    if (pdf === null) return
    setBusy(true)
    saved(await api.invoke(IPC.exportSavePdf, pdf.bytes, fileName))
    setBusy(false)
  }

  const words = doc === null ? 0 : wordCount(doc)
  const paper = PAPERS[options.paper]
  const pageWidth = 560
  return (
    <div className="export">
      <div className="md__bar">
        <NavArrows leafId={leafId} />
      </div>
      <div className="export__body">
        <aside className="export__options" aria-label="Export options">
          <h2 className="export__heading">Export</h2>
          <p className="export__what">
            <Icon name={folder ? 'folder' : 'file-text'} size={13} />
            {folder ? `${sections?.length ?? 0} notes in ${nameOf(path)}` : nameOf(path)}
            {doc !== null && <span className="export__words"> · {roundedWords(words).toLocaleString()} words</span>}
          </p>
          <label className="export__field">
            <span>Title</span>
            <input className="dialog__input" value={options.title} onChange={(e) => set('title', e.target.value)} />
          </label>
          <label className="export__field">
            <span>Author</span>
            <input className="dialog__input" value={options.author} placeholder="Your name" onChange={(e) => set('author', e.target.value)} />
          </label>
          <div className="export__field">
            <span>Style</span>
            <div className="segmented segmented--inline" role="radiogroup" aria-label="Style">
              {(Object.keys(STYLES) as ExportStyle[]).map((s) => (
                <button
                  key={s}
                  role="radio"
                  aria-checked={options.style === s}
                  className={`segmented__tab${options.style === s ? ' is-active' : ''}`}
                  onClick={() => set('style', s)}
                >
                  {STYLES[s].label}
                </button>
              ))}
            </div>
          </div>
          <div className="export__field">
            <span>Paper</span>
            <div className="segmented segmented--inline" role="radiogroup" aria-label="Paper">
              {(Object.keys(PAPERS) as Paper[]).map((p) => (
                <button
                  key={p}
                  role="radio"
                  aria-checked={options.paper === p}
                  className={`segmented__tab${options.paper === p ? ' is-active' : ''}`}
                  onClick={() => set('paper', p)}
                >
                  {PAPERS[p].label}
                </button>
              ))}
            </div>
          </div>
          <div className="export__check">
            <span>Title page</span>
            <Toggle small on={options.titlePage} label="Title page" onChange={() => set('titlePage', !options.titlePage)} />
          </div>
          {folder && (
            <div className="export__check">
              <span>Each note’s name as a chapter heading</span>
              <Toggle small on={options.noteTitles} label="Note names as chapter headings" onChange={() => set('noteTitles', !options.noteTitles)} />
            </div>
          )}
          <p className="export__hint">{STYLES[options.style].hint}</p>
          <div className="export__actions">
            <button className="btn btn--primary" disabled={busy || doc === null} onClick={() => void saveWord()}>
              Save as Word
            </button>
            <button className="btn" disabled={busy || pdf === null} onClick={() => void savePdf()}>
              Save as PDF
            </button>
          </div>
          {said !== null && (
            <p className="export__said" role="status">
              {said.text}
              {said.saved !== undefined && (
                <button className="btn btn--sm export__reveal" onClick={() => void api.invoke(IPC.exportReveal, said.saved!)}>
                  Show in Finder
                </button>
              )}
            </p>
          )}
        </aside>
        <div className="export__preview" aria-label="Preview">
          {pdf === null ? (
            <p className="export__loading">Laying out the pages…</p>
          ) : (
            <>
              <p className="export__count">
                {pdf.doc.numPages} {pdf.doc.numPages === 1 ? 'page' : 'pages'} · {paper.label}
              </p>
              {Array.from({ length: pdf.doc.numPages }, (_, i) => (
                <Page key={`${i}-${pdf.bytes.length}`} pdf={pdf.doc} number={i + 1} width={pageWidth} />
              ))}
            </>
          )}
        </div>
      </div>
    </div>
  )
}
