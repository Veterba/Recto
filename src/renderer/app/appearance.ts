import { useCallback, useEffect, useRef, useState } from 'react'
import { api } from './api'
import { IPC, IPC_EVENT, type VibrancyMaterial } from '@shared/ipc'
import { coerceSidebarTheme, NO_THEME, type SidebarTheme } from './sidebar-theme'
import { grainLevels, tintCss } from '../ui/tint'

/**
 * Appearance and shell layout, persisted to `.recto/appearance.json`.
 *
 * Kept separate from workspace.json: the layout of your tabs is a different
 * concern from what colour the app is, and one JSON file per feature means you
 * can delete one without losing the other.
 */

export type Theme = 'system' | 'light' | 'dark'

export type Appearance = {
  theme: Theme
  sidebarWidth: number
  sidebarOpen: boolean
  /** Live Preview hides markdown markers away from the cursor. */
  livePreview: boolean
  /** Editor font size in px. */
  fontSize: number
  /** Monospace suits markdown source; serif/sans suit long-form reading. */
  editorFont: 'mono' | 'sans' | 'serif'
  /** Headings can use a different family from the body - a serif over a sans. */
  headingFont: 'match' | 'mono' | 'sans' | 'serif'
  /**
   * The heading font was picked in Settings. Before it was, 'match' was the
   * default, which over the default mono body made every heading mono while
   * the note's title above it was sans. An unpicked 'match' now reads as sans.
   */
  headingFontChosen: boolean
  /**
   * How much bigger headings are than body text, as a ratio between levels.
   * One number drives H1-H6, so the document's structure gets louder or
   * quieter as a whole instead of six sliders that can disagree.
   */
  headingScale: number
  /** Modal editing, for people who type that way. */
  vimMode: boolean
  /** The note's name, editable, centred above its text. */
  showNoteTitle: boolean
  /** The formatting toolbar floating at the foot of a note. Off, formatting is shortcuts and the palette. */
  showFormatBar: boolean
  /**
   * How big the sidebar's own text and rows are, as a multiplier.
   *
   * Separate from the editor's font size on purpose: the sidebar is a list you
   * scan, the editor is prose you read, and the size that suits one is rarely
   * the size that suits the other.
   */
  sidebarScale: number
  /** Heavier sidebar text. A frosted panel eats stroke weight. */
  sidebarBold: boolean
  /** How white the sidebar's text is, 0-100. */
  sidebarContrast: number
  /** Seconds the pointer rests on a note before its preview card opens. */
  previewDelay: number
  /**
   * The sidebar's own colour: a gradient laid OVER the frosted panel.
   *
   * A tint rather than a replacement, which is what makes it safe to let anyone
   * pick any colour - the text colours, the blur and the backdrop still come
   * from the theme, so the worst outcome is a green sidebar rather than an
   * unreadable one.
   */
  sidebarTheme: SidebarTheme
  /**
   * macOS vibrancy: the desktop, blurred, through the sidebar.
   *
   * One switch and nothing else. It used to carry a transparency slider and a
   * soft/medium/strong blur picker, and they were the wrong shape for the
   * problem: how transparent the sidebar can be before it stops reading is not
   * a matter of taste, it depends on whether the panel is dark-on-light or
   * light-on-dark - which is the theme. So the theme decides, and the switch
   * is what is left for the user, because vibrancy over a busy wallpaper is
   * genuinely divisive.
   */
  translucent: boolean
  /**
   * Where the Settings panel floats and how big it is, in CSS px inside the
   * window. Null until it is first moved or resized: then it opens centred.
   */
  settingsPanel: { x: number; y: number; width: number; height: number } | null
  /** The Chats panel on the right: open, and how wide. */
  chatsOpen: boolean
  chatsWidth: number
  /** The floating bot in a corner of the window (Quick ask), and where it was left: an edge, and how far along it (0-1). */
  floatingBot: boolean
  botPlace: BotPlace
}

