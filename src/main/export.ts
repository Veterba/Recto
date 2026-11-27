import { app, BrowserWindow, dialog, session, shell, type WebContents } from 'electron'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { paperFor, type Paper } from '../shared/export/model'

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

/** The printable page as a PDF, laid out by Chromium at the page size and margins its CSS gives. */
export function printPdf(html: string): Promise<Uint8Array> {
  const run = turn.then(() => print(html))
  turn = run.catch(() => undefined)
  return run
}

async function print(html: string): Promise<Uint8Array> {
  // A file, not a data: URL: a page with its pictures in it can be larger than a URL may be.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'recto-export-'))
  const file = path.join(dir, 'document.html')
  fs.writeFileSync(file, html)
  const win = new BrowserWindow({
    show: false,
    webPreferences: { javascript: false, sandbox: true, contextIsolation: true, session: printSession() },
  })
  try {
    await win.loadFile(file)
    const contents: WebContents = win.webContents
    return await contents.printToPDF({ preferCSSPageSize: true, printBackground: true, generateTaggedPDF: true, generateDocumentOutline: true })
  } finally {
    win.destroy()
    fs.rmSync(dir, { recursive: true, force: true })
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

/** The paper for this Mac's region (System Settings → General → Language & Region), not its language. */
export const defaultPaper = (): Paper => paperFor(app.getLocaleCountryCode())

