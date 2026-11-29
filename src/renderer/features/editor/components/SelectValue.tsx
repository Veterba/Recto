import { useMemo, useState } from 'react'
import type { Field } from '@shared/frontmatter'
import {
  newOption,
  OPTION_COLOURS,
  pickedOf,
  STATUS_GROUPS,
  type OptionColour,
  type PropertyOption,
} from '@shared/property-types'
import { Icon } from '../../../ui/Icon'

/**
 * A select, multi-select or status value, as Notion shows one: its options as
 * coloured chips, and a click opens the options to pick from - searched as you
 * type, a new one made from what you typed. The options are the vault's (one
 * list per property name); the note holds only the names it picked, as plain
 * YAML. A value not among the options still shows, gray.
 */
export function SelectValue({
  kind,
  value,
  options,
  onChange,
  onOptions,
}: {
  kind: 'select' | 'multi' | 'status'
  value: Field['value']
  options: readonly PropertyOption[]
  onChange: (value: Field['value']) => void
  /** The property's options, changed: one made, recoloured or taken off the list. */
  onOptions: (options: PropertyOption[]) => void
}): React.ReactElement {
  const picked = pickedOf(value)
  const [open, setOpen] = useState(false)
  const colourOf = (name: string): OptionColour => options.find((o) => o.name === name)?.colour ?? 'gray'

  return (
    <div className="prop-select">
      <button
        className="prop-select__value"
        aria-label="Choose an option"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {picked.length === 0 ? (
          <span className="prop-select__empty">Empty</span>
        ) : (
          picked.map((name) => <Chip key={name} name={name} colour={colourOf(name)} status={kind === 'status'} />)
        )}
      </button>
      {open && (
        <OptionPicker
          kind={kind}
          picked={picked}
          options={options}
          onPick={(name) => {
            if (kind === 'multi') {
              const next = picked.includes(name) ? picked.filter((p) => p !== name) : [...picked, name]
              onChange(next.length === 0 ? null : next)
            } else {
              // The one picked again: taken off, as in Notion.
              onChange(picked[0] === name ? null : name)
              setOpen(false)
            }
          }}
          onOptions={onOptions}
          onClose={() => setOpen(false)}
        />
      )}
    </div>
  )
}

function Chip({ name, colour, status }: { name: string; colour: OptionColour; status: boolean }): React.ReactElement {
  return (
    <span className={`prop-chip is-${colour}${status ? ' prop-chip--status' : ''}`}>
      {status && <span className="prop-chip__dot" aria-hidden="true" />}
      {name}
    </span>
  )
}

function OptionPicker({
  kind,
  picked,
  options,
  onPick,
  onOptions,
  onClose,
}: {
  kind: 'select' | 'multi' | 'status'
  picked: readonly string[]
  options: readonly PropertyOption[]
  onPick: (name: string) => void
  onOptions: (options: PropertyOption[]) => void
  onClose: () => void
}): React.ReactElement {
  const [query, setQuery] = useState('')
  /** The option whose colours are open, to pick one. */
  const [colouring, setColouring] = useState<string | null>(null)
  const typed = query.trim()
  const shown = useMemo(() => options.filter((o) => o.name.toLowerCase().includes(typed.toLowerCase())), [options, typed])
  const exact = options.find((o) => o.name.toLowerCase() === typed.toLowerCase())

  const create = (): void => {
    if (typed === '' || exact !== undefined) return
    onOptions([...options, newOption(typed, kind)])
    onPick(typed)
    setQuery('')
  }
  const recolour = (option: PropertyOption, colour: OptionColour): void => {
    setColouring(null)
    onOptions(options.map((o) => (o.name === option.name ? { ...o, colour } : o)))
  }

  const row = (option: PropertyOption): React.ReactElement => (
    <div key={option.name} className="prop-options__row" role="option" aria-selected={picked.includes(option.name)}>
      <button
        className={`prop-options__dot is-${option.colour}`}
        aria-label={`Colour of ${option.name}: ${option.colour}, change`}
        aria-expanded={colouring === option.name}
        title="Change colour"
        onClick={() => setColouring(colouring === option.name ? null : option.name)}
      />
      <button className="prop-options__pick" onClick={() => onPick(option.name)}>
        <Chip name={option.name} colour={option.colour} status={kind === 'status'} />
        {picked.includes(option.name) && <Icon name="check" size={13} />}
      </button>
      <button
        className="prop-options__remove"
        aria-label={`Remove the option ${option.name}`}
        title="Remove from the options (notes keep it)"
        onClick={() => onOptions(options.filter((o) => o.name !== option.name))}
      >
        <Icon name="x" size={11} />
      </button>
      {colouring === option.name && (
        // Every colour at once, the one it has ringed: it used to step to the next one on each click.
        <div className="prop-options__colours" role="radiogroup" aria-label={`Colour of ${option.name}`}>
          {OPTION_COLOURS.map((colour) => (
            <button
              key={colour}
              className={`prop-options__swatch is-${colour}`}
              role="radio"
              aria-checked={colour === option.colour}
              aria-label={colour[0]!.toUpperCase() + colour.slice(1)}
              title={colour[0]!.toUpperCase() + colour.slice(1)}
              onClick={() => recolour(option, colour)}
            />
          ))}
        </div>
      )}
    </div>
  )

  return (
    <div
      className="prop-options"
      role="listbox"
      aria-label="Options"
      aria-multiselectable={kind === 'multi'}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) onClose()
      }}
    >
      <input
        className="prop__input prop-options__search"
        aria-label="Search or make an option"
        placeholder={options.length === 0 ? 'Type an option…' : 'Search or make an option…'}
        value={query}
        autoFocus
        onChange={(event) => setQuery(event.target.value)}
        onKeyDown={(event) => {
          event.stopPropagation()
          if (event.key === 'Escape') onClose()
          if (event.key === 'Enter') {
            if (exact !== undefined) onPick(exact.name)
            else create()
          }
        }}
      />
      {kind === 'status'
        ? STATUS_GROUPS.map(({ group, label }) => {
            const inGroup = shown.filter((o) => (o.group ?? 'todo') === group)
            if (inGroup.length === 0) return null
            return (
              <div key={group} className="prop-options__group">
                <span className="prop-options__heading">{label}</span>
                {inGroup.map(row)}
              </div>
            )
          })
        : shown.map(row)}
      {typed !== '' && exact === undefined && (
        <button className="prop-options__create" onClick={create}>
          Create <Chip name={typed} colour="gray" status={kind === 'status'} />
        </button>
      )}
    </div>
  )
}
