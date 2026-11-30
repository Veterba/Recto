import { spawn, type ChildProcess } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { ELECTRON, freePort, removeDir, stopProcess } from './helpers/app'

/**
 * A file's or folder's own icon and colour, picked from its menu in the sidebar, driven like a person
 * would: kept in `.recto/icons.json`, carried along by a rename in Recto and found again after one in
 * the Finder, put back by Reset; the same on a canvas in the Canvas list. Runs with `npm run test:e2e`.
 */

const RUN = process.env['RECTO_E2E'] === '1'
const ROOT = path.resolve(__dirname, '../..')
let PORT = 0
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

type Cdp = { call: (method: string, params?: object) => Promise<{ result?: { result?: { value?: unknown } } }>; close: () => void }

async function connect(): Promise<Cdp> {
  let targets: { type: string; webSocketDebuggerUrl: string }[] = []
  for (let i = 0; i < 60 && targets.length === 0; i++) {
    try {
      targets = ((await (await fetch(`http://127.0.0.1:${PORT}/json`)).json()) as typeof targets).filter((t) => t.type === 'page')
    } catch {
      await sleep(500)
    }
  }
  const ws = new WebSocket(targets[0]!.webSocketDebuggerUrl)
  await new Promise((resolve) => (ws.onopen = resolve))
  let id = 0
  const pending = new Map<number, (value: never) => void>()
  ws.onmessage = (m) => {
    const data = JSON.parse(String(m.data)) as { id?: number }
    if (data.id !== undefined) pending.get(data.id)?.(data as never)
  }
  return {
    call: (method, params = {}) =>
      new Promise((resolve) => {
        const n = ++id
        pending.set(n, resolve)
        ws.send(JSON.stringify({ id: n, method, params }))
      }),
    close: () => ws.close(),
  }
}

