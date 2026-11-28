import { IPC } from '@shared/ipc'
import type { ImagePart } from '@shared/export/docx'
import { anchored, svgSize, type Block, type Document, type ExportOptions, type ExportStyle, type Paper, type Run, type Section } from '@shared/export/model'
import type { FileNode } from '@shared/vault'
import { api } from '../../app/api'
import { resolveVaultFile } from '../../app/vault-url'
import { notePaths } from '../file-tree/tree-lists'
import { fromMarkdown } from './from-markdown'
import { calendarBlocks, calendarDays } from '@shared/export/calendar'
import { isoLocal, parseCalendarBlock, type CalendarEvent } from '@shared/calendar'

/**
 * What an export is made of: a note, or every note in a folder (in the order
 * the tree lists them), read and turned into a document, with the pictures
 * they show read from the vault.
 */

export const nameOf = (path: string): string => path.slice(path.lastIndexOf('/') + 1).replace(/\.md$/i, '')

/** The notes an export of `path` takes: the note itself, or a folder's notes and its folders' notes. */
export function notesOf(path: string, roots: readonly FileNode[]): string[] {
  if (path.toLowerCase().endsWith('.md')) return [path]
  const find = (nodes: readonly FileNode[]): FileNode | null => {
    for (const n of nodes) {
      if (n.path === path) return n
      if (n.kind === 'folder') {
        const inner = find(n.children ?? [])
        if (inner !== null) return inner
      }
    }
    return null
  }
  const folder = find(roots)
  return folder === null ? [] : notePaths(folder.children ?? [])
}

/** The notes' text, by path; a note that could not be read is left out. */
export async function readTexts(paths: readonly string[]): Promise<Map<string, string>> {
  const read = await Promise.all(paths.map((p) => api.invoke(IPC.fsRead, p)))
  const texts = new Map<string, string>()
  paths.forEach((path, i) => {
    const got = read[i]!
    if (got.ok) texts.set(path, got.content)
  })
  return texts
}

/** A note as a chapter: its name and its blocks, `![[embeds]]` not yet put in (`withEmbeds`). */
export const sectionOf = (path: string, text: string): Section => ({ path, title: nameOf(path), blocks: fromMarkdown(text) })

/**
 * `![[Note]]` put in as that note's text - its heading's part, or its block, when the embed names one -
 * itself with its own embeds put in. A note already being put in (one that embeds itself, or two that
 * embed each other) is not put in again, nor is a file that is not a note: those keep their name.
 */
export async function withEmbeds(blocks: readonly Block[], source: string, seen: ReadonlySet<string> = new Set([source])): Promise<Block[]> {
  const out: Block[] = []
  for (const b of blocks) {
    if (b.kind !== 'embed') {
      out.push(b)
      continue
    }
    const path = await api.invoke(IPC.indexResolveLink, b.target, source)
    if (path === null || !path.toLowerCase().endsWith('.md') || seen.has(path)) {
      out.push(b)
      continue
    }
    const got = await api.invoke(IPC.fsRead, path)
    const part = got.ok ? anchored(fromMarkdown(got.content), b.anchor) : []
    if (part.length === 0) out.push(b)
    else out.push(...(await withEmbeds(part, path, new Set([...seen, path]))))
  }
  return out
}

function imageSources(blocks: readonly Block[], out: Set<string>): void {
  const runs = (rs: readonly Run[]): void => {
    for (const r of rs) if (r.kind === 'image') out.add(r.src)
  }
  for (const b of blocks) {
    if (b.kind === 'heading' || b.kind === 'para') runs(b.runs)
    else if (b.kind === 'quote') imageSources(b.blocks, out)
    else if (b.kind === 'list') for (const item of b.items) imageSources(item.blocks, out)
    else if (b.kind === 'table') for (const row of b.rows) for (const cell of row) runs(cell)
  }
}

/** An SVG drawn to a PNG twice its size: the picture Word shows where it cannot draw the SVG itself. */
async function svgToPng(svg: Uint8Array, size: { width: number; height: number }): Promise<Uint8Array | null> {
  try {
    const image = new Image()
    image.src = `data:image/svg+xml;base64,${base64(svg)}`
    await image.decode()
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(size.width * 2)
    canvas.height = Math.round(size.height * 2)
    canvas.getContext('2d')?.drawImage(image, 0, 0, canvas.width, canvas.height)
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/png'))
    return blob === null ? null : new Uint8Array(await blob.arrayBuffer())
  } catch {
    return null
  }
}

/**
 * ```calendar blocks filled in as they look now: the Mac's calendars' events (the block's calendars, or
 * all), and the notes dated by its property - read as the block in the note reads them
 * (features/calendar/use-calendar.ts). Without access to the calendars, the dated notes alone.
 */
