import { useMemo, useRef, useState } from 'react'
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
  onRename,
}: {
  kind: 'select' | 'multi' | 'status'
  value: Field['value']
  options: readonly PropertyOption[]
  onChange: (value: Field['value']) => void
  /** The property's options, changed: one made, recoloured or taken off the list. */
  onOptions: (options: PropertyOption[]) => void
  /** An option renamed: in the list and in every note that holds it, asked first (Properties). */
  onRename: (from: string, to: string) => void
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
          onRename={onRename}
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
  onRename,
  onClose,
}: {
  kind: 'select' | 'multi' | 'status'
  picked: readonly string[]
  options: readonly PropertyOption[]
  onPick: (name: string) => void
  onOptions: (options: PropertyOption[]) => void
  onRename: (from: string, to: string) => void
  onClose: () => void
}): React.ReactElement {
  const [query, setQuery] = useState('')
  /** The option open under its row, to rename or recolour: from its dot or its edit button. */
  const [editing, setEditing] = useState<string | null>(null)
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
    setEditing(null)
    onOptions(options.map((o) => (o.name === option.name ? { ...o, colour } : o)))
  }
  const toggle = (option: PropertyOption): void => setEditing(editing === option.name ? null : option.name)

  const row = (option: PropertyOption): React.ReactElement => (
    <div key={option.name} className="prop-options__row" role="option" aria-selected={picked.includes(option.name)}>
      <button
        className={`prop-options__dot is-${option.colour}`}
        aria-label={`Colour of ${option.name}: ${option.colour}, change`}
        aria-expanded={editing === option.name}
        title="Change colour"
        onClick={() => toggle(option)}
      />
      <button className="prop-options__pick" onClick={() => onPick(option.name)}>
        <Chip name={option.name} colour={option.colour} status={kind === 'status'} />
        {picked.includes(option.name) && <Icon name="check" size={13} />}
      </button>
      <button
        className="prop-options__edit-button"
        aria-label={`Edit ${option.name}`}
        aria-expanded={editing === option.name}
        title="Rename or recolour"
        onClick={() => toggle(option)}
      >
        <Icon name="more-horizontal" size={12} />
      </button>
      <button
        className="prop-options__remove"
        aria-label={`Remove the option ${option.name}`}
        title="Remove from the options (notes keep it)"
        onClick={() => onOptions(options.filter((o) => o.name !== option.name))}
      >
        <Icon name="x" size={11} />
      </button>
      {editing === option.name && (
        <div className="prop-options__edit">
          <OptionName
            name={option.name}
            onDone={(to) => {
              setEditing(null)
              if (to === null) return
              onRename(option.name, to)
              // A name changed is done with: the options close, as after picking one.
              onClose()
            }}
          />
          {/* Every colour at once, the one it has ringed: it used to step to the next one on each click. */}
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

/**
 * An option's name, to rename it: the caret at the end, nothing selected.
 * Enter, or leaving it for somewhere outside its editor, gives the new name
 * (null when it is empty or the same); Escape gives nothing.
 */
function OptionName({ name, onDone }: { name: string; onDone: (to: string | null) => void }): React.ReactElement {
  // Once: Enter takes the field away, and its going must not answer a second time.
  const done = useRef(false)
  const finish = (to: string | null): void => {
    if (done.current) return
    done.current = true
    const clean = to?.trim() ?? ''
    onDone(clean === '' || clean === name ? null : clean)
  }
  return (
    <input
      className="prop__input prop-options__name"
      aria-label={`Name of ${name}`}
      defaultValue={name}
      autoFocus
      onFocus={(event) => event.currentTarget.setSelectionRange(name.length, name.length)}
      onBlur={(event) => {
        if (!event.currentTarget.closest('.prop-options__edit')?.contains(event.relatedTarget as Node | null)) finish(event.currentTarget.value)
      }}
      onKeyDown={(event) => {
        event.stopPropagation()
        if (event.key === 'Enter') finish(event.currentTarget.value)
        if (event.key === 'Escape') finish(null)
      }}
    />
  )
}
