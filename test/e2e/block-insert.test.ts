import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { _electron, type ElectronApplication, type Page } from 'playwright'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { quitApp, removeDir } from './helpers/app'

/**
 * Putting blocks in a note without their Markdown: `/` opens the list of
 * blocks, filtered as you type; `+` and `⋮⋮` beside a block add one below,
 * move it, or change it. Runs with `npm run test:e2e`.
 */

const RUN = process.env['RECTO_E2E'] === '1'
const ROOT = path.resolve(__dirname, '../..')

describe.skipIf(!RUN)('blocks put in from the / menu', () => {
  let app: ElectronApplication
  let page: Page
  let base = ''
  let vault = ''
  const note = (): string => fs.readFileSync(path.join(vault, 'Blocks.md'), 'utf8')
  const shots = process.env['RECTO_BLOCK_SHOTS']

  beforeAll(async () => {
    base = fs.mkdtempSync(path.join(os.tmpdir(), 'recto-e2e-blocks-'))
    vault = path.join(base, 'vault')
    fs.cpSync(path.join(ROOT, 'test/fixtures/snapshot-vault'), vault, { recursive: true })
    fs.writeFileSync(path.join(vault, 'Blocks.md'), 'First line.\n')
    fs.writeFileSync(path.join(vault, 'Handles.md'), 'Alpha paragraph.\n\nBeta paragraph.\n\nGamma paragraph.\n')
    fs.mkdirSync(path.join(base, 'profile'))
    fs.writeFileSync(path.join(base, 'profile', 'app-state.json'), JSON.stringify({ lastVaultPath: vault }))
    app = await _electron.launch({
      args: ['-r', path.join(ROOT, 'scripts/snapshot-isolate.cjs'), ROOT, `--user-data-dir=${path.join(base, 'profile')}`],
      env: { ...process.env, RECTO_ALLOW_REAL_VAULT: '1', RECTO_CALENDAR_FAKE: '2026-11-22' },
    })
    page = await app.firstWindow()
    await page.waitForSelector('[role=treeitem]', { timeout: 60_000 })
    await page.getByRole('treeitem', { name: /Blocks/ }).click()
    await page.locator('.cm-line', { hasText: 'First line.' }).click()
    await page.keyboard.press('End')
  }, 120_000)

  afterAll(async () => {
    await quitApp(app)
    removeDir(base)
  }, 30_000)

  it('/ on a new line lists the blocks; typing filters them', async () => {
    await page.keyboard.press('Enter')
    await page.keyboard.type('/')
    const list = page.locator('.cm-tooltip-autocomplete')
    await list.waitFor()
    expect(await list.locator('.cm-completionLabel').allTextContents()).toContain('Calendar')
    if (shots !== undefined) await page.screenshot({ path: path.join(shots, 'slash.png') })
    await page.keyboard.type('calen')
    await expect.poll(() => list.locator('.cm-completionLabel').first().textContent()).toBe('Calendar')
  })

  it('Enter puts the block in: a calendar is a ```calendar block, drawn', async () => {
    await page.keyboard.press('Enter')
    await expect.poll(note).toContain('```calendar\nview: month\n```')
    expect(note()).not.toContain('/calen')
    await page.waitForSelector('.cal')
  })

  it('a table, a heading and a to-do the same way', async () => {
    await page.keyboard.press('Meta+ArrowDown')
    await page.keyboard.press('Enter')
    await page.keyboard.type('/head')
    await page.locator('.cm-tooltip-autocomplete').waitFor()
    await page.keyboard.press('Enter')
    await page.keyboard.type('Plan')
    await page.keyboard.press('Enter')
    await page.keyboard.type('/to-do')
    await page.locator('.cm-tooltip-autocomplete').waitFor()
    await page.keyboard.press('Enter')
    await page.keyboard.type('Seeds')
    await page.keyboard.press('Enter')
    await page.keyboard.press('Enter')
    await page.keyboard.type('/table')
    await page.locator('.cm-tooltip-autocomplete').waitFor()
    await page.keyboard.press('Enter')
    // Its size asked first: Enter takes the 3 × 3 it opens on.
    await page.waitForSelector('.table-picker')
    await page.keyboard.press('Enter')
    await expect.poll(note).toMatch(/# Plan\n- \[ \] Seeds\n[\s\S]*\| +\| +\| +\|/)
  })

  describe('the handles beside a block', () => {
    const handles = (): string => fs.readFileSync(path.join(vault, 'Handles.md'), 'utf8')
    const hover = async (text: string): Promise<void> => {
      const box = (await page.locator('.cm-line', { hasText: text }).boundingBox())!
      await page.mouse.move(box.x + 40, box.y + box.height / 2)
      await page.locator('.cm-block-handles:not([hidden])').waitFor()
    }

    beforeAll(async () => {
      await page.keyboard.press('Escape')
      await page.getByRole('treeitem', { name: /Handles/ }).click()
      await page.locator('.cm-line', { hasText: 'Alpha paragraph.' }).waitFor()
    })

    it('⋮⋮ clicked opens a menu; Turn into makes the paragraph a heading', async () => {
      await hover('Alpha')
      if (shots !== undefined) await page.screenshot({ path: path.join(shots, 'handles.png') })
      await page.locator('.cm-block-handle--grip').click()
      const menu = page.locator('.menu[role=menu]')
      await menu.waitFor()
      if (shots !== undefined) await page.screenshot({ path: path.join(shots, 'handle-menu.png') })
      await menu.getByText('Heading 2', { exact: true }).click()
      await expect.poll(handles).toBe('## Alpha paragraph.\n\nBeta paragraph.\n\nGamma paragraph.\n')
    })

    it('⋮⋮ dragged moves the block, with its blank lines kept right', async () => {
      await hover('Gamma')
      const grip = (await page.locator('.cm-block-handle--grip').boundingBox())!
      const alpha = (await page.locator('.cm-line', { hasText: 'Alpha' }).boundingBox())!
      await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2)
      await page.mouse.down()
      await page.mouse.move(alpha.x + 40, alpha.y + 20, { steps: 8 })
      await page.mouse.move(alpha.x + 40, alpha.y + 4, { steps: 2 })
      await page.locator('.cm-block-drop-line:not([hidden])').waitFor()
      if (shots !== undefined) await page.screenshot({ path: path.join(shots, 'handle-drag.png') })
      await page.mouse.up()
      await expect.poll(handles).toBe('Gamma paragraph.\n\n## Alpha paragraph.\n\nBeta paragraph.\n')
    })

    it('+ with the / menu closed unused leaves the note as it was', async () => {
      const before = handles()
      await hover('Gamma')
      await page.locator('.cm-block-handle--plus').click()
      await page.locator('.cm-tooltip-autocomplete').waitFor()
      await page.keyboard.press('Escape')
      await expect.poll(handles).toBe(before)
    })

    it('+ puts a line below with the / menu open', async () => {
      await hover('Beta')
      await page.locator('.cm-block-handle--plus').click()
      await page.locator('.cm-tooltip-autocomplete').waitFor()
      await page.keyboard.type('quote')
      await expect.poll(() => page.locator('.cm-tooltip-autocomplete .cm-completionLabel').first().textContent()).toBe('Quote')
      await page.keyboard.press('Enter')
      await page.keyboard.type('Hi')
      await expect.poll(handles).toBe('Gamma paragraph.\n\n## Alpha paragraph.\n\nBeta paragraph.\n\n> Hi\n')
    })
  })
})