export type BotPlace = { edge: 'left' | 'right' | 'bottom'; at: number }

/**
 * Bounds for the hover-preview delay, in seconds.
 *
 * The floor is not zero: under half a second, every trip of the pointer across
 * the sidebar opens a card, which is the flicker the delay exists to prevent.
 */
export const PREVIEW_DELAY_MIN = 0.5
export const PREVIEW_DELAY_MAX = 5

const DEFAULT_APPEARANCE: Appearance = {
  theme: 'system',
  sidebarWidth: 260,
  sidebarOpen: true,
  livePreview: true,
  fontSize: 14,
  editorFont: 'mono',
  headingFont: 'sans',
  headingFontChosen: false,
  headingScale: 1.25,
  vimMode: false,
  showNoteTitle: true,
  showFormatBar: true,
  sidebarScale: 1.05,
  sidebarBold: true,
  sidebarContrast: 70,
  previewDelay: 2,
  sidebarTheme: NO_THEME,
  translucent: true,
  settingsPanel: null,
  chatsOpen: false,
  chatsWidth: 420,
  floatingBot: false,
  botPlace: { edge: 'right', at: 0.9 },
}

/** Narrow enough to keep beside a note, wide enough that the longest model ("Claude Code · sonnet · cloud") fits its composer. */
export const CHATS_MIN_WIDTH = 400
export const CHATS_MAX_WIDTH = 720

/**
 * Apply to the document.
 *
 * The accent used to be user-selectable. It is not any more, by choice: two
 * themes and one accent is a decision the app makes so that every surface,
 * every highlight and every future glass tint can be designed against a known
 * colour rather than an arbitrary hue. Strict, and better for it.
 */
const FONT_STACKS: Record<Appearance['editorFont'], string> = {
  mono: 'var(--font-mono)',
  sans: 'var(--font-ui)',
  serif: 'ui-serif, Georgia, "Iowan Old Style", "Palatino Linotype", serif',
}

/**
 * Vibrancy is macOS-only, and without it a translucent window is just an
 * unreadable one - the desktop would show through raw and unblurred. Checked
 * from the user agent rather than over IPC so it is available synchronously,
 * before the first paint.
 */
const SUPPORTS_VIBRANCY = /Mac OS X/.test(navigator.userAgent)

/**
 * Which macOS material blurs the backdrop, per theme.
 *
 * The light theme's sidebar is a dark panel over a bright page and can afford
 * to be almost entirely backdrop - soft, so the shapes behind it survive and
 * the panel reads as glass. The dark theme's is a light panel over a dark page
 * and needs the backdrop quieter to keep its own edge, so it blurs one step
 * further. How transparent each one goes is `--sidebar-t` in the stylesheet,
 * next to the `--sidebar-fade` it multiplies.
 */
const MATERIAL: Record<'light' | 'dark', VibrancyMaterial> = {
  light: 'fullscreen-ui',
  dark: 'sidebar',
}

const darkQuery = (): MediaQueryList => window.matchMedia('(prefers-color-scheme: dark)')

/** What `system` actually resolves to right now. */
function resolvedTheme(theme: Theme): 'light' | 'dark' {
  if (theme === 'light' || theme === 'dark') return theme
  return darkQuery().matches ? 'dark' : 'light'
}

/**
 * The material and the window appearance currently pushed, so a re-apply that
 * changes nothing - and every sidebar-width drag calls one - does not cross
 * the bridge.
 */
let material: VibrancyMaterial | null | undefined
let themeSource: Theme | undefined

/**
 * The tree row height, in px, at the current sidebar scale.
 *
 * The file tree is virtualised, so it has to agree with the CSS about how tall
 * a row is - a number in a stylesheet and a different number in the layout
 * maths is a tree that scrolls to the wrong place.
 */
const BASE_ROW_HEIGHT = 24
let rowHeightPx = BASE_ROW_HEIGHT
export const treeRowHeight = (): number => rowHeightPx

