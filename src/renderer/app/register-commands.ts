import { openExport } from '../features/export/register'
import type { CommandRegistry } from './commands'
import { EXTENSION_VIEWS, SECTIONS, type SectionId } from './sections'
import { listViews } from './view-registry'
import type { Workspace } from './workspace'
import { revealInTree } from './reveal-in-tree'
import { travel } from './tab-history'
import { HOME_HOTKEY } from '../features/home'

/**
 * The app's command set, declared as data.
 *
 * Adding a shortcut means adding an entry here - not a keydown handler in a
 * component. That is what keeps the palette, the menus and the hotkey editor
 * showing the same truth.
 */

export type CommandContext = {
  workspace: Workspace
  openPalette: () => void
  closeVault: () => void
  toggleSidebar: () => void
  newNote: () => void
  newFolder: () => void
  /** A file of any type, named in a dialog. */
  newFile: () => void
  /** The ⌘/ cheat sheet. */
  toggleShortcuts: () => void
  revealActive: () => void
  setTheme: (theme: 'system' | 'light' | 'dark') => void
  cycleTheme: () => void
  goToSection: (id: SectionId) => void
  toggleGraph: () => void
  openGraphFull: () => void
  openExtension: (type: string) => void
  openSettings: () => void
  openTemplates: () => void
  openSearch: () => void
  openSwitcher: () => void
  toggleHistory: () => void
  reindex: () => void
  toggleHome: () => void
}

