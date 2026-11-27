import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { _electron, type ElectronApplication, type Page } from 'playwright'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { quitApp, removeDir } from './helpers/app'

/**
 * A ```calendar block in a note: the calendar's events (a stand-in calendar,
 * RECTO_CALENDAR_FAKE, never the Mac's) and the notes dated that month, side
 * by side; events made, moved and deleted from it; a note made for one.
 * Runs with `npm run test:e2e`.
 */

const RUN = process.env['RECTO_E2E'] === '1'
const ROOT = path.resolve(__dirname, '../..')
const pad = (n: number): string => String(n).padStart(2, '0')
const today = new Date()
const day = (offset: number): string => {
  const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() + offset)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

describe.skipIf(!RUN)('a calendar in a note', () => {
  let app: ElectronApplication
  let page: Page
  let base = ''
  let vault = ''
  const shots = process.env['RECTO_CALENDAR_SHOTS']

  beforeAll(async () => {
    base = fs.mkdtempSync(path.join(os.tmpdir(), 'recto-e2e-calendar-'))
    vault = path.join(base, 'vault')
    fs.cpSync(path.join(ROOT, 'test/fixtures/snapshot-vault'), vault, { recursive: true })
    fs.writeFileSync(path.join(vault, 'Plans.md'), '# Plans\n\n```calendar\nview: month\n```\n\nAfter the calendar.\n')
    // A calendar between long text, for scrolling past it.
    const long = Array.from({ length: 50 }, (_, i) => `Line ${i + 1}.`).join('\n\n')
    fs.writeFileSync(path.join(vault, 'Long.md'), `${long}\n\n\`\`\`calendar\nview: month\n\`\`\`\n\n${long}\n`)
    fs.writeFileSync(path.join(vault, 'Seed order.md'), `---\ndate: ${day(2)}\n---\n\nOrder the seeds.\n`)
    fs.mkdirSync(path.join(base, 'profile'))
    fs.writeFileSync(path.join(base, 'profile', 'app-state.json'), JSON.stringify({ lastVaultPath: vault }))
    app = await _electron.launch({
      args: ['-r', path.join(ROOT, 'scripts/snapshot-isolate.cjs'), ROOT, `--user-data-dir=${path.join(base, 'profile')}`],
      env: { ...process.env, RECTO_ALLOW_REAL_VAULT: '1', RECTO_CALENDAR_FAKE: day(0) },
    })
    page = await app.firstWindow()
    await page.waitForSelector('[role=treeitem]', { timeout: 60_000 })
    await page.getByRole('treeitem', { name: /Plans/ }).click()
    // The caret on the text after the block, so the block is drawn.
    await page.locator('.cm-line', { hasText: 'After the calendar.' }).click()
    await page.waitForSelector('.cal-month')
  }, 120_000)

  afterAll(async () => {
    await quitApp(app)
    removeDir(base)
  }, 30_000)

  const cell = (offset: number) => {
    const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() + offset)
    return page.getByRole('gridcell', { name: d.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' }) })
  }

  it('shows the calendar’s events and the notes dated that month, side by side', async () => {
    // Events one day ahead and three days ahead may be next month: only check what is in this month's grid.
    await expect.poll(() => cell(1).locator('.cal-ev').allTextContents()).toEqual(['09:30Dentist'])
    expect(await cell(2).locator('.cal-note').textContent()).toBe('Seed order')
    if (shots !== undefined) await page.locator('.cm-calendar').screenshot({ path: path.join(shots, 'calendar-month.png') })
  })

  it('a click on a day makes an event there, in a calendar that can be changed', async () => {
    await cell(4).click({ position: { x: 20, y: 60 } })
    const panel = page.getByRole('dialog', { name: 'New event' })
    await panel.getByRole('textbox', { name: 'Event title' }).fill('Plant garlic')
    await panel.getByRole('button', { name: 'Add' }).click()
    await expect.poll(() => cell(4).locator('.cal-ev').allTextContents()).toContain('Plant garlic')
  })

  it('an event dragged to another day moves there, its time kept', async () => {
    const from = cell(1).locator('.cal-ev', { hasText: 'Dentist' })
    await from.dragTo(cell(5))
    await expect.poll(() => cell(5).locator('.cal-ev').allTextContents()).toContain('09:30Dentist')
    expect(await cell(1).locator('.cal-ev').count()).toBe(0)
  })

  it('an event is renamed and deleted from its panel; Open notes makes a note linked to it', async () => {
    await cell(5).locator('.cal-ev', { hasText: 'Dentist' }).click()
    const panel = page.getByRole('dialog', { name: 'Event' })
    await panel.getByRole('textbox', { name: 'Event title' }).fill('Dentist, check-up')
    await panel.getByRole('button', { name: 'Save' }).click()
    await expect.poll(() => cell(5).locator('.cal-ev').allTextContents()).toContain('09:30Dentist, check-up')

    await cell(4).locator('.cal-ev', { hasText: 'Plant garlic' }).click()
    await page.getByRole('dialog', { name: 'Event' }).getByRole('button', { name: 'Delete' }).click()
    await expect.poll(() => cell(4).locator('.cal-ev').count()).toBe(0)

    await cell(5).locator('.cal-ev', { hasText: 'Dentist' }).click()
    await page.getByRole('dialog', { name: 'Event' }).getByRole('button', { name: 'Open notes' }).click()
    const note = path.join(vault, 'Dentist, check-up.md')
    // Made, then its properties written: read once they are there.
    await expect.poll(() => (fs.existsSync(note) ? fs.readFileSync(note, 'utf8') : '')).toMatch(/^---\nevent: fake-1\ncalendar: Personal\ndate: "?\d{4}-\d{2}-\d{2}T09:30"?\n---/)
  })

  it('the week shows the hours; an event there is moved by dragging', async () => {
    await page.getByRole('treeitem', { name: /Plans/ }).click()
    await page.locator('.cm-line', { hasText: 'After the calendar.' }).click()
    await page.getByRole('tab', { name: 'Week' }).click()
    await page.waitForSelector('.cal-week')
    // Today's column: a click at 10:00 makes a one-hour event there.
    const index = (today.getDay() + 6) % 7
    const column = page.locator('.cal-week__col').nth(index)
    const box = (await column.boundingBox())!
    const body = page.locator('.cal-week__body')
    const scrolled = await body.evaluate((el) => el.scrollTop)
    // 40 px an hour, the body opened at 07:00: 10:00 is three hours down, plus a little.
    expect(scrolled).toBe(7 * 40)
    await column.click({ position: { x: box.width / 2, y: 10 * 40 + 8 } })
    const panel = page.getByRole('dialog', { name: 'New event' })
    await panel.getByRole('textbox', { name: 'Event title' }).fill('Write the plan')
    await panel.getByRole('button', { name: 'Add' }).click()
    const block = column.getByRole('button', { name: /^Write the plan, 10:00–11:00$/ })
    await block.waitFor()
    // Dragged down by an hour: 11:00 to 12:00, the same length.
    const at = (await block.boundingBox())!
    await page.mouse.move(at.x + at.width / 2, at.y + 10)
    await page.mouse.down()
    await page.mouse.move(at.x + at.width / 2, at.y + 10 + 20, { steps: 4 })
    await page.mouse.move(at.x + at.width / 2, at.y + 10 + 40, { steps: 4 })
    await page.mouse.up()
    await column.getByRole('button', { name: /^Write the plan, 11:00–12:00$/ }).waitFor()
    if (shots !== undefined) await page.locator('.cm-calendar').screenshot({ path: path.join(shots, 'calendar-week.png') })
  }, 30_000)

  it('its bottom edge dragged makes it shorter, kept in the block as height:', async () => {
    const body = page.locator('.cal-week__body')
    const before = (await body.boundingBox())!.height
    await page.locator('.cm-calendar').hover()
    const edge = (await page.locator('.cal__resize').boundingBox())!
    await page.mouse.move(edge.x + edge.width / 2, edge.y + edge.height / 2)
    await page.mouse.down()
    await page.mouse.move(edge.x + edge.width / 2, edge.y + edge.height / 2 - 150, { steps: 6 })
    await page.mouse.up()
    const plans = (): string => fs.readFileSync(path.join(vault, 'Plans.md'), 'utf8')
    await expect.poll(plans).toMatch(/```calendar\nview: month\nheight: \d+\n```/)
    const written = Number(/height: (\d+)/.exec(plans())![1])
    expect(Math.abs(written - (before - 150))).toBeLessThanOrEqual(2)
    await expect.poll(async () => Math.round((await body.boundingBox())!.height)).toBe(written)
  }, 30_000)

  it('scrolling up to a calendar from far below goes up steadily: drawn anew it never pushes back down', async () => {
    await page.getByRole('treeitem', { name: /^Long/ }).click()
    await page.waitForSelector('.cm-content')
    const scroller = page.locator('.cm-scroller')
    const top = (): Promise<number> => scroller.evaluate((s) => s.scrollTop)
    const box = (await scroller.boundingBox())!
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    // Up from the bottom, down again (the calendar dropped and drawn anew), and up once more.
    for (const pass of [1, 2]) {
      await scroller.evaluate((s) => s.scrollTo(0, s.scrollHeight))
      await page.waitForTimeout(400)
      let last = await top()
      const back: number[] = []
      for (let i = 0; i < 150 && last > 0; i++) {
        await page.mouse.wheel(0, -60)
        await page.waitForTimeout(40)
        const now = await top()
        if (now > last + 2) back.push(Math.round(now - last))
        last = now
      }
      // The first time, a calendar full of events can come out a little taller than guessed from an
      // empty one: one small correction. Drawn again it is known, and nothing moves at all.
      if (pass === 1) expect(back.length <= 1 && back.every((d) => d < 150), `pass 1 pushed back ${JSON.stringify(back)}`).toBe(true)
      else expect(back, 'pass 2 pushed back').toEqual([])
      expect(last).toBe(0)
    }
  }, 60_000)
})