/**
 * Full screen switches the translucency off for as long as it lasts.
 *
 * There is no desktop behind a full-screen window - macOS puts a black space
 * there - so a translucent sidebar stops being translucent and becomes a
 * lower-contrast one. Not a setting: the user did not ask for this, the window
 * did.
 */
let fullScreen = false
let applied: Appearance | null = null

function setFullScreen(on: boolean): void {
  if (fullScreen === on) return
  fullScreen = on
  if (applied !== null) applyAppearance(applied)
}

function applyAppearance(appearance: Appearance): void {
  applied = appearance
  const root = document.documentElement
  if (appearance.theme === 'system') root.removeAttribute('data-theme')
  else root.setAttribute('data-theme', appearance.theme)
  // The editor reads these two through the theme, so changing them repaints it
  // without the editor being rebuilt.
  root.style.setProperty('--editor-font-size', `${appearance.fontSize}px`)
  root.style.setProperty('--font-editor', FONT_STACKS[appearance.editorFont])
  root.style.setProperty('--font-heading', appearance.headingFont === 'match' ? 'inherit' : FONT_STACKS[appearance.headingFont])
  // One ratio, six levels. H1 is scale^3 above the body, H3 is scale^1, and
  // H4-H6 sit at or below it - which is what those levels are for.
  root.style.setProperty('--heading-scale', String(appearance.headingScale))
  // The stylesheet takes the toolbar row out of every editor pane at once,
  // without any editor being rebuilt.
  if (appearance.showFormatBar) root.removeAttribute('data-formatbar')
  else root.setAttribute('data-formatbar', 'off')

  // Sidebar legibility. Three knobs because the three complaints were separate:
  // too small, too light in weight, and too grey against a busy backdrop.
  const scale = Math.min(1.25, Math.max(0.9, appearance.sidebarScale))
  rowHeightPx = Math.round(BASE_ROW_HEIGHT * scale)
  root.style.setProperty('--sidebar-scale', scale.toFixed(2))
  root.style.setProperty('--tree-row-h', `${rowHeightPx}px`)
  root.style.setProperty('--sidebar-weight', appearance.sidebarBold ? '540' : '440')
  // Never below 0.80: the floor is what stops a contrast slider from being a
  // way to make the sidebar unreadable.
  const ink = 0.8 + (Math.min(100, Math.max(0, appearance.sidebarContrast)) / 100) * 0.2
  root.style.setProperty('--sidebar-ink-alpha', ink.toFixed(3))
  root.style.setProperty('--sidebar-dim-alpha', (ink - 0.26).toFixed(3))
  // A `background-image` over the panel's `background-color`, so it tints the
  // frost rather than replacing it.
  root.style.setProperty('--sidebar-tint', tintCss(appearance.sidebarTheme))
  const grain = grainLevels(appearance.sidebarTheme.grain)
  root.style.setProperty('--grain-amount', grain.amount.toFixed(2))
  root.style.setProperty('--grain-boost', grain.boost.toFixed(2))
  // One attribute swaps every translucent token for its opaque equivalent.
  /**
   * The window's own macOS appearance has to follow the app's theme.
   *
   * AppKit draws a light and a dark variant of every vibrancy material and
   * picks by the window's appearance, which by default is the OS's. So on a
   * Mac in dark mode, choosing the app's Light theme left the sidebar wearing
   * DARK vibrancy - a dark blur that no tint of ours could lighten. Measured:
   * the same sidebar over the same desktop reads 103 with the window dark and
   * 164 with it light. Two rounds of "make it lighter" were spent on the tint,
   * which was never the thing that was dark.
   */
  if (themeSource !== appearance.theme) {
    themeSource = appearance.theme
    void api.invoke(IPC.appSetThemeSource, appearance.theme)
  }

  const wanted = appearance.translucent && SUPPORTS_VIBRANCY && !fullScreen ? MATERIAL[resolvedTheme(appearance.theme)] : null
  if (material !== wanted) {
    material = wanted
    void api.invoke(IPC.appSetVibrancy, wanted)
  }

  if (appearance.translucent && SUPPORTS_VIBRANCY && !fullScreen) {
    root.removeAttribute('data-translucent')
    // How far the sidebar fades, and how much grain sits over it, are both in
    // the stylesheet - `--sidebar-t` and `--grain-opacity`, set per theme next
    // to the `--sidebar-fade` they are multiplied by. Nothing to set here.
  } else {
    root.setAttribute('data-translucent', 'off')
  }
}

