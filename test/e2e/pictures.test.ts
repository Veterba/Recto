import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import zlib from 'node:zlib'
import { _electron, type ElectronApplication, type Page } from 'playwright'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { quitApp, removeDir } from './helpers/app'

/**
 * Pictures in a note: a note open when the app starts shows its picture with no
 * "Image not found" on the way; a picture is resized by dragging its corner,
 * the width written the way Obsidian writes it, and a double-click puts it back;
 * a file that really is not there still says so. Runs with `npm run test:e2e`.
 */

const RUN = process.env['RECTO_E2E'] === '1'
const ROOT = path.resolve(__dirname, '../..')

/** A real PNG, `width` × `height`, one colour. */
function png(width: number, height: number): Buffer {
  const table = Array.from({ length: 256 }, (_, n) => {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    return c >>> 0
  })
  const crc = (buf: Buffer): number => {
    let c = 0xffffffff
    for (const b of buf) c = table[(c ^ b) & 0xff]! ^ (c >>> 8)
    return (c ^ 0xffffffff) >>> 0
  }
  const chunk = (type: string, data: Buffer): Buffer => {
    const len = Buffer.alloc(4)
    len.writeUInt32BE(data.length)
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data])
    const sum = Buffer.alloc(4)
    sum.writeUInt32BE(crc(body))
    return Buffer.concat([len, body, sum])
  }
  const head = Buffer.alloc(13)
  head.writeUInt32BE(width, 0)
  head.writeUInt32BE(height, 4)
  head.set([8, 2, 0, 0, 0], 8) // 8-bit RGB
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(width * 3, 0x6a)])
  const raw = Buffer.concat(Array.from({ length: height }, () => row))
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))])
}

describe.skipIf(!RUN)('pictures in a note', { timeout: 60_000 }, () => {
  let app: ElectronApplication
  let page: Page
  let base = ''
  let vault = ''
  const read = (name: string): string => fs.readFileSync(path.join(vault, name), 'utf8')
  const shots = process.env['RECTO_PICTURE_SHOTS']
  /** Drag the picture's corner by `dx` pixels. */
  const dragCorner = async (dx: number): Promise<void> => {
    const pic = page.locator('.cm-image').first()
    await pic.hover()
    const handle = pic.locator('.cm-image-resize')
    const box = (await handle.boundingBox())!
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await page.mouse.down()
    await page.mouse.move(box.x + box.width / 2 + dx / 2, box.y + box.height / 2, { steps: 4 })
    await page.mouse.move(box.x + box.width / 2 + dx, box.y + box.height / 2, { steps: 4 })
    if (shots !== undefined) await page.locator('.cm-content').screenshot({ path: path.join(shots, 'picture-resizing.png') })
    await page.mouse.up()
  }

  const launch = (): Promise<ElectronApplication> =>
    _electron.launch({
      args: ['-r', path.join(ROOT, 'scripts/snapshot-isolate.cjs'), ROOT, `--user-data-dir=${path.join(base, 'profile')}`],
      env: { ...process.env, RECTO_ALLOW_REAL_VAULT: '1' },
    })
  /** Notes in the page whether "Image not found" is ever drawn, from the moment it runs. */
  const watchForMissing = (): void => {
    const w = window as unknown as { missingSeen?: boolean }
    if (w.missingSeen !== undefined) return
    w.missingSeen = document.querySelector('.cm-image.is-missing') !== null
    new MutationObserver(() => {
      if (document.querySelector('.cm-image.is-missing') !== null) w.missingSeen = true
    }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] })
  }

  beforeAll(async () => {
    base = fs.mkdtempSync(path.join(os.tmpdir(), 'recto-e2e-pictures-'))
    vault = path.join(base, 'vault')
    fs.cpSync(path.join(ROOT, 'test/fixtures/snapshot-vault'), vault, { recursive: true })
    fs.mkdirSync(path.join(vault, 'attachments'), { recursive: true })
    fs.writeFileSync(path.join(vault, 'attachments', 'Garden photo.png'), png(400, 300))
    fs.writeFileSync(path.join(vault, 'Photo.md'), 'Above.\n\n![[Garden photo.png]]\n\nBelow.\n')
    fs.writeFileSync(path.join(vault, 'Markdown photo.md'), 'Above.\n\n![A garden](attachments/Garden%20photo.png)\n\nBelow.\n')
    fs.writeFileSync(path.join(vault, 'Gone.md'), 'Above.\n\n![[Not here.png]]\n')
    fs.mkdirSync(path.join(base, 'profile'))
    fs.writeFileSync(path.join(base, 'profile', 'app-state.json'), JSON.stringify({ lastVaultPath: vault }))
    app = await launch()
    page = await app.firstWindow()
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setContentSize(1400, 900))
    await page.waitForSelector('[role=treeitem]', { timeout: 60_000 })
  }, 120_000)

  afterAll(async () => {
    await quitApp(app)
    removeDir(base)
  }, 30_000)

  it('a note open when the app starts shows its picture, never "Image not found" on the way', async () => {
    await page.getByRole('treeitem', { name: /^Photo/ }).click()
    await page.locator('.cm-image img').waitFor()
    // The app starts again with the note open, watched from as early as the page can be reached.
    await quitApp(app)
    app = await launch()
    await app.context().addInitScript(watchForMissing)
    page = await app.firstWindow()
    await page.evaluate(watchForMissing)
    await page.locator('.cm-image img').waitFor({ timeout: 30_000 })
    await expect.poll(() => page.locator('.cm-image img').evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(400)
    expect(await page.evaluate(() => (window as unknown as { missingSeen?: boolean }).missingSeen)).toBe(false)
  })

  it('dragging the corner resizes it and writes the width into the link; a double-click puts it back', async () => {
    await page.getByRole('treeitem', { name: /^Photo/ }).click()
    await page.locator('.cm-image img').waitFor()
    const before = (await page.locator('.cm-image img').boundingBox())!.width
    await dragCorner(-150)
    await expect.poll(() => read('Photo.md')).toMatch(/!\[\[Garden photo\.png\|\d+\]\]/)
    const written = Number(/\|(\d+)\]\]/.exec(read('Photo.md'))![1])
    expect(Math.abs(written - (before - 150))).toBeLessThanOrEqual(2)
    await expect.poll(async () => Math.round((await page.locator('.cm-image img').boundingBox())!.width)).toBe(written)
    await page.locator('.cm-image').first().hover()
    await page.locator('.cm-image-resize').dblclick()
    await expect.poll(() => read('Photo.md')).toBe('Above.\n\n![[Garden photo.png]]\n\nBelow.\n')
  })

  it('a markdown picture gets its width after the alt, as Obsidian writes it', async () => {
    await page.getByRole('treeitem', { name: /^Markdown photo/ }).click()
    await page.locator('.cm-image img').waitFor()
    await dragCorner(-100)
    await expect.poll(() => read('Markdown photo.md')).toMatch(/!\[A garden\|\d+\]\(attachments\/Garden%20photo\.png\)/)
  })

  it('a file that really is not there still says so', async () => {
    await page.getByRole('treeitem', { name: /^Gone/ }).click()
    await page.locator('.cm-image.is-missing', { hasText: 'Image not found: Not here.png' }).waitFor()
  })
})
