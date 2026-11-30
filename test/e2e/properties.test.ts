import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { _electron, type ElectronApplication, type Page } from 'playwright'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { quitApp, removeDir } from './helpers/app'

/**
 * Typing in the properties above a note, in the running app on a copy of the
 * fixture vault. A value used to be written on every key: the field lost focus
 * after the first one, the keys after it went nowhere, and spaces were trimmed
 * away as they were typed.
 */

const RUN = process.env['RECTO_E2E'] === '1'
const ROOT = path.resolve(__dirname, '../..')

describe.skipIf(!RUN)('properties', { timeout: 40_000 }, () => {
  let app: ElectronApplication
  let page: Page
  let base = ''
  let vault = ''
  const handbook = (): string => fs.readFileSync(path.join(vault, 'Handbook.md'), 'utf8')
  /** A property added: made at once, named by its type, then renamed by clicking its name. */
  const add = async (type: string, name: string): Promise<void> => {
    await page.locator('.props__add:not(.props__toggle)').click()
    await page.getByRole('menu', { name: 'Property type' }).getByRole('menuitem', { name: type, exact: true }).click()
    await page.locator('.prop__keyname', { hasText: new RegExp(`^${type}$`) }).click()
    await page.keyboard.press('Meta+a')
    await page.keyboard.type(name)
    await page.keyboard.press('Enter')
  }
  const status = () => page.locator('.prop', { has: page.locator('.prop__keyname', { hasText: /^status$/ }) }).locator('.prop__input')

  beforeAll(async () => {
    base = fs.mkdtempSync(path.join(os.tmpdir(), 'recto-e2e-props-'))
    vault = path.join(base, 'vault')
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
    await page.getByRole('treeitem', { name: /Handbook/ }).click()
    await page.waitForSelector('.props__head')
    await page.locator('.props__head').click()
    await page.waitForSelector('.prop__input')
    // The rows come in one after another: clicked while still moving, Playwright scrolls the note to try again.
    await page.waitForFunction(() =>
      document.getAnimations().every((a) => a.playState !== 'running' || !((a.effect as KeyframeEffect | null)?.target as Element | null)?.closest('.props')),
    )
  }, 120_000)

  afterAll(async () => {
    await quitApp(app)
    removeDir(base)
  }, 30_000)

  it('a text value keeps focus and every key while typed, spaces included, and is written on Enter', async () => {
    await status().click()
    await page.keyboard.press('End')
    // Pauses longer than the editor's save debounce: each key used to be a write.
    for (const key of ' in progress') {
      await page.keyboard.type(key)
      await page.waitForTimeout(150)
    }
    // End moves the caret, not the note: scrolled away, the properties left the screen with the field.
    expect(await page.locator('.cm-scroller').evaluate((e) => e.scrollTop)).toBe(0)
    expect(await page.evaluate(() => document.activeElement?.classList.contains('prop__input'))).toBe(true)
    // Nothing written while typing.
    expect(handbook()).toContain('status: draft\n')
    await page.keyboard.press('Enter')
    await expect.poll(handbook).toContain('status: draft in progress\n')
  })

  it('Escape drops what was typed', async () => {
    await status().click()
    await page.keyboard.press('End')
    await page.keyboard.type(' and more')
    await page.keyboard.press('Escape')
    await page.waitForTimeout(600)
    expect(handbook()).toContain('status: draft in progress\n')
    expect(await status().inputValue()).toBe('draft in progress')
  })

  it('a list is a multi-select: a value made in it keeps its space, and the list its shape', async () => {
    const tags = page.locator('.prop', { has: page.locator('.prop__keyname', { hasText: /^tags$/ }) })
    await tags.getByRole('button', { name: 'Choose an option' }).click()
    await page.keyboard.type('field notes')
    await page.keyboard.press('Enter')
    await expect.poll(handbook).toContain('tags: [handbook, reference, field notes]\n')
    await page.keyboard.press('Escape')
  })

  it('the note does not jump while a property is changed', async () => {
    const top = await page.locator('.cm-scroller').evaluate((e) => e.scrollTop)
    await status().click()
    await page.keyboard.press('End')
    await page.keyboard.type('!')
    await page.keyboard.press('Enter')
    await expect.poll(handbook).toContain('status: draft in progress!\n')
    expect(await page.locator('.cm-scroller').evaluate((e) => e.scrollTop)).toBe(top)
  })

  it('a description under the title is the description property, written on Enter, and not a row', async () => {
    const description = page.getByRole('textbox', { name: 'Description' })
    // Empty, it takes no room: pointing at the title opens it.
    await page.locator('.note-title__input').hover()
    await description.click()
    await page.keyboard.type('Where the editor is put through its paces')
    await page.keyboard.press('Enter')
    await expect.poll(handbook).toContain('description: Where the editor is put through its paces\n')
    expect(await page.locator('.prop__keyname', { hasText: /^description$/ }).count()).toBe(0)
    // Emptied, the property goes.
    await description.click()
    await page.keyboard.press('Meta+a')
    await page.keyboard.press('Backspace')
    await page.keyboard.press('Enter')
    await expect.poll(handbook).not.toContain('description:')
  })

  it('a property is added by its type, then renamed; a URL opens from its button; its type is the vault’s', async () => {
    await add('URL', 'Site')
    await expect.poll(handbook).toContain('\nSite:\n')
    const row = page.locator('.prop', { has: page.locator('.prop__keyname', { hasText: /^Site$/ }) })
    await row.locator('input[type=url]').click()
    await page.keyboard.type('https://example.org/guide')
    await page.keyboard.press('Enter')
    await expect.poll(handbook).toContain('Site: https://example.org/guide\n')
    await row.getByRole('button', { name: 'Open the address' }).waitFor()
    const settings = (): unknown => JSON.parse(fs.readFileSync(path.join(vault, '.recto', 'properties.json'), 'utf8'))
    await expect.poll(settings).toMatchObject({ types: { Site: 'url' }, options: {} })

    // From its icon, another type: the value kept where it can be.
    await row.getByRole('button', { name: 'Type of Site' }).click()
    await page.getByRole('menu', { name: 'Property type' }).getByRole('menuitem', { name: 'Text' }).click()
    await expect.poll(settings).toMatchObject({ types: { Site: 'text' }, options: {} })
    expect(handbook()).toContain('Site: https://example.org/guide\n')
    expect(await row.getByRole('button', { name: 'Open the address' }).count()).toBe(0)
  })

  it('a status is picked from Not started, In progress and Done; a multi-select makes options as you type, gray, for the vault', async () => {
    const row = (name: string) => page.locator('.prop', { has: page.locator('.prop__keyname', { hasText: new RegExp(`^${name}$`) }) })

    await add('Status', 'Stage')
    await row('Stage').getByRole('button', { name: 'Choose an option' }).click()
    const options = page.getByRole('listbox', { name: 'Options' })
    expect(await options.locator('.prop-pop__heading').allTextContents()).toEqual(['To do', 'In progress', 'Complete'])
    await options.getByRole('option').filter({ hasText: 'In progress' }).locator('.prop-options__pick').click()
    await expect.poll(handbook).toContain('Stage: In progress\n')
    await expect.poll(() => row('Stage').locator('.prop-chip--status').textContent()).toBe('In progress')

    await add('Multi-select', 'Topics')
    await row('Topics').getByRole('button', { name: 'Choose an option' }).click()
    await page.keyboard.type('Soil')
    await page.keyboard.press('Enter')
    await page.getByRole('textbox', { name: 'Search or make an option' }).fill('Water')
    await page.keyboard.press('Enter')
    await expect.poll(handbook).toContain('Topics: [Soil, Water]\n')
    const settings = (): { options?: Record<string, { name: string; colour: string }[]> } =>
      JSON.parse(fs.readFileSync(path.join(vault, '.recto', 'properties.json'), 'utf8'))
    await expect.poll(() => settings().options?.['Topics']?.map((o) => o.name)).toEqual(['Soil', 'Water'])
    // Gray until a colour is picked for them.
    expect(settings().options!['Topics']!.map((o) => o.colour)).toEqual(['gray', 'gray'])
    // Picked again, taken off.
    await page.getByRole('listbox', { name: 'Options' }).getByRole('option').filter({ hasText: 'Soil' }).locator('.prop-options__pick').click()
    await expect.poll(handbook).toContain('Topics: [Water]\n')
    await page.keyboard.press('Escape')
  })

  it('a row dragged by its handle moves in the file; a property hidden stays in it, and comes back from “N hidden”; empty ones hide too', async () => {
    const keys = (): string[] => [...handbook().split('---')[1]!.matchAll(/^([^\s:-][^:]*):/gm)].map((m) => m[1]!)
    const before = keys()
    expect(before.slice(0, 3)).toEqual(['title', 'tags', 'status'])
    // The drag as the browser hands it over: the handle's dragstart, the row's dragover and drop.
    // In steps, as a real drag comes: the app draws the row as dragged before the pointer reaches another.
    const send = (name: string, type: string, grip = false): Promise<void> =>
      page.evaluate(
        ([n, t, g]) => {
          const w = window as unknown as { dragData?: DataTransfer }
          w.dragData ??= new DataTransfer()
          const r = [...document.querySelectorAll('.prop')].find((el) => el.querySelector('.prop__keyname')?.textContent === n)!
          ;(g ? r.querySelector('.prop__grip')! : r).dispatchEvent(new DragEvent(t as string, { bubbles: true, cancelable: true, dataTransfer: w.dragData }))
        },
        [name, type, grip] as const,
      )
    await send('status', 'dragstart', true)
    await page.waitForSelector('.prop.is-dragging')
    await send('title', 'dragover')
    await page.waitForSelector('.prop.is-drop-before')
    await send('title', 'drop')
    await expect.poll(() => keys().slice(0, 3)).toEqual(['status', 'title', 'tags'])

    const row = (name: string) => page.locator('.prop', { has: page.locator('.prop__keyname', { hasText: new RegExp(`^${name}$`) }) })
    // From the row's ⋯, a glass menu over the note.
    await row('tags').hover()
    await row('tags').getByRole('button', { name: 'More for tags' }).click()
    await page.getByRole('menu', { name: 'tags actions' }).getByRole('menuitem', { name: 'Hide in every note' }).click()
    await expect.poll(() => row('tags').count()).toBe(0)
    expect(handbook()).toContain('tags: [')
    const settings = (): { hidden?: string[]; hideEmpty?: boolean } => JSON.parse(fs.readFileSync(path.join(vault, '.recto', 'properties.json'), 'utf8'))
    await expect.poll(() => settings().hidden).toEqual(['tags'])
    await page.getByRole('button', { name: '1 hidden' }).click()
    await row('tags').getByRole('button', { name: 'More for tags' }).click()
    await page.getByRole('menu', { name: 'tags actions' }).getByRole('menuitem', { name: 'Show in every note' }).click()
    await expect.poll(() => settings().hidden).toEqual([])

    // An empty one, then Hide empty.
    await add('Text', 'Blank')
    await expect.poll(() => row('Blank').count()).toBe(1)
    await page.getByRole('button', { name: 'View options' }).click()
    await page.getByRole('menuitemcheckbox', { name: 'Hide empty properties' }).click()
    await expect.poll(() => row('Blank').count()).toBe(0)
    await expect.poll(() => settings().hideEmpty).toBe(true)
    await page.getByRole('button', { name: 'View options' }).click()
    expect(await page.getByRole('menuitemcheckbox', { name: 'Hide empty properties' }).getAttribute('aria-checked')).toBe('true')
    await page.getByRole('menuitemcheckbox', { name: 'Hide empty properties' }).click()
    await expect.poll(() => row('Blank').count()).toBe(1)
  })

  it('a card changed on its board shows in its open note, whose next save keeps it', async () => {
    const card = 'Recto/Boards/Launch/Write the announcement.md'
    const file = (): string => fs.readFileSync(path.join(vault, card), 'utf8')
    await page.keyboard.press('Meta+o')
    await page.keyboard.type('Write the announcement')
    await page.waitForTimeout(300)
    await page.keyboard.press('Enter')
    // A card opens on its board, in the card panel; from there, as a note.
    await page.getByText('Open as note').click()
    await page.waitForFunction(() => document.querySelector('.props__summary')?.textContent?.includes('priority high') === true)
    // What the board's card panel does: read the card, change a field, write it (use-board-cards editCard).
    await page.evaluate(
      async ([p, text]) => {
        const api = (window as unknown as { api: { invoke: (c: string, ...a: unknown[]) => Promise<unknown> } }).api
        await api.invoke('fs:write', p, text)
      },
      [card, file().replace('priority: high', 'priority: low')] as const,
    )
    await page.waitForFunction(() => document.querySelector('.props__summary')?.textContent?.includes('priority low') === true, undefined, {
      timeout: 5000,
    })
    await page.locator('.cm-content').first().focus()
    await page.keyboard.press('Meta+End')
    await page.keyboard.type(' more')
    await expect.poll(file, { timeout: 5000 }).toContain(' more')
    expect(file()).toContain('priority: low')
  })
})