/** Saved appearance, read defensively; exported for its tests. */
export function coerce(value: unknown): Appearance {
  if (typeof value !== 'object' || value === null) return DEFAULT_APPEARANCE
  const v = value as Partial<Appearance>
  const theme: Theme = v.theme === 'light' || v.theme === 'dark' || v.theme === 'system' ? v.theme : DEFAULT_APPEARANCE.theme
  return {
    theme,
    sidebarWidth: typeof v.sidebarWidth === 'number' ? Math.min(520, Math.max(180, v.sidebarWidth)) : DEFAULT_APPEARANCE.sidebarWidth,
    sidebarOpen: typeof v.sidebarOpen === 'boolean' ? v.sidebarOpen : DEFAULT_APPEARANCE.sidebarOpen,
    livePreview: typeof v.livePreview === 'boolean' ? v.livePreview : DEFAULT_APPEARANCE.livePreview,
    fontSize: typeof v.fontSize === 'number' && v.fontSize >= 11 && v.fontSize <= 24 ? v.fontSize : DEFAULT_APPEARANCE.fontSize,
    headingFont:
      v.headingFont === 'match' && v.headingFontChosen !== true
        ? DEFAULT_APPEARANCE.headingFont
        : v.headingFont === 'mono' || v.headingFont === 'sans' || v.headingFont === 'serif' || v.headingFont === 'match'
          ? v.headingFont
          : DEFAULT_APPEARANCE.headingFont,
    headingFontChosen: v.headingFontChosen === true,
    headingScale:
      typeof v.headingScale === 'number' && Number.isFinite(v.headingScale)
        ? Math.min(1.6, Math.max(1, v.headingScale))
        : DEFAULT_APPEARANCE.headingScale,
    vimMode: typeof v.vimMode === 'boolean' ? v.vimMode : DEFAULT_APPEARANCE.vimMode,
    showNoteTitle: typeof v.showNoteTitle === 'boolean' ? v.showNoteTitle : DEFAULT_APPEARANCE.showNoteTitle,
    showFormatBar: typeof v.showFormatBar === 'boolean' ? v.showFormatBar : DEFAULT_APPEARANCE.showFormatBar,
    sidebarScale:
      typeof v.sidebarScale === 'number' && Number.isFinite(v.sidebarScale)
        ? Math.min(1.25, Math.max(0.9, v.sidebarScale))
        : DEFAULT_APPEARANCE.sidebarScale,
    sidebarBold: typeof v.sidebarBold === 'boolean' ? v.sidebarBold : DEFAULT_APPEARANCE.sidebarBold,
    sidebarContrast:
      typeof v.sidebarContrast === 'number' && Number.isFinite(v.sidebarContrast)
        ? Math.min(100, Math.max(0, v.sidebarContrast))
        : DEFAULT_APPEARANCE.sidebarContrast,
    sidebarTheme: coerceSidebarTheme(v.sidebarTheme),
    previewDelay:
      typeof v.previewDelay === 'number' && Number.isFinite(v.previewDelay)
        ? Math.min(PREVIEW_DELAY_MAX, Math.max(PREVIEW_DELAY_MIN, v.previewDelay))
        : DEFAULT_APPEARANCE.previewDelay,
    translucent: typeof v.translucent === 'boolean' ? v.translucent : DEFAULT_APPEARANCE.translucent,
    settingsPanel: coerceRect(v.settingsPanel),
    chatsOpen: v.chatsOpen === true,
    chatsWidth:
      typeof v.chatsWidth === 'number' && Number.isFinite(v.chatsWidth)
        ? Math.min(CHATS_MAX_WIDTH, Math.max(CHATS_MIN_WIDTH, v.chatsWidth))
        : DEFAULT_APPEARANCE.chatsWidth,
    floatingBot: v.floatingBot === true,
    botPlace: coerceBotPlace(v.botPlace),
    editorFont:
      v.editorFont === 'mono' || v.editorFont === 'sans' || v.editorFont === 'serif' ? v.editorFont : DEFAULT_APPEARANCE.editorFont,
  }
}

