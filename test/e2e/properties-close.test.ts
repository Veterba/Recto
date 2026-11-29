import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { _electron, type ElectronApplication, type Page } from 'playwright'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { quitApp, removeDir } from './helpers/app'

/**
 * The properties panel closes from its head whatever is open in it: the type
 * menu of a property being added, its name, a property's type menu, an
 * option list, a value being typed. A property still being made is dropped;
 * a value being typed is written. It used to stay open: the menu, losing the
 * focus, shut the panel under the press, its head became "Add property", and
 * the click opened it all again. Runs with `npm run test:e2e`.
 */

const RUN = process.env['RECTO_E2E'] === '1'
const ROOT = path.resolve(__dirname, '../..')
const SHAPES: Record<string, string> = {
  table: '| Column 1 | Column 2 |\n| --- | --- |\n| a | b |\n',
  heading: '# Heading\n\ntext\n',
  code: '```js\nlet a = 1\n```\n',
  list: '- one\n- two\n',
  empty: '',
}

describe.skipIf(!RUN)('closing the properties panel', () => {
  let app: ElectronApplication
  let page: Page
  let base = ''
  let vault = ''
  const props = (): string => fs.readFileSync(path.join(vault, 'With props.md'), 'utf8').split('---')[1]!

  beforeAll(async () => {
    base = fs.mkdtempSync(path.join(os.tmpdir(), 'recto-e2e-props-close-'))
    vault = path.join(base, 'vault')
    fs.cpSync(path.join(ROOT, 'test/fixtures/snapshot-vault'), vault, { recursive: true })
    for (const [name, text] of Object.entries(SHAPES)) fs.writeFileSync(path.join(vault, `Starts with ${name}.md`), text)
    fs.writeFileSync(path.join(vault, 'With props.md'), '---\nstatus: draft\nStage: Done\n---\n| a | b |\n| --- | --- |\n| 1 | 2 |\n')
    fs.mkdirSync(path.join(vault, '.recto'), { recursive: true })
    fs.writeFileSync(path.join(vault, '.recto', 'properties.json'), JSON.stringify({ types: { Stage: 'status' } }))
    fs.mkdirSync(path.join(base, 'profile'))
    fs.writeFileSync(path.join(base, 'profile', 'app-state.json'), JSON.stringify({ lastVaultPath: vault }))
    app = await _electron.launch({
      args: ['-r', path.join(ROOT, 'scripts/snapshot-isolate.cjs'), ROOT, `--user-data-dir=${path.join(base, 'profile')}`],
      env: { ...process.env, RECTO_ALLOW_REAL_VAULT: '1' },
    })
    page = await app.firstWindow()
    await page.waitForSelector('[role=treeitem]', { timeout: 60_000 })
  }, 120_000)

  afterAll(async () => {
    await quitApp(app)
    removeDir(base)
  }, 30_000)

  it.each(Object.keys(SHAPES))('a note that starts with a %s: Add property, then the head, closes it again', async (shape) => {
    await page.getByRole('treeitem', { name: new RegExp(`Starts with ${shape}`) }).click()
    const add = page.locator('.props__head', { hasText: 'Add property' })
    await add.hover()
    await add.click()
    await page.getByRole('menu', { name: 'Property type' }).waitFor()
    await page.locator('.props__head').click()
    await expect.poll(() => page.locator('.props.is-collapsed').count()).toBe(1)
    expect(await page.locator('.props__head').textContent()).toContain('Add property')
  })

  it('closes from every half-done step; a property being made is dropped, a value being typed is written', async () => {
    await page.getByRole('treeitem', { name: /With props/ }).click()
    const open = async (): Promise<void> => {
      await page.waitForSelector('.props__head')
      if ((await page.locator('.props.is-collapsed').count()) > 0) await page.locator('.props__head').click()
      await page.waitForSelector('.props__body')
    }
    const close = async (): Promise<void> => {
      await page.locator('.props__head').click()
      await expect.poll(() => page.locator('.props.is-collapsed').count()).toBe(1)
    }

    // Its type menu open: nothing is made until a type is picked.
    await open()
    await page.locator('.props__add:not(.props__toggle)').click()
    await page.getByRole('menu', { name: 'Property type' }).waitFor()
    await close()

    await open()
    await page.locator('.prop', { hasText: 'status' }).hover()
    await page.getByRole('button', { name: 'Type of status' }).click()
    await close()

    await open()
    await page.locator('.prop', { hasText: 'Stage' }).getByRole('button', { name: 'Choose an option' }).click()
    await close()

    await open()
    await page.locator('.prop', { hasText: 'status' }).locator('.prop__input').click()
    await page.keyboard.press('End')
    await page.keyboard.type(' x')
    await close()

    await expect.poll(props, { timeout: 5_000 }).toBe('\nstatus: draft x\nStage: Done\n')
  }, 30_000)
})