export async function withCalendars(blocks: readonly Block[], now = new Date()): Promise<Block[]> {
  const out: Block[] = []
  for (const b of blocks) {
    if (b.kind !== 'calendar') {
      out.push(b)
      continue
    }
    const block = parseCalendarBlock(b.source)
    const days = calendarDays(block.view, now)
    const last = days[days.length - 1]!
    const from = isoLocal(days[0]!)
    const to = isoLocal(new Date(last.getFullYear(), last.getMonth(), last.getDate() + 1))
    let events: CalendarEvent[] = []
    if ((await api.invoke(IPC.calendarAccess)) === 'granted') {
      const [cals, evs] = await Promise.all([api.invoke(IPC.calendarList), api.invoke(IPC.calendarEvents, from, to)])
      if (cals.ok && evs.ok) {
        const shown = block.calendars.length === 0 ? cals.calendars : cals.calendars.filter((c) => block.calendars.some((t) => t.toLowerCase() === c.title.toLowerCase()))
        events = evs.events.filter((e) => shown.some((c) => c.id === e.calendar))
      }
    }
    const notes = await api.invoke(IPC.indexDatedNotes, block.date, from.slice(0, 10), to.slice(0, 10), block.notes)
    out.push(...calendarBlocks(block, now, events, notes, b.line))
  }
  return out
}

/** A picture's kind and size in pixels, from its first bytes; null for anything else (WebP: not in a .docx; SVG: `svgSize`). */
export function pictureInfo(bytes: Uint8Array): Pick<ImagePart, 'ext' | 'width' | 'height'> | null {
  const u32 = (i: number): number => ((bytes[i]! << 24) | (bytes[i + 1]! << 16) | (bytes[i + 2]! << 8) | bytes[i + 3]!) >>> 0
  const u16 = (i: number): number => (bytes[i]! << 8) | bytes[i + 1]!
  if (bytes.length > 24 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47)
    return { ext: 'png', width: u32(16), height: u32(20) }
  if (bytes.length > 10 && bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46)
    return { ext: 'gif', width: bytes[6]! | (bytes[7]! << 8), height: bytes[8]! | (bytes[9]! << 8) }
  if (bytes.length > 4 && bytes[0] === 0xff && bytes[1] === 0xd8) {
    // The frame header (SOF0-SOF15, not DHT/JPG/DAC) holds the size.
    for (let i = 2; i + 9 < bytes.length; ) {
      if (bytes[i] !== 0xff) return null
      const marker = bytes[i + 1]!
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc)
        return { ext: 'jpeg', height: u16(i + 5), width: u16(i + 7) }
      i += 2 + u16(i + 2)
    }
  }
  return null
}

const base64 = (bytes: Uint8Array): string => {
  let s = ''
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(s)
}

/**
 * Pictures already read, by vault path: the preview prints on every change, and reading each picture
 * again each time was most of it for a note with many. Emptied when the vault changes.
 */
const pictures = new Map<string, { part: ImagePart; url: string } | null>()
export const forgetPictures = (): void => pictures.clear()

/** The pictures the document shows, read from the vault by the name each note gives them. */
export async function readPictures(doc: Document): Promise<{ parts: Map<string, ImagePart>; urls: Map<string, string> }> {
  const parts = new Map<string, ImagePart>()
  const urls = new Map<string, string>()
  for (const section of doc.sections) {
    const srcs = new Set<string>()
    imageSources(section.blocks, srcs)
    for (const src of srcs) {
      if (parts.has(src) || /^https?:/i.test(src)) continue
      const path = resolveVaultFile(src, section.path)
      if (path === null) continue
      if (!pictures.has(path)) {
        const got = await api.invoke(IPC.fsReadBytes, path)
        if (got.ok && path.toLowerCase().endsWith('.svg')) {
          // An SVG: itself in the PDF (sharp at any size); itself and a PNG of it in Word.
          const text = new TextDecoder().decode(got.data)
          const size = svgSize(text)
          const png = size === null ? null : await svgToPng(got.data, size)
          // An SVG sized only by its viewBox would be drawn as wide as the page: given its own size.
          const sized = size === null || /<svg\b[^>]*\swidth\s*=/i.test(text) ? got.data : new TextEncoder().encode(text.replace(/<svg\b/i, `<svg width="${size.width}" height="${size.height}"`))
          pictures.set(
            path,
            size === null || png === null
              ? null
              : { part: { bytes: png, ext: 'png', width: size.width, height: size.height, svg: got.data }, url: `data:image/svg+xml;base64,${base64(sized)}` },
          )
        } else {
          const info = got.ok ? pictureInfo(got.data) : null
          pictures.set(path, got.ok && info !== null ? { part: { bytes: got.data, ...info }, url: `data:image/${info.ext};base64,${base64(got.data)}` } : null)
        }
      }
      const read = pictures.get(path)
      if (read === null || read === undefined) continue
      parts.set(src, read.part)
      urls.set(src, read.url)
    }
  }
  return { parts, urls }
}

export function defaultOptions(path: string, paper: Paper, style: ExportStyle): ExportOptions {
  // No title page unless asked for: the document starts at the note's first line.
  return { style, paper, titlePage: false, title: nameOf(path), author: '', noteTitles: true }
}

export type { Document }