function coerceBotPlace(value: unknown): BotPlace {
  const v = (typeof value === 'object' && value !== null ? value : {}) as Partial<BotPlace>
  // The top edge was allowed once: a bot left there goes to the bottom.
  const raw: unknown = v.edge
  const edge = raw === 'left' || raw === 'right' || raw === 'bottom' ? raw : raw === 'top' ? 'bottom' : DEFAULT_APPEARANCE.botPlace.edge
  const at = typeof v.at === 'number' && Number.isFinite(v.at) ? Math.min(1, Math.max(0, v.at)) : DEFAULT_APPEARANCE.botPlace.at
  return { edge, at }
}

function coerceRect(value: unknown): Appearance['settingsPanel'] {
  if (typeof value !== 'object' || value === null) return null
  const r = value as Record<string, unknown>
  const n = (key: string): number | null => (typeof r[key] === 'number' && Number.isFinite(r[key]) ? (r[key] as number) : null)
  const x = n('x')
  const y = n('y')
  const width = n('width')
  const height = n('height')
  return x === null || y === null || width === null || height === null ? null : { x, y, width, height }
}

export function useAppearance(): {
  appearance: Appearance
  ready: boolean
  update: (patch: Partial<Appearance>) => void
} {
  const [appearance, setAppearance] = useState<Appearance>(DEFAULT_APPEARANCE)
  const [ready, setReady] = useState(false)
  const saveTimer = useRef<number | undefined>(undefined)

  useEffect(() => {
    let cancelled = false
    void api.invoke(IPC.stateRead, 'appearance').then((saved) => {
      if (cancelled) return
      const next = coerce(saved)
      applyAppearance(next)
      setAppearance(next)
      setReady(true)
    })
    // Full screen is pushed from main, and asked for once in case the window
    // was already full screen when the renderer loaded.
    void api.invoke(IPC.appIsFullscreen).then((on) => {
      if (!cancelled) setFullScreen(on)
    })
    const off = api.on(IPC_EVENT.appFullscreen, (on) => setFullScreen(on))

    // On `system`, the OS switching theme changes which vibrancy material the
    // window should wear. CSS handles its own side through
    // `prefers-color-scheme`; the material is a window property and has to be
    // pushed.
    const query = window.matchMedia('(prefers-color-scheme: dark)')
    const onScheme = (): void => {
      setAppearance((current) => {
        if (current.theme === 'system') applyAppearance(current)
        return current
      })
    }
    query.addEventListener('change', onScheme)

    return () => {
      cancelled = true
      off()
      query.removeEventListener('change', onScheme)
    }
  }, [])

  const update = useCallback((patch: Partial<Appearance>) => {
    setAppearance((prev) => {
      const next = { ...prev, ...patch }
      applyAppearance(next)
      window.clearTimeout(saveTimer.current)
      // Dragging the sidebar fires this every frame; only the last one matters.
      saveTimer.current = window.setTimeout(() => {
        void api.invoke(IPC.stateWrite, 'appearance', next)
      }, 300)
      return next
    })
  }, [])

  return { appearance, ready, update }
}
