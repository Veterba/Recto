import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { _electron, type ElectronApplication, type Page } from 'playwright'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { quitApp, removeDir } from './helpers/app'

/**
 * With the formatting bar turned off in Settings (the bar is then hidden, not
 * gone, and its box is all zeros): selecting, deleting and typing leave the note
 * where it is, and + on an empty line opens the / menu. Runs with `npm run test:e2e`.
 */

const RUN = process.env['RECTO_E2E'] === '1'
const ROOT = path.resolve(__dirname, '../..')

describe.skipIf(!RUN)('the note stays put with the formatting bar off', { timeout: 60_000 }, () => {
  let app: ElectronApplication
  let page: Page
  let base = ''
  let vault = ''
  const read = (name: string): string => fs.readFileSync(path.join(vault, name), 'utf8')
  const scrollTop = (): Promise<number> => page.evaluate(() => document.querySelector('.cm-scroller')!.scrollTop)
  const open = async (name: string): Promise<void> => {
    await page.getByRole('treeitem', { name: new RegExp(`^${name}`) }).click()
    await page.locator('.cm-content').waitFor()
    await page.waitForTimeout(400)
  }

  beforeAll(async () => {
    base = fs.mkdtempSync(path.join(os.tmpdir(), 'recto-e2e-jumps-'))
    vault = path.join(base, 'vault')
    fs.cpSync(path.join(ROOT, 'test/fixtures/snapshot-vault'), vault, { recursive: true })
    const paras = Array.from({ length: 80 }, (_, i) => `Paragraph ${i} has some words to select and delete in it.`).join('\n\n')
    fs.writeFileSync(path.join(vault, 'Long.md'), `---\nstatus: draft\n---\n\n${paras}\n`)
    fs.writeFileSync(path.join(vault, 'Empty.md'), '')
    fs.writeFileSync(path.join(vault, 'Props.md'), '---\nstatus: draft\n---\n\n')
    fs.mkdirSync(path.join(vault, '.recto'), { recursive: true })
    fs.writeFileSync(path.join(vault, '.recto', 'appearance.json'), JSON.stringify({ showFormatBar: false }))
    fs.mkdirSync(path.join(base, 'profile'))
    fs.writeFileSync(path.join(base, 'profile', 'app-state.json'), JSON.stringify({ lastVaultPath: vault }))
    app = await _electron.launch({
      args: ['-r', path.join(ROOT, 'scripts/snapshot-isolate.cjs'), ROOT, `--user-data-dir=${path.join(base, 'profile')}`],
      env: { ...process.env, RECTO_ALLOW_REAL_VAULT: '1', RECTO_CALENDAR_FAKE: '2026-11-22' },
    })
    page = await app.firstWindow()
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setContentSize(1400, 900))
    await page.waitForSelector('[role=treeitem]', { timeout: 60_000 })
  }, 120_000)

  afterAll(async () => {
    await quitApp(app)
    removeDir(base)
  }, 30_000)

  // The caret high, in the middle and low on the screen: how far a wrong margin scrolls depends on where it is.
  for (const [where, align, n] of [
    ['high', 'start', 30],
    ['in the middle', 'center', 45],
    ['low', 'end', 60],
  ] as const) {
    it(`with the caret ${where} on the screen, selecting with the mouse or the keyboard, deleting and typing do not scroll the note`, async () => {
      await open('Long')
      // A paragraph put at that height through the editor's own view.
      // A paragraph of its own: the one before was edited.
      const para = `Paragraph ${n} has`
      await page.evaluate(
        ([target, y]) => {
          const v = (document.querySelector('.cm-content') as unknown as { cmTile: { view: any } }).cmTile.view // eslint-disable-line @typescript-eslint/no-explicit-any
          v.dispatch({ effects: v.constructor.scrollIntoView(v.state.doc.toString().indexOf(target), { y, yMargin: 120 }) })
        },
        [para, align] as const,
      )
      await page.waitForTimeout(500)
      const before = await scrollTop()
      const box = (await page.locator('.cm-line', { hasText: para }).boundingBox())!
      await page.mouse.move(box.x + 20, box.y + box.height / 2)
      await page.mouse.down()
      await page.mouse.move(box.x + 220, box.y + box.height / 2, { steps: 8 })
      await page.mouse.up()
      await page.waitForTimeout(300)
      expect(await scrollTop()).toBeCloseTo(before, 0)
      await page.keyboard.press('Backspace')
      await page.waitForTimeout(300)
      expect(await scrollTop()).toBeCloseTo(before, 0)
      await page.keyboard.press('Shift+ArrowRight')
      await page.keyboard.press('Shift+ArrowRight')
      await page.waitForTimeout(300)
      expect(await scrollTop()).toBeCloseTo(before, 0)
      await page.keyboard.type('x')
      await page.waitForTimeout(300)
      expect(await scrollTop()).toBeCloseTo(before, 0)
    })
  }

  it('+ beside a paragraph high on the screen opens the / menu right there, the note where it was', async () => {
    await open('Long')
    await page.evaluate(() => {
      const v = (document.querySelector('.cm-content') as unknown as { cmTile: { view: any } }).cmTile.view // eslint-disable-line @typescript-eslint/no-explicit-any
      v.dispatch({ effects: v.constructor.scrollIntoView(v.state.doc.toString().indexOf('Paragraph 40 has'), { y: 'start', yMargin: 120 }) })
    })
    await page.waitForTimeout(500)
    const before = await scrollTop()
    const box = (await page.locator('.cm-line', { hasText: 'Paragraph 40 has' }).boundingBox())!
    await page.mouse.move(box.x + 40, box.y + box.height / 2)
    await page.locator('.cm-block-handles:not([hidden])').waitFor()
    await page.locator('.cm-block-handle--plus').click()
    const menu = page.locator('.cm-tooltip-autocomplete')
    await menu.waitFor({ timeout: 3000 })
    await page.waitForTimeout(300)
    // On the screen, under the line it was opened from - not scrolled away with it.
    const shown = (await menu.boundingBox())!
    const scroller = (await page.locator('.cm-scroller').boundingBox())!
    expect(shown.y).toBeGreaterThan(box.y)
    expect(shown.y).toBeLessThan(scroller.y + scroller.height)
    expect(Math.abs((await scrollTop()) - before)).toBeLessThan(80)
    await page.keyboard.press('Escape')
  })

  for (const [name, text] of [
    ['Empty', ''],
    ['Props', '---\nstatus: draft\n---\n\n'],
  ] as const) {
    it(`+ on the empty line of ${name === 'Empty' ? 'an empty note' : 'a note with only properties'} opens the / menu; closed unused, the / goes`, async () => {
      await open(name)
      const line = page.locator('.cm-line').last()
      const box = (await line.boundingBox())!
      await page.mouse.move(box.x + 40, box.y + box.height / 2)
      await page.locator('.cm-block-handles:not([hidden])').waitFor()
      await page.locator('.cm-block-handle--plus').click()
      await page.locator('.cm-tooltip-autocomplete').waitFor({ timeout: 3000 })
      await page.keyboard.press('Escape')
      await page.locator('.cm-tooltip-autocomplete').waitFor({ state: 'detached' })
      await expect.poll(() => read(`${name}.md`), { timeout: 5000 }).toBe(text)
    })
  }
})
