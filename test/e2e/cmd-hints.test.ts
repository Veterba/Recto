import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { _electron, type ElectronApplication, type Page } from 'playwright'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { quitApp, removeDir } from './helpers/app'

/**
 * The ⌘ overlay in the running app, on a copy of the fixture vault: ⌘ held
 * alone shows the shortcut of every visible control that has one - the keys
 * only, no names - with no key on top of another, and letting go puts them
 * away. A chord (⌘S) never shows it. Hover + ⌘ still shows that control's
 * full tip, and its key steps aside for it.
 */

const RUN = process.env['RECTO_E2E'] === '1'
const ROOT = path.resolve(__dirname, '../..')

describe.skipIf(!RUN)('⌘ hints', { timeout: 40_000 }, () => {
  let app: ElectronApplication
  let page: Page
  let base = ''
  const badges = () => page.locator('.key-hints .key-hint')
  const badge = (key: string) => page.locator('.key-hints .key-hint').filter({ hasText: new RegExp(`^${key.replace(/[[\]]/g, '\\$&')}$`) })

  beforeAll(async () => {
    base = fs.mkdtempSync(path.join(os.tmpdir(), 'recto-e2e-cmd-hints-'))
    const vault = path.join(base, 'vault')
    const profile = path.join(base, 'profile')
    fs.cpSync(path.join(ROOT, 'test/fixtures/snapshot-vault'), vault, { recursive: true })
    fs.mkdirSync(profile)
    fs.writeFileSync(path.join(profile, 'app-state.json'), JSON.stringify({ lastVaultPath: vault }))
    app = await _electron.launch({
      args: ['-r', path.join(ROOT, 'scripts/snapshot-isolate.cjs'), ROOT, `--user-data-dir=${profile}`],
      env: { ...process.env, RECTO_ALLOW_REAL_VAULT: '1', RECTO_BOTS_MOCK: '1', RECTO_CLI_DIRS: '/nonexistent' },
    })
    page = await app.firstWindow()
    await page.waitForSelector('[role=treeitem]', { timeout: 60_000 })
    await page.getByRole('treeitem', { name: /Ideas/ }).first().click()
    await page.waitForSelector('.md .cm-content')
    // The pointer away from every control, so no hover tip is involved.
    await page.mouse.move(700, 400)
  }, 120_000)

  afterAll(async () => {
    await quitApp(app)
    removeDir(base)
  }, 30_000)

  it('holding ⌘ alone shows every visible shortcut and nothing else, none on top of another; letting go hides them', async () => {
    await page.keyboard.down('Meta')
    // The sections, Tasks among them.
    await badge('⌘3').waitFor({ timeout: 3000 })
    await badge('⌘1').waitFor({ timeout: 500 })
    await badge('⌘2').waitFor({ timeout: 500 })
    // New note, New folder, Settings, and the open tab's ×.
    for (const key of ['⌘N', '⇧⌘N', '⌘,', '⌘W']) await badge(key).waitFor({ timeout: 500 })
    const texts = await badges().allTextContents()
    expect(texts.length).toBeGreaterThan(20)
    // Keys only: no names.
    for (const text of texts) expect(text).toMatch(/^\S+$/)
    // Inside the window, apart.
    const boxes = await badges().evaluateAll((els) => els.map((el) => el.getBoundingClientRect().toJSON() as DOMRect))
    const { width, height } = page.viewportSize() ?? (await page.evaluate(() => ({ width: innerWidth, height: innerHeight })))
    for (const b of boxes) {
      expect(b.left).toBeGreaterThanOrEqual(0)
      expect(b.right).toBeLessThanOrEqual(width)
      expect(b.bottom).toBeLessThanOrEqual(height)
    }
    for (let i = 0; i < boxes.length; i++)
      for (let j = i + 1; j < boxes.length; j++) {
        const [a, b] = [boxes[i]!, boxes[j]!]
        expect(a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom).toBe(false)
      }
    await page.keyboard.up('Meta')
    await expect.poll(() => page.locator('.key-hints').count(), { timeout: 1000 }).toBe(0)
  })

  it('⌘S does not show the overlay, however long ⌘ stays down after it', async () => {
    await page.locator('.md .cm-content').click()
    await page.keyboard.down('Meta')
    await page.keyboard.press('s')
    await page.waitForTimeout(900)
    expect(await page.locator('.key-hints').count()).toBe(0)
    await page.keyboard.up('Meta')
    // Nor does a ⌘-click.
    await page.keyboard.down('Meta')
    await page.mouse.click(700, 400)
    await page.waitForTimeout(900)
    expect(await page.locator('.key-hints').count()).toBe(0)
    await page.keyboard.up('Meta')
  })

  it('hover + ⌘ still shows that control’s full tip at once, and its key steps aside', async () => {
    await page.locator('.sidebar__footer [aria-label="Settings"]').hover()
    await page.keyboard.down('Meta')
    // At once, before the overlay's delay: the one tip, name and key.
    await expect
      .poll(
        () =>
          page
            .locator('.tip')
            .textContent({ timeout: 300 })
            .catch(() => ''),
        { timeout: 300 },
      )
      .toContain('Settings')
    await badge('⌘3').waitFor({ timeout: 3000 })
    await expect.poll(() => badge('⌘,').evaluate((el) => getComputedStyle(el).visibility)).toBe('hidden')
    await page.keyboard.up('Meta')
    await expect.poll(() => page.locator('.tip').count()).toBe(0)
  })
})
