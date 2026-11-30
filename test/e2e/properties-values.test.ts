import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { _electron, type ElectronApplication, type Page } from 'playwright'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { quitApp, removeDir } from './helpers/app'

/**
 * Values that do not fit their property's type, and properties added while
 * "Hide empty" is on, in the running app on a copy of the fixture vault.
 *
 * A value that did not fit was shown as nothing (a number or date field cannot
 * show words, a switch cannot show `yes`), or accepted with no sign at all (an
 * email of `Text`, with a button that wrote to `mailto:Text`). A number field
 * cut what was typed to its digits, and a date changed in its picker lost its
 * time. Now a value is written as typed and, when it does not fit, shown as
 * written and marked.
 *
 * With "Hide empty" on, a property just added has no value yet, so it was
 * hidden the moment it was named.
 *
 * The mark said only "Not a number"; under the pointer with ⌘ it now says what
 * is wrong. A status's colours changed only by clicking a dot that stepped to
 * the next one; they are picked from all of them. A new property was named in a
 * field that opened focused, its type's name in it; it is made at once, named by
 * its type, with nothing focused, and renamed by clicking its name.
 */

const RUN = process.env['RECTO_E2E'] === '1'
const ROOT = path.resolve(__dirname, '../..')
const NOTE = [
  '---',
  'Email: vell@example.com',
  'Price: about 5',
  'Count: 3',
  'Due: 2026-11-28T10:30',
  'When: next week',
  'Done: yes',
  'Site: not a site',
  'Note: something',
  'Day: 28.11.2026',
  'Stage: In progress',
  'Tags: [soil, water]',
  'Flag: true',
  '---',
  'Body',
  '',
].join('\n')
const TYPES = { Email: 'email', Price: 'number', Count: 'number', Due: 'date', When: 'date', Done: 'checkbox', Site: 'url', Day: 'date', Stage: 'status', Flag: 'checkbox' }