export function registerAppCommands(registry: CommandRegistry, ctx: CommandContext): () => void {
  const { workspace } = ctx
  const hasActiveLeaf = (): boolean => workspace.activeLeaf !== null

  const offs: (() => void)[] = []

  offs.push(
    registry.register({
      id: 'app:command-palette',
      name: 'Open command palette',
      section: 'Navigation',
      hotkey: 'Mod+P',
      run: ctx.openPalette,
    }),
    registry.register({
      id: 'app:shortcuts',
      name: 'Keyboard shortcuts',
      section: 'App',
      icon: 'keyboard',
      hotkey: 'Mod+/',
      run: ctx.toggleShortcuts,
    }),
    registry.register({
      id: 'vault:new-note',
      name: 'New note',
      section: 'Vault',
      hotkey: 'Mod+N',
      run: ctx.newNote,
    }),
    registry.register({
      id: 'vault:new-file',
      name: 'New file…',
      section: 'Vault',
      run: ctx.newFile,
    }),
    registry.register({
      id: 'vault:new-folder',
      name: 'New folder',
      section: 'Vault',
      hotkey: 'Mod+Shift+N',
      run: ctx.newFolder,
    }),
    registry.register({
      id: 'vault:reveal',
      name: 'Show in Finder',
      section: 'Vault',
      hotkey: 'Mod+Alt+R',
      isAvailable: () => typeof workspace.activeLeaf?.state['path'] === 'string',
      run: ctx.revealActive,
    }),
    // The tab you are in, back and forward through its own history (tab-history.ts).
    registry.register({
      id: 'nav:back',
      name: 'Go back',
      section: 'Panes',
      hotkey: 'Mod+[',
      isAvailable: () => (workspace.activeLeaf?.history?.back.length ?? 0) > 0,
      run: () => {
        const leaf = workspace.activeLeaf
        if (leaf !== null) travel(leaf.id, -1)
      },
    }),
    registry.register({
      id: 'nav:forward',
      name: 'Go forward',
      section: 'Panes',
      hotkey: 'Mod+]',
      isAvailable: () => (workspace.activeLeaf?.history?.forward.length ?? 0) > 0,
      run: () => {
        const leaf = workspace.activeLeaf
        if (leaf !== null) travel(leaf.id, 1)
      },
    }),
    registry.register({
      id: 'vault:reveal-in-tree',
      name: 'Reveal in tree',
      section: 'Vault',
      isAvailable: () => typeof workspace.activeLeaf?.state['path'] === 'string',
      run: () => {
        const path = workspace.activeLeaf?.state['path']
        if (typeof path === 'string') revealInTree(path)
      },
    }),
    registry.register({
      id: 'export:open',
      name: 'Export to Word or PDF',
      section: 'Vault',
      isAvailable: () => {
        const path = workspace.activeLeaf?.state['path']
        return typeof path === 'string' && path.toLowerCase().endsWith('.md')
      },
      run: () => {
        const path = workspace.activeLeaf?.state['path']
        if (typeof path === 'string') openExport(path)
      },
    }),
    registry.register({
      id: 'app:toggle-sidebar',
      name: 'Toggle sidebar',
      section: 'Panes',
      hotkey: 'Mod+B',
      run: ctx.toggleSidebar,
    }),
    registry.register({
      id: 'search:quick-switcher',
      name: 'Go to note',
      section: 'Navigation',
      icon: 'search',
      hotkey: 'Mod+O',
      run: ctx.openSwitcher,
    }),
    registry.register({
      id: 'links:unresolved',
      name: 'Show unresolved links',
      section: 'Vault',
      run: () => ctx.openExtension('unresolved'),
    }),
    registry.register({
      id: 'search:open',
      name: 'Search all notes',
      section: 'Navigation',
      icon: 'search',
      hotkey: 'Mod+Shift+F',
      run: ctx.openSearch,
    }),
    registry.register({
      id: 'index:rebuild',
      name: 'Rebuild search index',
      section: 'Vault',
      run: ctx.reindex,
    }),
    registry.register({
      id: 'history:toggle',
      name: 'Version history',
      section: 'Panes',
      icon: 'history',
      // Not Mod+Shift+H: that is the highlight.
      hotkey: 'Mod+Shift+Y',
      isAvailable: () => typeof workspace.activeLeaf?.state['path'] === 'string',
      run: ctx.toggleHistory,
    }),
    registry.register({
      /*
       * The home overlay.
       *
       * Registered like anything else, which is the only reason a surface with
       * no route, no menu entry and no button is still discoverable: it shows
       * up in the palette and in Settings -> Shortcuts, where every binding in
       * the app is listed and can be changed.
       */
      id: 'app:home',
      name: 'Home',
      section: 'Navigation',
      icon: 'sparkles',
      hotkey: HOME_HOTKEY,
      run: ctx.toggleHome,
    }),
    registry.register({
      id: 'app:settings',
      name: 'Settings',
      section: 'App',
      icon: 'settings',
      // The macOS convention. It is what people press without thinking.
      hotkey: 'Mod+,',
      run: ctx.openSettings,
    }),
    registry.register({
      id: 'editor:template',
      name: 'Insert template',
      section: 'Editor',
      icon: 'file-text',
      hotkey: 'Mod+Shift+T',
      isAvailable: hasActiveLeaf,
      run: ctx.openTemplates,
    }),
    registry.register({
      id: 'graph:toggle',
      name: 'Toggle graph panel',
      section: 'Panes',
      icon: 'git-fork',
      hotkey: 'Mod+G',
      run: ctx.toggleGraph,
    }),
    registry.register({
      id: 'graph:open-full',
      name: 'Open graph as a tab',
      section: 'Panes',
      icon: 'git-fork',
      run: ctx.openGraphFull,
    }),
    registry.register({
      id: 'appearance:cycle-theme',
      name: 'Cycle theme (system / light / dark)',
      section: 'Appearance',
      hotkey: 'Mod+Shift+L',
      run: ctx.cycleTheme,
    }),
    registry.register({
      id: 'appearance:theme-light',
      name: 'Use light theme',
      section: 'Appearance',
      run: () => ctx.setTheme('light'),
    }),
    registry.register({
      id: 'appearance:theme-dark',
      name: 'Use dark theme',
      section: 'Appearance',
      run: () => ctx.setTheme('dark'),
    }),
    registry.register({
      id: 'appearance:theme-system',
      name: 'Match system theme',
      section: 'Appearance',
      run: () => ctx.setTheme('system'),
    }),
    registry.register({
      id: 'vault:close',
      name: 'Close vault',
      section: 'Vault',
      run: ctx.closeVault,
    }),
    registry.register({
      id: 'workspace:close-tab',
      name: 'Close current tab',
      section: 'Panes',
      hotkey: 'Mod+W',
      isAvailable: hasActiveLeaf,
      run: () => {
        const leaf = workspace.activeLeaf
        if (leaf) workspace.closeLeaf(leaf.id)
      },
    }),
    registry.register({
      id: 'workspace:split-right',
      name: 'Split pane right',
      section: 'Panes',
      hotkey: 'Mod+Alt+ArrowRight',
      isAvailable: hasActiveLeaf,
      run: () => {
        const leaf = workspace.activeLeaf
        if (leaf) workspace.splitLeaf(leaf.id, 'vertical')
      },
    }),
    registry.register({
      id: 'workspace:split-down',
      name: 'Split pane down',
      section: 'Panes',
      hotkey: 'Mod+Alt+ArrowDown',
      isAvailable: hasActiveLeaf,
      run: () => {
        const leaf = workspace.activeLeaf
        if (leaf) workspace.splitLeaf(leaf.id, 'horizontal')
      },
    }),
    registry.register({
      id: 'workspace:next-tab',
      name: 'Go to next tab',
      section: 'Navigation',
      hotkey: 'Ctrl+Tab',
      isAvailable: hasActiveLeaf,
      run: () => cycleTab(workspace, 1),
    }),
    registry.register({
      id: 'workspace:previous-tab',
      name: 'Go to previous tab',
      section: 'Navigation',
      hotkey: 'Ctrl+Shift+Tab',
      isAvailable: hasActiveLeaf,
      run: () => cycleTab(workspace, -1),
    }),
  )

  // Mod+1..3 switch workspace. Generated from SECTIONS, so the keys and the
  // sidebar tabs can never disagree about their order.
  SECTIONS.forEach((section, i) => {
    offs.push(
      registry.register({
        id: `section:${section.id}`,
        name: `Go to ${section.label}`,
        section: 'Navigation',
        icon: section.icon,
        hotkey: `Mod+${i + 1}`,
        run: () => ctx.goToSection(section.id),
      }),
    )
  })

  // Extensions (Home, Settings, Profile) open as a tab inside whichever section
  // you are in. Graph has its own commands above, because its normal home is
  // the dock rather than a tab.
  const extensions = new Set<string>(EXTENSION_VIEWS)
  for (const view of listViews()) {
    if (!extensions.has(view.type) || view.type === 'graph') continue
    offs.push(
      registry.register({
        id: `workspace:open-${view.type}`,
        name: `Open ${view.title}`,
        section: 'Navigation',
        run: () => ctx.openExtension(view.type),
      }),
    )
  }

  return () => offs.forEach((off) => off())
}

function cycleTab(workspace: Workspace, delta: number): void {
  const leaf = workspace.activeLeaf
  if (!leaf) return
  const tabs = workspace.tabsContaining(leaf.id)
  if (!tabs || tabs.children.length < 2) return
  const next = (tabs.active + delta + tabs.children.length) % tabs.children.length
  workspace.setActiveTab(tabs.id, next)
}
