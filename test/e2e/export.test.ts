import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { _electron, type ElectronApplication, type Page } from 'playwright'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { quitApp, removeDir } from './helpers/app'

/**
 * A note or a folder leaving Recto as a document: the Export tab, its tool bar, its pages; a folder's
 * chapters ordered and left out, following renames made in Recto and outside it; saved as Word and as
 * PDF (into a test folder, RECTO_EXPORT_TO, not through the save dialog). Runs with `npm run test:e2e`.
 */

const RUN = process.env['RECTO_E2E'] === '1'
const ROOT = path.resolve(__dirname, '../..')

describe.skipIf(!RUN)('export to Word or PDF', { timeout: 40_000 }, () => {
  let app: ElectronApplication
  let page: Page
  let base = ''
  let vault = ''
  let out = ''
  const shots = process.env['RECTO_EXPORT_SHOTS']
  const para = 'The soil wants compost and patience, and the beds want turning before the frost comes in. '.repeat(6)
  const state = (): Record<string, unknown> => JSON.parse(fs.readFileSync(path.join(vault, '.recto', 'export.json'), 'utf8')) as Record<string, unknown>
  const words = (file: string): string => execFileSync('textutil', ['-convert', 'txt', '-stdout', file], { encoding: 'utf8' })
  /** The Book folder's row in the tree (a row's name also has its chevron and its buttons in it). */
  const bookRow = () => page.locator('[role=treeitem]').filter({ has: page.locator('.tree__name', { hasText: /^Book$/ }) })

  beforeAll(async () => {
    base = fs.mkdtempSync(path.join(os.tmpdir(), 'recto-e2e-export-'))
    vault = path.join(base, 'vault')
    out = path.join(base, 'out')
    fs.mkdirSync(out)
    fs.cpSync(path.join(ROOT, 'test/fixtures/snapshot-vault'), vault, { recursive: true })
    fs.writeFileSync(
      path.join(vault, 'Chapter.md'),
      `# The garden\n\n${para}\n\n- one\n- two\n  1. nested\n\n| Plant | Rows |\n|:--|--:|\n| Basil | 3 |\n\n> [!tip] Remember\n> Mulch in autumn.\n\n${para}\n`,
    )
    fs.mkdirSync(path.join(vault, 'Book'))
    fs.writeFileSync(path.join(vault, 'Book', 'A start.md'), 'The first chapter.\n')
    fs.writeFileSync(path.join(vault, 'Book', 'B middle.md'), 'The second chapter.\n')
    fs.writeFileSync(path.join(vault, 'Book', 'C end.md'), 'The last chapter.\n')
    // Everything else a note can hold: equations, a footnote, an SVG picture, a month calendar, a wide table.
    fs.writeFileSync(path.join(vault, 'logo.svg'), '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 20"><rect width="40" height="20" fill="#4a7bd0"/></svg>')
    fs.writeFileSync(
      path.join(vault, 'Rich.md'),
      'Euler: $e^{i\\pi}+1=0$ and a note[^n].\n\n$$\n\\sum_{i=1}^{n} i = \\frac{n(n+1)}{2}\n$$\n\n![[logo.svg]]\n\n```calendar\nview: month\n```\n\n| a | b | c | d | e |\n|---|---|---|---|---|\n| 1 | 2 | 3 | 4 | 5 |\n\n[^n]: The footnote says this.\n',
    )
    // Embeds: a whole note, a heading's part, a block, and one that embeds itself.
    fs.writeFileSync(path.join(vault, 'Recipes.md'), '# Recipes\n\nIntro to recipes.\n\n## Bread\n\nFlour and water. ^dough\n\n## Soup\n\nStock.\n')
    fs.writeFileSync(path.join(vault, 'Host.md'), 'Before.\n\n![[Soil]]\n\n![[Recipes#Bread]]\n\n![[Recipes#^dough]]\n\n![[Host]]\n\n![[Missing note]]\n\nAfter.\n')
    fs.mkdirSync(path.join(base, 'profile'))
    fs.writeFileSync(path.join(base, 'profile', 'app-state.json'), JSON.stringify({ lastVaultPath: vault }))
    app = await _electron.launch({
      args: ['-r', path.join(ROOT, 'scripts/snapshot-isolate.cjs'), ROOT, `--user-data-dir=${path.join(base, 'profile')}`],
      env: { ...process.env, RECTO_ALLOW_REAL_VAULT: '1', RECTO_EXPORT_TO: out, RECTO_BOTS_MOCK: '1', RECTO_CLI_DIRS: '/nonexistent', RECTO_CALENDAR_FAKE: '2026-11-22' },
    })
    page = await app.firstWindow()
    await page.waitForSelector('[role=treeitem]', { timeout: 60_000 })
  }, 120_000)

  afterAll(async () => {
    await quitApp(app)
    removeDir(base)
  }, 30_000)

  it('opens from a note’s menu in the tree: the tool bar over its pages, from the note’s first line - a title page only when asked', async () => {
    await page.getByRole('treeitem', { name: /Chapter/ }).click({ button: 'right' })
    await page.locator('.menu__item', { hasText: 'Export to Word or PDF' }).click()
    await page.getByRole('toolbar', { name: 'Export' }).waitFor()
    await expect.poll(() => page.locator('.export__sheet').count(), { timeout: 15_000 }).toBeGreaterThan(0)
    const without = await page.locator('.export__sheet').count()
    await page.getByRole('button', { name: 'Title page' }).click()
    await expect.poll(() => page.locator('.export__sheet').count(), { timeout: 15_000 }).toBe(without + 1)
    await page.getByRole('button', { name: 'Details' }).click()
    await page.getByRole('dialog', { name: 'Details' }).getByLabel('Author').fill('Ada Lovelace')
    await page.keyboard.press('Escape')
    await page.getByRole('dialog', { name: 'Details' }).waitFor({ state: 'detached' })
    if (shots !== undefined) {
      await page.screenshot({ path: path.join(shots, 'export.png') })
      await page.getByLabel('Page 2').scrollIntoViewIfNeeded()
      await page.waitForTimeout(300)
      await page.getByLabel('Page 2').screenshot({ path: path.join(shots, 'export-page-2.png') })
    }
    await page.getByRole('button', { name: 'Title page' }).click()
    await expect.poll(() => page.locator('.export__sheet').count(), { timeout: 15_000 }).toBe(without)
  })

  it('saves a Word document another program reads, and a PDF', async () => {
    await page.getByRole('button', { name: 'Save as Word' }).click()
    await expect.poll(() => fs.existsSync(path.join(out, 'Chapter.docx')), { timeout: 10_000 }).toBe(true)
    await page.getByRole('status').filter({ hasText: 'Saved as Chapter.docx' }).waitFor()
    if (process.platform === 'darwin') for (const w of ['The garden', 'nested', 'Basil', 'Mulch in autumn.']) expect(words(path.join(out, 'Chapter.docx'))).toContain(w)
    await page.getByRole('button', { name: 'Save as PDF' }).click()
    await expect.poll(() => fs.existsSync(path.join(out, 'Chapter.pdf')), { timeout: 10_000 }).toBe(true)
    expect(fs.readFileSync(path.join(out, 'Chapter.pdf')).subarray(0, 5).toString()).toBe('%PDF-')
  })

  it('a folder: its notes are chapters - one left out, the order changed by dragging, both kept', async () => {
    await bookRow().click({ button: 'right' })
    await page.locator('.menu__item', { hasText: 'Export to Word or PDF' }).click()
    await page.getByRole('button', { name: 'Chapters' }).waitFor()
    await page.getByRole('button', { name: 'Chapters' }).click()
    const list = page.getByRole('dialog', { name: 'Chapters' })
    const names = (): Promise<string[]> => list.locator('.export__chapter-name').allTextContents()
    expect(await names()).toEqual(['A start', 'B middle', 'C end'])
    await list.locator('.export__chapter', { hasText: 'C end' }).dragTo(list.locator('.export__chapter', { hasText: 'A start' }), { targetPosition: { x: 40, y: 2 } })
    await expect.poll(names).toEqual(['C end', 'A start', 'B middle'])
    await list.getByLabel('Include B middle').uncheck()
    const chapters = (): { path: string; included: boolean }[] => (state()['folders'] as Record<string, { chapters: { path: string; included: boolean }[] }>)['Book']!.chapters
    await expect.poll(() => chapters().map((c) => [c.path, c.included])).toEqual([
      ['Book/C end.md', true],
      ['Book/A start.md', true],
      ['Book/B middle.md', false],
    ])
    await page.keyboard.press('Escape')
    // The Chapter export is still open in the other pane: this one's own button.
    await page.locator('.export').filter({ has: page.getByRole('button', { name: 'Chapters' }) }).getByRole('button', { name: 'Save as Word' }).click()
    await expect.poll(() => fs.existsSync(path.join(out, 'Book.docx')), { timeout: 10_000 }).toBe(true)
    if (process.platform === 'darwin') {
      const text = words(path.join(out, 'Book.docx'))
      expect(text.indexOf('The last chapter.')).toBeLessThan(text.indexOf('The first chapter.'))
      expect(text).not.toContain('The second chapter.')
    }
  })

  it('in a narrow pane (split view), the tool bar stays one row and the Details and Chapters pop-overs stay inside it', async () => {
    // The pane made as narrow as half a laptop screen beside a note (the test's window cannot be resized while hidden).
    const pane = page.locator('.export').filter({ has: page.getByRole('button', { name: 'Chapters' }) })
    await pane.evaluate((el) => (el.style.width = '380px'))
    try {
      // One row: no taller than a button and its padding, and inside the pane.
      const bar = pane.getByRole('toolbar', { name: 'Export' })
      if (shots !== undefined) await pane.screenshot({ path: path.join(shots, 'export-narrow.png') })
      const row = (await bar.boundingBox())!
      expect(row.height).toBeLessThan(48)
      expect(row.width).toBeLessThanOrEqual(380)
      // Paper is one button with a menu here.
      await pane.getByRole('button', { name: /^Paper: / }).click()
      const other = (await pane.getByRole('button', { name: /^Paper: / }).getAttribute('aria-label')) === 'Paper: A4' ? 'US Letter' : 'A4'
      await page.getByRole('menuitem', { name: other }).click()
      await expect.poll(() => pane.getByRole('button', { name: /^Paper: / }).getAttribute('aria-label')).toBe(`Paper: ${other}`)
      for (const name of ['Details', 'Chapters']) {
        await pane.getByRole('button', { name }).click()
        const dialog = pane.getByRole('dialog', { name })
        // Measured where it comes to rest, not while it slides in.
        await dialog.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)))
        const box = (await pane.boundingBox())!
        const pop = (await dialog.boundingBox())!
        expect(pop.x).toBeGreaterThanOrEqual(box.x)
        expect(pop.x + pop.width).toBeLessThanOrEqual(box.x + box.width)
        await page.keyboard.press('Escape')
        await pane.getByRole('dialog', { name }).waitFor({ state: 'detached' })
      }
    } finally {
      await pane.evaluate((el) => (el.style.width = ''))
    }
  })

  it('renamed in Recto or outside it, a chapter keeps its place', async () => {
    // In Recto: from the tree.
    await bookRow().click()
    await page.getByRole('treeitem', { name: /C end/ }).click({ button: 'right' })
    await page.getByRole('menuitem', { name: /^Rename/ }).click()
    // The dialog selects the name, not ".md": typed over, the note stays a note.
    await page.locator('.dialog__input').waitFor()
    await page.keyboard.type('Z ending')
    await page.keyboard.press('Enter')
    const chapters = (): string[] => (state()['folders'] as Record<string, { chapters: { path: string }[] }>)['Book']!.chapters.map((c) => c.path)
    await expect.poll(chapters, { timeout: 10_000 }).toEqual(['Book/Z ending.md', 'Book/A start.md', 'Book/B middle.md'])
    // Outside: the Finder, Obsidian, a sync - a file gone and one new, with the same text.
    fs.renameSync(path.join(vault, 'Book', 'A start.md'), path.join(vault, 'Book', 'Y beginning.md'))
    await page.getByRole('treeitem', { name: /Y beginning/ }).waitFor({ timeout: 10_000 })
    await page.locator('.tab', { hasText: 'Export Book' }).click()
    await expect.poll(chapters, { timeout: 10_000 }).toEqual(['Book/Z ending.md', 'Book/Y beginning.md', 'Book/B middle.md'])
  })

  it('a note’s ![[embeds]] are put in: a whole note, a heading’s part, a block; itself and a missing one only named', async () => {
    await page.getByRole('treeitem', { name: /^Host/ }).click({ button: 'right' })
    await page.locator('.menu__item', { hasText: 'Export to Word or PDF' }).click()
    await page.locator('.tab.is-active', { hasText: 'Export Host' }).waitFor()
    await expect.poll(() => page.locator('.export__sheet').count(), { timeout: 15_000 }).toBeGreaterThan(0)
    // The Book export is still open in the other pane: this one's own button.
    await page.locator('.export').last().getByRole('button', { name: 'Save as Word' }).click()
    await expect.poll(() => fs.existsSync(path.join(out, 'Host.docx')), { timeout: 10_000 }).toBe(true)
    if (process.platform !== 'darwin') return
    const text = words(path.join(out, 'Host.docx'))
    for (const w of ['Before.', 'A loose mix of compost', 'Bread', 'Flour and water.', 'After.', 'Missing note']) expect(text).toContain(w)
    // The heading's part only: not the note's intro or its other section; the block id unseen.
    expect(text).not.toContain('Intro to recipes.')
    expect(text).not.toContain('Stock.')
    expect(text).not.toContain('^dough')
    // Itself: named, not put in again (which would never end).
    expect(text.split('Before.').length - 1).toBe(1)
  })

  it('equations, a footnote, an SVG, a calendar and a wide table: each as Word has it', async () => {
    await page.getByRole('treeitem', { name: /^Rich/ }).click({ button: 'right' })
    await page.locator('.menu__item', { hasText: 'Export to Word or PDF' }).click()
    await page.locator('.tab.is-active', { hasText: 'Export Rich' }).waitFor()
    await expect.poll(() => page.locator('.export__sheet').count(), { timeout: 15_000 }).toBeGreaterThan(0)
    await page.locator('.export').last().getByRole('button', { name: 'Save as Word' }).click()
    await expect.poll(() => fs.existsSync(path.join(out, 'Rich.docx')), { timeout: 10_000 }).toBe(true)
    const part = (name: string): string => execFileSync('unzip', ['-p', path.join(out, 'Rich.docx'), name], { encoding: 'utf8' })
    const body = part('word/document.xml')
    expect(body).toContain('<m:oMath>')
    expect(body).toContain('<m:oMathPara>')
    expect(body).toContain('<w:footnoteReference')
    expect(part('word/footnotes.xml')).toContain('The footnote says this.')
    expect(body).toContain('asvg:svgBlip')
    expect(execFileSync('unzip', ['-l', path.join(out, 'Rich.docx')], { encoding: 'utf8' })).toMatch(/word\/media\/image1\.svg/)
    // The month: its name and a table of its weeks - not its settings.
    expect(body).toContain('November 2026')
    expect(body).not.toContain('view: month')
    expect(body).toContain('TableTextWide')
  })
})
