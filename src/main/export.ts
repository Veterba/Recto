import { app, BrowserWindow, dialog, session, shell, type WebContents } from 'electron'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { paperFor, type Paper } from '../shared/export/model'
import { movedState, parseState } from '../shared/export/state'
import { readState, writeState } from './state'

/**
 * A note leaving Recto as a document (features/export): the .docx's parts
 * zipped, the printable page printed to a PDF, and either saved where you
 * choose - outside the vault as well, since a document is usually going
 * somewhere else.
 */

/** The printing window's own session: it loads its page and nothing from the network. */
function printSession(): Electron.Session {
  const s = session.fromPartition('recto-export')
  s.webRequest.onBeforeRequest((details, done) => done({ cancel: !/^(file|data):/.test(details.url) }))
  return s
}

let turn: Promise<unknown> = Promise.resolve()

/**
 * The printable page as a PDF, laid out by Chromium at the page size and margins its CSS gives. `final`:
 * the file to save - tagged for screen readers and with an outline of its headings, which the preview
 * does not need and which make each print slower.
 */
export function printPdf(html: string, final: boolean): Promise<Uint8Array> {
  const run = turn.then(() => print(html, final))
  turn = run.catch(() => undefined)
  return run
}

/**
 * One hidden window prints them all, made at the first print and kept a while: making a window took
 * longer than printing in it, and the preview prints on every change. Closed after a quiet spell, and
 * when the app quits.
 */
let printer: { win: BrowserWindow; dir: string; idle: NodeJS.Timeout | null } | null = null
const PRINTER_IDLE_MS = 120_000

function closePrinter(): void {
  if (printer === null) return
  if (printer.idle !== null) clearTimeout(printer.idle)
  if (!printer.win.isDestroyed()) printer.win.destroy()
  fs.rmSync(printer.dir, { recursive: true, force: true })
  printer = null
}
app.on('before-quit', closePrinter)

function printerWindow(): NonNullable<typeof printer> {
  if (printer !== null && !printer.win.isDestroyed()) return printer
  const win = new BrowserWindow({
    show: false,
    webPreferences: { javascript: false, sandbox: true, contextIsolation: true, session: printSession() },
  })
  printer = { win, dir: fs.mkdtempSync(path.join(os.tmpdir(), 'recto-export-')), idle: null }
  return printer
}

async function print(html: string, final: boolean): Promise<Uint8Array> {
  const p = printerWindow()
  if (p.idle !== null) clearTimeout(p.idle)
  // A file, not a data: URL: a page with its pictures in it can be larger than a URL may be.
  const file = path.join(p.dir, 'document.html')
  fs.writeFileSync(file, html)
  try {
    await p.win.loadFile(file)
    const contents: WebContents = p.win.webContents
    return await contents.printToPDF({ preferCSSPageSize: true, printBackground: true, generateTaggedPDF: final, generateDocumentOutline: final })
  } finally {
    p.idle = setTimeout(closePrinter, PRINTER_IDLE_MS)
  }
}

/** Ask where to save, and write it there; null when the dialog was closed. */
export async function saveAs(owner: BrowserWindow | null, bytes: Uint8Array, suggested: string, kind: 'docx' | 'pdf'): Promise<string | null> {
  // Tests save into a folder of their own, with no dialog to answer.
  const testDir = process.env['RECTO_EXPORT_TO']
  if (testDir !== undefined) {
    const file = path.join(testDir, `${suggested}.${kind}`)
    fs.writeFileSync(file, bytes)
    return file
  }
  const filters = kind === 'docx' ? [{ name: 'Word document', extensions: ['docx'] }] : [{ name: 'PDF', extensions: ['pdf'] }]
  const options = { defaultPath: path.join(os.homedir(), 'Documents', `${suggested}.${kind}`), filters }
  const chosen = owner === null ? await dialog.showSaveDialog(options) : await dialog.showSaveDialog(owner, options)
  if (chosen.canceled || chosen.filePath === undefined) return null
  fs.writeFileSync(chosen.filePath, bytes)
  return chosen.filePath
}

export const revealSaved = (file: string): void => shell.showItemInFolder(file)

/** A note or folder moved in Recto: the Export tab's chapter order and blocks left out (`.recto/export.json`) follow it. */
export function exportStateMoved(from: string, to: string): void {
  const state = parseState(readState('export'))
  const next = movedState(state, from, to)
  if (next !== state) writeState('export', next)
}

/** The paper for this Mac's region (System Settings → General → Language & Region), not its language. */
export const defaultPaper = (): Paper => paperFor(app.getLocaleCountryCode())