describe.skipIf(!RUN)('icons and colours in the sidebar', () => {
  let app: ChildProcess
  let vault = ''
  let userData = ''
  let cdp: Cdp
  const evaluate = async (expression: string): Promise<unknown> =>
    (await cdp.call('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result?.result?.value
  const saved = (): Record<string, { icon?: string; color?: string; born?: number }> => {
    try {
      return JSON.parse(fs.readFileSync(path.join(vault, '.recto', 'icons.json'), 'utf8'))
    } catch {
      return {}
    }
  }
  /** The icon a tree row draws (lucide's class) and the colour it is given, or null when the row is not there. */
  const rowIcon = (label: string): Promise<unknown> =>
    evaluate(
      `(() => { const el = [...document.querySelectorAll('[role=treeitem]')].find((e) => e.querySelector('.tree__name')?.textContent === ${JSON.stringify(label)}); if (!el) return null; const span = el.querySelector('.tree__icon'); return { icon: [...span.querySelector('svg').classList].find((c) => c.startsWith('lucide-')), colour: span.style.color } })()`,
    )
  /** Right-click the row (`rows`) whose name (`name`) is `label`, then choose `item` from its menu. */
  const menuOn = async (rows: string, name: string, label: string, item: string): Promise<void> => {
    await evaluate(
      `(() => { const el = [...document.querySelectorAll(${JSON.stringify(rows)})].find((e) => e.querySelector(${JSON.stringify(name)})?.textContent === ${JSON.stringify(label)}); el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 40, clientY: 60 })); return 1 })()`,
    )
    await sleep(300)
    await evaluate(
      `[...document.querySelectorAll('[role=menuitem]')].find((e) => e.textContent.includes(${JSON.stringify(item)}))?.click() ?? null`,
    )
    await sleep(300)
  }
  const treeMenu = (label: string, item: string): Promise<void> => menuOn('[role=treeitem]', '.tree__name', label, item)
  const picker = (): Promise<unknown> => evaluate('document.querySelector(\'[role=dialog][aria-label="Icon and colour"]\') !== null')
  const key = async (key: string, code: string, keyCode: number, text?: string): Promise<void> => {
    await cdp.call('Input.dispatchKeyEvent', {
      type: 'keyDown',
      key,
      code,
      windowsVirtualKeyCode: keyCode,
      ...(text !== undefined ? { text } : {}),
    })
    await cdp.call('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: keyCode })
  }
  /** Press the colour pad at (x, y), each 0-1 across it, and let go: the colour there is saved. */
  const padAt = async (x: number, y: number): Promise<void> => {
    const box = (await evaluate(
      "(() => { const r = document.querySelector('.icon-pick__pad').getBoundingClientRect(); return [r.x, r.y, r.width, r.height] })()",
    )) as [number, number, number, number]
    const at = { x: box[0] + box[2] * x, y: box[1] + box[3] * y }
    for (const type of ['mousePressed', 'mouseReleased'])
      await cdp.call('Input.dispatchMouseEvent', { type, ...at, button: 'left', clickCount: 1 })
    await sleep(300)
  }
  /** `#rrggbb` as the style the row is given reads back. */
  const rgb = (hex: string): string => {
    const n = Number.parseInt(hex.slice(1), 16)
    return `rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`
  }
  /** Search the picker's icons and take the first, with Enter. */
  const searchAndPick = async (text: string): Promise<void> => {
    await evaluate("document.querySelector('.icon-pick__search').focus()")
    await cdp.call('Input.insertText', { text })
    await sleep(200)
    await key('Enter', 'Enter', 13, '\r')
    await sleep(300)
  }
  async function until(check: () => Promise<boolean> | boolean, ms = 10_000): Promise<void> {
    const started = Date.now()
    while (!(await check())) {
      if (Date.now() - started > ms) throw new Error('Timed out waiting.')
      await sleep(200)
    }
  }

  beforeAll(async () => {
    vault = fs.mkdtempSync(path.join(os.tmpdir(), 'recto-e2e-icons-'))
    userData = fs.mkdtempSync(path.join(os.tmpdir(), 'recto-e2e-data-'))
    fs.mkdirSync(path.join(vault, 'Work'))
    fs.writeFileSync(path.join(vault, 'Work', 'plan.md'), '# Plan\n')
    fs.writeFileSync(path.join(vault, 'Ideas.md'), '# Ideas\n')
    fs.mkdirSync(path.join(vault, 'Recto', 'Canvas'), { recursive: true })
    fs.writeFileSync(path.join(vault, 'Recto', 'Canvas', 'Garden.canvas'), '{"nodes":[],"edges":[]}\n')
    fs.writeFileSync(path.join(userData, 'app-state.json'), JSON.stringify({ lastVaultPath: vault }))
    fs.mkdirSync(path.join(vault, '.recto'))
    fs.writeFileSync(path.join(vault, '.recto', 'topics-settings.json'), JSON.stringify({ enabled: false }))
    PORT = await freePort()
    app = spawn(
      ELECTRON,
      ['-r', path.join(ROOT, 'scripts/snapshot-isolate.cjs'), ROOT, `--user-data-dir=${userData}`, `--remote-debugging-port=${PORT}`],
      { stdio: 'ignore', detached: true, env: { ...process.env, RECTO_ALLOW_REAL_VAULT: '1' } },
    )
    cdp = await connect()
    await until(async () => (await rowIcon('Work')) !== null, 30_000)
  }, 60_000)

  afterAll(async () => {
    cdp?.close()
    await stopProcess(app)
    removeDir(vault)
    removeDir(userData)
  }, 30_000)

  it('a colour is applied at once and the picker stays; an icon picked closes it', async () => {
    expect(await rowIcon('Work')).toEqual({ icon: 'lucide-folder', colour: '' })
    await treeMenu('Work', 'Icon and colour…')
    expect(await picker()).toBe(true)

    // Blue sits about 60% across the pad (hue 215°).
    await padAt(0.6, 0.5)
    await until(() => saved()['Work']?.color !== undefined)
    const blue = saved()['Work']!.color!
    expect(blue).toMatch(/^#[0-9a-f]{6}$/)
    const [r, g, b] = [1, 3, 5].map((i) => Number.parseInt(blue.slice(i, i + 2), 16))
    expect(b).toBeGreaterThan(r!)
    expect(b).toBeGreaterThan(g!)
    expect(await rowIcon('Work')).toEqual({ icon: 'lucide-folder', colour: rgb(blue) })
    expect(await picker()).toBe(true)

    await searchAndPick('brief')
    await until(() => saved()['Work']?.icon === 'briefcase')
    expect(saved()['Work']).toMatchObject({ icon: 'briefcase', color: blue })
    expect(saved()['Work']!.born).toBe(fs.statSync(path.join(vault, 'Work')).birthtimeMs)
    expect(await rowIcon('Work')).toEqual({ icon: 'lucide-briefcase', colour: rgb(blue) })
    expect(await picker()).toBe(false)
  }, 30_000)

  it('dragging on the pad colours the row as it moves, and past the right edge the handle stays at the right', async () => {
    await treeMenu('Ideas', 'Icon and colour…')
    const box = (await evaluate(
      "(() => { const r = document.querySelector('.icon-pick__pad').getBoundingClientRect(); return [r.x, r.y, r.width, r.height] })()",
    )) as [number, number, number, number]
    const mouse = (type: string, x: number): Promise<unknown> =>
      cdp.call('Input.dispatchMouseEvent', {
        type,
        x,
        y: box[1] + box[3] / 2,
        button: 'left',
        buttons: type === 'mouseReleased' ? 0 : 1,
        clickCount: 1,
      })
    const handleLeft = async (): Promise<number> =>
      Number.parseFloat(String(await evaluate("document.querySelector('.icon-pick__pad .arcpick__handle')?.style.left ?? 'NaN'")))
    const rowColour = async (): Promise<unknown> => ((await rowIcon('Ideas')) as { colour: string } | null)?.colour

    await mouse('mousePressed', box[0] + box[2] * 0.3)
    await sleep(150)
    const first = await rowColour()
    expect(first).not.toBe('')
    await mouse('mouseMoved', box[0] + box[2] * 0.7)
    await sleep(150)
    // Not saved yet, already on the row.
    expect(await rowColour()).not.toBe(first)
    expect(saved()['Ideas.md']).toBeUndefined()
    // Well past the right edge: the handle stays at the right end instead of wrapping to the left.
    await mouse('mouseMoved', box[0] + box[2] + 120)
    await sleep(150)
    expect(await handleLeft()).toBeGreaterThan(95)
    await mouse('mouseReleased', box[0] + box[2] + 120)
    await until(() => saved()['Ideas.md']?.color !== undefined)
    expect(await handleLeft()).toBeGreaterThan(95)
    expect(await rowColour()).toBe(rgb(saved()['Ideas.md']!.color!))

    await evaluate("document.querySelector('.icon-pick__clear').click()")
    await until(() => saved()['Ideas.md'] === undefined)
    await key('Escape', 'Escape', 27)
    await sleep(300)
  }, 30_000)

  it('the intensity slider takes a colour to black and white at its left end, and to fully saturated at its right', async () => {
    await treeMenu('Ideas', 'Icon and colour…')
    await padAt(0.6, 0.5)
    await until(() => saved()['Ideas.md']?.color !== undefined)
    const channelsOf = (hex: string): number[] => [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16))
    const spread = (hex: string): number => Math.max(...channelsOf(hex)) - Math.min(...channelsOf(hex))
    const before = spread(saved()['Ideas.md']!.color!)
    const slider = (await evaluate(
      "(() => { const r = document.querySelector('.icon-pick__saturation .strength__track').getBoundingClientRect(); return [r.x, r.y, r.width, r.height] })()",
    )) as [number, number, number, number]
    const press = async (x: number): Promise<void> => {
      for (const type of ['mousePressed', 'mouseReleased'])
        await cdp.call('Input.dispatchMouseEvent', { type, x, y: slider[1] + slider[3] / 2, button: 'left', clickCount: 1 })
    }

    await press(slider[0] + 2)
    await until(() => spread(saved()['Ideas.md']!.color!) === 0)
    expect(await rowIcon('Ideas')).toMatchObject({ colour: rgb(saved()['Ideas.md']!.color!) })

    await press(slider[0] + slider[2] - 2)
    await until(() => spread(saved()['Ideas.md']!.color!) > before)

    await evaluate("document.querySelector('.icon-pick__clear').click()")
    await until(() => saved()['Ideas.md'] === undefined)
    await key('Escape', 'Escape', 27)
    await sleep(300)
  }, 30_000)

  it('Escape closes the picker without changing anything', async () => {
    await treeMenu('Ideas', 'Icon and colour…')
    expect(await picker()).toBe(true)
    await key('Escape', 'Escape', 27)
    await sleep(300)
    expect(await picker()).toBe(false)
    expect(saved()['Ideas']).toBeUndefined()
  }, 30_000)

  it('a folder renamed in Recto keeps its icon', async () => {
    await treeMenu('Work', 'Rename')
    await evaluate("(() => { const i = document.querySelector('.dialog__input'); i.focus(); i.select(); return 1 })()")
    await cdp.call('Input.insertText', { text: 'Jobs' })
    await key('Enter', 'Enter', 13, '\r')
    await until(() => fs.existsSync(path.join(vault, 'Jobs')))
    await until(() => saved()['Jobs'] !== undefined)
    expect(saved()['Work']).toBeUndefined()
    await until(
      async () =>
        JSON.stringify(await rowIcon('Jobs')) === JSON.stringify({ icon: 'lucide-briefcase', colour: rgb(saved()['Jobs']!.color!) }),
    )
  }, 30_000)

  it('a note renamed in the Finder keeps its icon', async () => {
    await treeMenu('Ideas', 'Icon and colour…')
    await padAt(0.15, 0.5)
    await until(() => saved()['Ideas.md']?.color !== undefined)
    // "No colour" takes it off again, the icon kept.
    await evaluate("document.querySelector('.icon-pick__clear').click()")
    await until(() => saved()['Ideas.md'] === undefined)
    await padAt(0.15, 0.5)
    await until(() => saved()['Ideas.md']?.color !== undefined)
    const yellow = saved()['Ideas.md']!.color!
    await searchAndPick('lightbulb')
    await until(() => saved()['Ideas.md']?.icon === 'lightbulb')

    fs.renameSync(path.join(vault, 'Ideas.md'), path.join(vault, 'Thoughts.md'))
    await until(() => saved()['Thoughts.md'] !== undefined)
    expect(saved()['Thoughts.md']).toMatchObject({ icon: 'lightbulb', color: yellow })
    expect(saved()['Ideas.md']).toBeUndefined()
    await until(async () => JSON.stringify(await rowIcon('Thoughts')) === JSON.stringify({ icon: 'lucide-lightbulb', colour: rgb(yellow) }))
  }, 30_000)

  it('Reset puts back the kind’s own icon in the theme’s colour', async () => {
    await treeMenu('Jobs', 'Icon and colour…')
    await evaluate("[...document.querySelectorAll('.icon-pick button')].find((b) => b.textContent === 'Reset').click()")
    await until(() => saved()['Jobs'] === undefined)
    expect(await rowIcon('Jobs')).toEqual({ icon: 'lucide-folder', colour: '' })
    expect(await picker()).toBe(false)
  }, 30_000)

  it('a canvas in the Canvas list takes an icon and colour the same way', async () => {
    await evaluate("[...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Canvas')?.click() ?? null")
    await until(async () => (await evaluate("document.querySelector('.canvas-list .boards__name') !== null")) === true)
    await menuOn('.canvas-list .boards__row', '.boards__label', 'Garden', 'Icon and colour…')
    expect(await picker()).toBe(true)
    await padAt(0.4, 0.5)
    await searchAndPick('sprout')
    await until(() => saved()['Recto/Canvas/Garden.canvas']?.icon === 'sprout')
    expect(
      await evaluate(
        "(() => { const svg = document.querySelector('.canvas-list .boards__name svg'); return { icon: [...svg.classList].find((c) => c.startsWith('lucide-')), colour: svg.style.color } })()",
      ),
    ).toEqual({ icon: 'lucide-sprout', colour: rgb(saved()['Recto/Canvas/Garden.canvas']!.color!) })
  }, 30_000)
})