describe.skipIf(!RUN)('property values and their types', { timeout: 40_000 }, () => {
  let app: ElectronApplication
  let page: Page
  let base = ''
  let vault = ''
  const note = (): string => fs.readFileSync(path.join(vault, 'Typed.md'), 'utf8')
  const row = (name: string) => page.locator('.prop', { has: page.locator('.prop__keyname', { hasText: new RegExp(`^${name}$`) }) })
  const shown = (name: string): Promise<string> => row(name).locator('.prop__input').inputValue({ timeout: 3000 })

  beforeAll(async () => {
    base = fs.mkdtempSync(path.join(os.tmpdir(), 'recto-e2e-props-values-'))
    vault = path.join(base, 'vault')
    const profile = path.join(base, 'profile')
    fs.cpSync(path.join(ROOT, 'test/fixtures/snapshot-vault'), vault, { recursive: true })
    fs.writeFileSync(path.join(vault, 'Typed.md'), NOTE)
    fs.writeFileSync(path.join(vault, 'No props yet.md'), 'Body\n')
    fs.writeFileSync(
      path.join(vault, 'Long note.md'),
      ['---', 'Stage: Not started', '---', ...Array.from({ length: 150 }, (_, i) => `Line ${i + 1} of a long note.`), ''].join('\n'),
    )
    fs.writeFileSync(path.join(vault, 'Stage one.md'), '---\nStage: In progress\n---\nIn progress stays in the body.\n')
    fs.writeFileSync(path.join(vault, 'Stage two.md'), '---\nStage: Done\n---\nBody\n')
    fs.writeFileSync(path.join(vault, 'Many props.md'), ['---', ...Array.from({ length: 30 }, (_, i) => `p${i + 1}: value ${i + 1}`), '---', 'Body', ''].join('\n'))
    fs.mkdirSync(path.join(vault, '.recto'), { recursive: true })
    fs.writeFileSync(path.join(vault, '.recto', 'properties.json'), JSON.stringify({ types: TYPES, hideEmpty: true }))
    fs.mkdirSync(profile)
    fs.writeFileSync(path.join(profile, 'app-state.json'), JSON.stringify({ lastVaultPath: vault }))
    app = await _electron.launch({
      args: ['-r', path.join(ROOT, 'scripts/snapshot-isolate.cjs'), ROOT, `--user-data-dir=${profile}`],
      env: { ...process.env, RECTO_ALLOW_REAL_VAULT: '1', RECTO_BOTS_MOCK: '1', RECTO_CLI_DIRS: '/nonexistent' },
    })
    page = await app.firstWindow()
    await page.waitForSelector('[role=treeitem]', { timeout: 60_000 })
    await page.getByRole('treeitem', { name: /Typed/ }).click()
    await page.waitForSelector('.props__head')
    await page.locator('.props__head').click()
    await page.waitForSelector('.prop__keyname')
  }, 120_000)

  afterAll(async () => {
    await quitApp(app)
    removeDir(base)
  }, 30_000)

  it('a value that does not fit its type is shown as written and marked, and the file keeps it', async () => {
    expect(await shown('Price')).toBe('about 5')
    await row('Price').getByRole('img', { name: /^Not a number/ }).waitFor({ timeout: 3000 })
    expect(await shown('When')).toBe('next week')
    await row('When').getByRole('img', { name: /^Not a date/ }).waitFor({ timeout: 3000 })
    expect(await shown('Done')).toBe('yes')
    await row('Done').getByRole('img', { name: /^Not true or false/ }).waitFor({ timeout: 3000 })
    await row('Site').getByRole('img', { name: /^Not a web address/ }).waitFor({ timeout: 3000 })
    expect(await row('Site').getByRole('button', { name: 'Open the address' }).count()).toBe(0)
    // A value that fits is not marked.
    expect(await row('Count').getByRole('img').count()).toBe(0)
    expect(note()).toBe(NOTE)
  })

  it('the mark says, under the pointer with ⌘, exactly what is wrong', async () => {
    const tip = (): Promise<string> =>
      page
        .locator('.tip')
        .textContent({ timeout: 500 })
        .then((text) => text ?? '')
        .catch(() => '')
    await row('Day').getByRole('img', { name: /^Not a date/ }).hover()
    await page.keyboard.down('Meta')
    await expect.poll(tip).toContain('Written day first: a date is year-month-day, as in 2026-11-28')
    await page.keyboard.up('Meta')
    await row('Price').getByRole('img', { name: /^Not a number/ }).hover()
    await page.keyboard.down('Meta')
    await expect.poll(tip).toContain('“about” before the number')
    await page.keyboard.up('Meta')
  })

  it('a status option’s colour is picked from all the colours, for the vault', async () => {
    const settings = (): { options?: Record<string, { name: string; colour: string }[]> } =>
      JSON.parse(fs.readFileSync(path.join(vault, '.recto', 'properties.json'), 'utf8'))
    const choose = row('Stage').getByRole('button', { name: 'Choose an option' })
    await choose.click()
    const options = page.getByRole('listbox', { name: 'Options' })
    await options.getByRole('button', { name: 'Edit In progress' }).click()
    await options.getByRole('radiogroup', { name: 'Colour of In progress' }).getByRole('radio', { name: 'Red' }).click()
    await expect.poll(() => settings().options?.['Stage']?.find((o) => o.name === 'In progress')?.colour).toBe('red')
    await expect.poll(() => row('Stage').locator('.prop-chip').first().getAttribute('class')).toContain('is-red')
    // The others keep theirs.
    expect(settings().options?.['Stage']?.find((o) => o.name === 'Done')?.colour).toBe('green')
    await choose.click()
  })

  it('an option renamed is renamed in every note that has it, after saying how many; renamed to another, the two merge', async () => {
    const settings = (): { options?: Record<string, { name: string; colour: string; group?: string }[]> } =>
      JSON.parse(fs.readFileSync(path.join(vault, '.recto', 'properties.json'), 'utf8'))
    const read = (name: string): string => fs.readFileSync(path.join(vault, `${name}.md`), 'utf8')
    const rename = async (from: string, to: string): Promise<void> => {
      // The options close after a rename; opened again for the next.
      const choose = row('Stage').getByRole('button', { name: 'Choose an option' })
      if ((await choose.getAttribute('aria-expanded')) !== 'true') await choose.click()
      const options = page.getByRole('listbox', { name: 'Options' })
      await options.getByRole('button', { name: `Edit ${from}` }).click()
      const name = options.getByRole('textbox', { name: `Name of ${from}` })
      // Nothing selected: the caret at the end.
      expect(await name.evaluate((el) => (el as HTMLInputElement).selectionStart === (el as HTMLInputElement).value.length)).toBe(true)
      await name.fill(to)
      await name.press('Enter')
    }

    await rename('In progress', 'Doing')
    const dialog = page.getByRole('alertdialog')
    await expect.poll(() => dialog.textContent()).toContain('2 notes')
    expect(read('Stage one')).toContain('Stage: In progress\n')
    await dialog.getByRole('button', { name: /^Rename in 2 notes/ }).click()
    await expect.poll(note).toContain('\nStage: Doing\n')
    await expect.poll(() => read('Stage one')).toBe('---\nStage: Doing\n---\nIn progress stays in the body.\n')
    expect(read('Stage two')).toBe('---\nStage: Done\n---\nBody\n')
    // The option keeps its colour and group, under its new name.
    await expect.poll(() => settings().options?.['Stage']?.find((o) => o.name === 'Doing')).toEqual({ name: 'Doing', colour: 'red', group: 'doing' })

    await rename('Doing', 'Done')
    await expect.poll(() => dialog.textContent()).toMatch(/merge/i)
    await dialog.getByRole('button', { name: /^Merge in 2 notes/ }).click()
    await expect.poll(note).toContain('\nStage: Done\n')
    await expect.poll(() => read('Stage one')).toContain('Stage: Done\n')
    await expect.poll(() => settings().options?.['Stage']?.map((o) => o.name)).toEqual(['Not started', 'Done'])
  })

  it('an email that is not one is written as typed, then marked, with no button to write to it', async () => {
    expect(await row('Email').getByRole('button', { name: 'Write an email' }).count()).toBe(1)
    await row('Email').locator('.prop__input').click()
    await page.keyboard.press('Meta+a')
    await page.keyboard.type('Text')
    await page.keyboard.press('Enter')
    await expect.poll(note).toContain('\nEmail: Text\n')
    await row('Email').getByRole('img', { name: /^Not an email address/ }).waitFor({ timeout: 3000 })
    expect(await row('Email').getByRole('button', { name: 'Write an email' }).count()).toBe(0)
  })

  it('a number typed with words is written as typed, not cut to its digits', async () => {
    await row('Count').locator('.prop__input').click()
    await page.keyboard.press('Meta+a')
    await page.keyboard.type('12 kg')
    await page.keyboard.press('Enter')
    await expect.poll(note).toContain('\nCount: 12 kg\n')
    await row('Count').getByRole('img', { name: /^Not a number/ }).waitFor({ timeout: 3000 })
    // Typed as a number again, it is one.
    await row('Count').locator('.prop__input').click()
    await page.keyboard.press('Meta+a')
    await page.keyboard.type('12')
    await page.keyboard.press('Enter')
    await expect.poll(note).toContain('\nCount: 12\n')
    await expect.poll(() => row('Count').getByRole('img').count()).toBe(0)
  })

  it('a date changed in its picker keeps its time', async () => {
    await row('Due').getByRole('button', { name: 'Choose a date' }).click()
    const calendar = page.getByRole('dialog', { name: 'Calendar' })
    await calendar.locator('.prop-cal__day:not(.is-outside)', { hasText: /^29$/ }).click()
    await expect.poll(note).toContain('\nDue: 2026-11-29T10:30\n')
  })

  it('a checkbox is ticked by its box; the calendar clears a date; ⋯ takes a property out, its menu walked with the arrows', async () => {
    const flag = row('Flag').getByRole('checkbox', { name: 'Flag' })
    expect(await flag.getAttribute('aria-checked')).toBe('true')
    await flag.click()
    await expect.poll(note).toContain('\nFlag: false\n')

    await row('Due').getByRole('button', { name: 'Choose a date' }).click()
    await page.getByRole('dialog', { name: 'Calendar' }).getByRole('button', { name: 'Clear' }).click()
    await expect.poll(note).toContain('\nDue:\n')

    await row('Flag').hover()
    await row('Flag').getByRole('button', { name: 'More for Flag' }).click()
    await page.getByRole('menu', { name: 'Flag actions' }).waitFor()
    // Down to the first item, up past it round to the last: Remove.
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('ArrowUp')
    expect(await page.evaluate(() => document.activeElement?.textContent ?? '')).toContain('Remove')
    await page.keyboard.press('Enter')
    await expect.poll(note, { timeout: 3000 }).not.toContain('Flag:')
  })

  it('with Hide empty on, a property just added or just emptied stays on show until the panel is closed', async () => {
    await page.locator('.props__add:not(.props__toggle)').click()
    await page.getByRole('menu', { name: 'Property type' }).getByRole('menuitem', { name: 'Text', exact: true }).click()
    await expect.poll(note).toContain('\nText:\n')
    expect(await row('Text').count()).toBe(1)

    await row('Note').locator('.prop__input').click()
    await page.keyboard.press('Meta+a')
    await page.keyboard.press('Backspace')
    await page.keyboard.press('Enter')
    await expect.poll(note).toContain('\nNote:\n')
    expect(await row('Note').count()).toBe(1)

    // Closed and opened again, Hide empty has them.
    await page.locator('.props__head').click()
    await page.locator('.props__head').click()
    await page.waitForSelector('.prop__keyname')
    expect(await row('Text').count()).toBe(0)
    expect(await row('Note').count()).toBe(0)
    // These two, and Due, cleared from its calendar above.
    await page.getByRole('button', { name: '3 hidden' }).waitFor({ timeout: 3000 })
  })

  it('there is no List: a list is a multi-select, and a value made in it is gray', async () => {
    const settings = (): { options?: Record<string, { name: string; colour: string }[]> } =>
      JSON.parse(fs.readFileSync(path.join(vault, '.recto', 'properties.json'), 'utf8'))
    expect(await row('Tags').locator('.prop-chip').allTextContents()).toEqual(['soil', 'water'])
    await row('Tags').getByRole('button', { name: 'Choose an option' }).click()
    await page.keyboard.type('compost')
    await page.keyboard.press('Enter')
    await expect.poll(note).toContain('\nTags: [soil, water, compost]\n')
    await expect.poll(() => settings().options?.['Tags']).toEqual([{ name: 'compost', colour: 'gray' }])
    await page.keyboard.press('Escape')
    await page.locator('.props__add:not(.props__toggle)').click()
    expect(await page.getByRole('menu', { name: 'Property type' }).getByRole('menuitem', { name: 'List', exact: true }).count()).toBe(0)
    await page.keyboard.press('Escape')
  })

  it('a property is made at once by its type, named by it, with nothing focused or selected; a second is “Checkbox 2”', async () => {
    const add = async (): Promise<void> => {
      await page.locator('.props__add:not(.props__toggle)').click()
      await page.getByRole('menu', { name: 'Property type' }).getByRole('menuitem', { name: 'Checkbox' }).click()
    }
    await add()
    await expect.poll(note).toContain('\nCheckbox: false\n')
    expect(await row('Checkbox').count()).toBe(1)
    expect(await page.evaluate(() => document.activeElement instanceof HTMLInputElement)).toBe(false)
    expect(await page.evaluate(() => window.getSelection()?.toString() ?? '')).toBe('')
    await add()
    await expect.poll(note).toContain('\nCheckbox 2: false\n')
  })

  it('a property’s name is changed by clicking it, the caret at its end, nothing selected; its type goes with it', async () => {
    const settings = (): { types?: Record<string, string> } => JSON.parse(fs.readFileSync(path.join(vault, '.recto', 'properties.json'), 'utf8'))
    await row('Checkbox 2').locator('.prop__keyname').click()
    const name = page.getByRole('textbox', { name: 'Name of Checkbox 2' })
    expect(await name.inputValue()).toBe('Checkbox 2')
    expect(await name.evaluate((el) => [(el as HTMLInputElement).selectionStart, (el as HTMLInputElement).selectionEnd])).toEqual([10, 10])
    for (let i = 0; i < 10; i++) await page.keyboard.press('Backspace')
    await page.keyboard.type('Ready')
    await page.keyboard.press('Enter')
    await expect.poll(note).toContain('\nReady: false\n')
    await expect.poll(() => settings().types?.['Ready']).toBe('checkbox')
  })

  it('the first property of a note with none is made with the properties left open, nothing focused', async () => {
    const file = (): string => fs.readFileSync(path.join(vault, 'No props yet.md'), 'utf8')
    await page.getByRole('treeitem', { name: /No props yet/ }).click()
    const head = page.locator('.props__head', { hasText: 'Add property' })
    await head.hover()
    await head.click()
    await page.getByRole('menu', { name: 'Property type' }).getByRole('menuitem', { name: 'Checkbox' }).click()
    await expect.poll(file).toMatch(/^---\nCheckbox: false\n---\n\n?Body\n$/)
    // The panel used to close here: the menu, losing focus as the note took its frontmatter, shut it.
    await page.waitForTimeout(300)
    expect(await page.locator('.props.is-collapsed').count()).toBe(0)
    expect(await row('Checkbox').count()).toBe(1)
    expect(await page.evaluate(() => document.activeElement instanceof HTMLInputElement)).toBe(false)
  })

  it('every property shows, however many: the panel does not scroll inside the note', async () => {
    await page.getByRole('treeitem', { name: /Many props/ }).click()
    await page.waitForSelector('.props__head')
    if ((await page.locator('.props.is-collapsed').count()) > 0) await page.locator('.props__head').click()
    await row('p30').waitFor()
    // A scroll of its own, inside a note that scrolls, read as a bug: the last ones looked cut off.
    expect(await page.locator('.props__body').evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(1)
  })

  it('renaming an option leaves the note where it is, on the properties, and closes the options', async () => {
    await page.getByRole('treeitem', { name: /Long note/ }).click()
    // This note's view only: the notes opened before may still be in the page, hidden.
    const view = page.locator('.md[data-path="Long note.md"]')
    const scroller = view.locator('.cm-scroller')
    await view.locator('.props__head').waitFor()
    // The caret far down in the body, as after writing there; then back up to the properties.
    await view.locator('.cm-content').click()
    await page.keyboard.press('Meta+End')
    // Its scroll to the caret done first: set before, the top is taken back by it.
    await expect.poll(() => scroller.evaluate((el) => el.scrollTop)).toBeGreaterThan(0)
    await page.waitForTimeout(300)
    await scroller.evaluate((el) => (el.scrollTop = 0))
    await expect.poll(() => scroller.evaluate((el) => el.scrollTop)).toBe(0)
    await view.locator('.props__head').waitFor()
    if ((await view.locator('.props.is-collapsed').count()) > 0) await view.locator('.props__head').click()
    const stage = view.locator('.prop', { has: page.locator('.prop__keyname', { hasText: /^Stage$/ }) })
    await stage.getByRole('button', { name: 'Choose an option' }).click()
    // Floating over the note, in the page's body, not inside the note's view.
    const options = page.getByRole('listbox', { name: 'Options' })
    await options.getByRole('button', { name: 'Edit Not started' }).click()
    // Scrolled down a little, the properties still in sight, as the note was when it jumped.
    await scroller.evaluate((el) => (el.scrollTop = 40))
    await page.waitForTimeout(300)
    // Still in sight, so the options are still open: scrolled out of sight, they close.
    expect(await options.count()).toBe(1)
    const top = await scroller.evaluate((el) => el.scrollTop)
    expect(top).toBeGreaterThan(0)
    await options.getByRole('textbox', { name: 'Name of Not started' }).fill('Waiting')
    await page.keyboard.press('Enter')
    await expect.poll(() => fs.readFileSync(path.join(vault, 'Long note.md'), 'utf8')).toContain('Stage: Waiting\n')
    await page.waitForTimeout(500)
    // It used to jump down into the body.
    expect(Math.abs((await scroller.evaluate((el) => el.scrollTop)) - top)).toBeLessThanOrEqual(2)
    // A name changed is done with: the options close.
    expect(await options.count()).toBe(0)
  })

  it('a pop-over closes as the note is scrolled, not left floating over the window when what opened it is gone', async () => {
    await page.getByRole('treeitem', { name: /Long note/ }).click()
    const view = page.locator('.md[data-path="Long note.md"]')
    await view.locator('.props__head').waitFor()
    if ((await view.locator('.props.is-collapsed').count()) > 0) await view.locator('.props__head').click()
    await view.locator('.props__add:not(.props__toggle)').click()
    const menu = page.getByRole('menu', { name: 'Property type' })
    await menu.waitFor()
    // The wheel over the note's text, clear of the menu.
    const box = (await view.locator('.cm-content').boundingBox())!
    await page.mouse.move(box.x + box.width - 40, box.y + 400)
    await page.mouse.wheel(0, 500)
    await expect.poll(() => menu.count()).toBe(0)
  })

  it('the properties stay open or closed in each note as they were left there, after a restart too', async () => {
    const open = async (name: string): Promise<boolean> => {
      await page.getByRole('treeitem', { name: new RegExp(`^${name}`) }).first().click()
      const view = page.locator(`.md[data-path="${name}.md"]`)
      await view.locator('.props__head').waitFor()
      return (await view.locator('.props.is-collapsed').count()) === 0
    }
    const head = (name: string) => page.locator(`.md[data-path="${name}.md"] .props__head`)
    // Opened in one note.
    if (!(await open('Stage one'))) await head('Stage one').click()
    // Another, never opened: closed.
    expect(await open('Stage two')).toBe(false)
    // Back: still open.
    expect(await open('Stage one')).toBe(true)
    // Closed there, it stays closed there.
    await head('Stage one').click()
    expect(await open('Stage two')).toBe(false)
    expect(await open('Stage one')).toBe(false)
    // Opened again; kept for the vault, in .recto, for the next time Recto opens it.
    await head('Stage one').click()
    const kept = (): string[] => {
      try {
        return (JSON.parse(fs.readFileSync(path.join(vault, '.recto', 'properties-open.json'), 'utf8')) as { notes: string[] }).notes
      } catch {
        return []
      }
    }
    await expect.poll(kept).toContain('Stage one.md')
    expect(kept()).not.toContain('Stage two.md')
  })
})
