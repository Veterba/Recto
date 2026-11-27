import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { _electron, type ElectronApplication, type Page } from 'playwright'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { quitApp, removeDir } from './helpers/app'

/**
 * A note leaving Recto as a manuscript: the Export tab from the tree's menu,
 * its pages previewed, saved as Word and as PDF (into a test folder,
 * RECTO_EXPORT_TO, not through the save dialog). Runs with `npm run test:e2e`.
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

  beforeAll(async () => {
    base = fs.mkdtempSync(path.join(os.tmpdir(), 'recto-e2e-export-'))
    vault = path.join(base, 'vault')
    out = path.join(base, 'out')
    fs.mkdirSync(out)
    fs.cpSync(path.join(ROOT, 'test/fixtures/snapshot-vault'), vault, { recursive: true })
    const para = 'The soil wants compost and patience, and the beds want turning before the frost comes in. '.repeat(6)
    fs.writeFileSync(
      path.join(vault, 'Chapter.md'),
      `# The garden\n\n${para}\n\n${para}\n\n- one\n- two\n  1. nested\n\n| Plant | Rows |\n|:--|--:|\n| Basil | 3 |\n\n> [!tip] Remember\n> Mulch in autumn.\n\n${para}\n`,
    )
    fs.mkdirSync(path.join(base, 'profile'))
    fs.writeFileSync(path.join(base, 'profile', 'app-state.json'), JSON.stringify({ lastVaultPath: vault }))
    app = await _electron.launch({
      args: ['-r', path.join(ROOT, 'scripts/snapshot-isolate.cjs'), ROOT, `--user-data-dir=${path.join(base, 'profile')}`],
      env: { ...process.env, RECTO_ALLOW_REAL_VAULT: '1', RECTO_EXPORT_TO: out, RECTO_BOTS_MOCK: '1', RECTO_CLI_DIRS: '/nonexistent' },
    })
    page = await app.firstWindow()
    await page.waitForSelector('[role=treeitem]', { timeout: 60_000 })
  }, 120_000)

  afterAll(async () => {
    await quitApp(app)
    removeDir(base)
  }, 30_000)

  it('opens from a note’s menu in the tree, its pages previewed with a title page', async () => {
    await page.getByRole('treeitem', { name: /Chapter/ }).click({ button: 'right' })
    await page.locator('.menu__item', { hasText: 'Export to Word or PDF' }).click()
    await page.locator('.export').waitFor()
    await page.getByLabel('Author').fill('Ada Lovelace')
    // A title page, then the text: two pages at least.
    await expect.poll(() => page.locator('.export__page').count(), { timeout: 15_000 }).toBeGreaterThan(1)
    if (shots !== undefined) {
      await page.screenshot({ path: path.join(shots, 'export.png') })
      await page.getByLabel('Page 2').scrollIntoViewIfNeeded()
      await page.waitForTimeout(300)
      await page.getByLabel('Page 2').screenshot({ path: path.join(shots, 'export-page-2.png') })
    }
  })

  it('saves a Word document another program reads, and a PDF', async () => {
    await page.getByRole('button', { name: 'Save as Word' }).click()
    await expect.poll(() => fs.existsSync(path.join(out, 'Chapter.docx')), { timeout: 10_000 }).toBe(true)
    await page.getByRole('status').filter({ hasText: 'Saved as Chapter.docx' }).waitFor()
    if (process.platform === 'darwin') {
      const text = execFileSync('textutil', ['-convert', 'txt', '-stdout', path.join(out, 'Chapter.docx')], { encoding: 'utf8' })
      for (const words of ['Chapter', 'by Ada Lovelace', 'The garden', 'nested', 'Basil', 'Mulch in autumn.']) expect(text).toContain(words)
    }
    await page.getByRole('button', { name: 'Save as PDF' }).click()
    await expect.poll(() => fs.existsSync(path.join(out, 'Chapter.pdf')), { timeout: 10_000 }).toBe(true)
    expect(fs.readFileSync(path.join(out, 'Chapter.pdf')).subarray(0, 5).toString()).toBe('%PDF-')
  })

  it('in Recto’s look: the preview laid out again, and the Word document has its page number in a footer', async () => {
    // The paper is this Mac's region's, picked before the first preview.
    const region = await app.evaluate(({ app }) => app.getLocaleCountryCode())
    const paper = ['US', 'CA', 'MX', 'PH', 'CL', 'CO', 'VE', 'PR'].includes(region) ? 'US Letter' : 'A4'
    expect(await page.getByRole('radio', { name: paper }).getAttribute('aria-checked')).toBe('true')
    const before = await page.locator('.export__count').textContent()
    await page.getByRole('radio', { name: 'Recto look' }).click()
    await page.locator('.export__hint', { hasText: 'Helvetica Neue' }).waitFor()
    // Spaced, not double-spaced: fewer pages than the manuscript.
    await expect.poll(() => page.locator('.export__count').textContent(), { timeout: 15_000 }).not.toBe(before)
    if (shots !== undefined) {
      await page.getByLabel('Page 2').scrollIntoViewIfNeeded()
      await page.waitForTimeout(300)
      await page.getByLabel('Page 2').screenshot({ path: path.join(shots, 'export-recto-page-2.png') })
    }
    fs.rmSync(path.join(out, 'Chapter.docx'))
    await page.getByRole('button', { name: 'Save as Word' }).click()
    await expect.poll(() => fs.existsSync(path.join(out, 'Chapter.docx')), { timeout: 10_000 }).toBe(true)
    const listed = execFileSync('unzip', ['-l', path.join(out, 'Chapter.docx')], { encoding: 'utf8' })
    expect(listed).toContain('word/footer1.xml')
    expect(listed).not.toContain('word/header1.xml')
  })

  it('opens from the open note’s tab menu, without the tree; no Chats panel beside it, back with the note', async () => {
    await page.getByRole('treeitem', { name: /Handbook/ }).click()
    const chats = page.getByRole('complementary', { name: 'Chats' })
    await page.keyboard.press('Meta+Shift+C')
    await chats.waitFor()
    await page.locator('.tab', { hasText: 'Handbook' }).click({ button: 'right' })
    await page.locator('.menu__item', { hasText: 'Export to Word or PDF' }).click()
    await page.locator('.tab.is-active', { hasText: 'Export Handbook' }).waitFor()
    expect(await page.getByRole('textbox', { name: 'Title' }).inputValue()).toBe('Handbook')
    await chats.waitFor({ state: 'detached' })
    expect(await page.locator('.tabs__chats').count()).toBe(0)
    await page.keyboard.press('Meta+Shift+C')
    await page.waitForTimeout(300)
    expect(await chats.count()).toBe(0)
    // The panel was put away for the Export tab only: back on the note, it is there again.
    await page.locator('.tab', { hasText: /^Handbook/ }).click()
    await chats.waitFor()
  })
})
