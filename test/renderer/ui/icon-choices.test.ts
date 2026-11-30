import { describe, expect, it } from 'vitest'
import { ICONS } from '../../../src/renderer/ui/Icon'
import { CHOICE_ICONS, ICON_CHOICES, findIcons } from '../../../src/renderer/ui/icon-choices'

/** The icons a file or folder can be given in the sidebar: each drawn, and drawn the same in the picker and on the row. */

describe('icon choices', () => {
  it('every choice has a component, under a name the saved file accepts', () => {
    for (const { name } of ICON_CHOICES) {
      expect(CHOICE_ICONS[name], name).toBeDefined()
      expect(name).toMatch(/^[a-z][a-z0-9-]{0,47}$/)
    }
  })

  it('a choice the app already names is the same icon there, so a row draws what the picker showed', () => {
    for (const { name } of ICON_CHOICES) if (ICONS[name] !== undefined) expect(ICONS[name], name).toBe(CHOICE_ICONS[name])
  })

  it('is found by its name or by a word for it, every word typed counting', () => {
    expect(findIcons('').length).toBe(ICON_CHOICES.length)
    expect(findIcons('briefcase').map((c) => c.name)).toEqual(['briefcase'])
    expect(findIcons('money').map((c) => c.name)).toContain('wallet')
    expect(findIcons('map pin').map((c) => c.name)).toEqual(['map-pin'])
    expect(findIcons('  HOME ').map((c) => c.name)).toContain('house')
    expect(findIcons('zzzz')).toEqual([])
  })
})
