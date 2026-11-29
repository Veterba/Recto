import { useEffect, useMemo, useRef, useState } from 'react'
import { api } from '../../../app/api'
import type { LinkCandidate } from '../link-complete'
import { TOPIC_PREFIX, TOPICS_PROPERTY } from '@shared/topics'
import { linksIn, writeLinks } from '@shared/link-property'
import { Icon } from '../../../ui/Icon'
import { LinkInput } from './LinkInput'
import { Tip } from '../../../ui/Tip'
import { moveField, parseFrontmatter, removeField, renameField, setField, splitItems, type Field } from '@shared/frontmatter'
import {
  asText,
  convertValue,
  DESCRIPTION_KEY,
  emptyValue,
  fromTyped,
  KINDS,
  kindInfo,
  kindOf,
  mismatch,
  newOption,
  optionsOf,
  pickedOf,
  renameOptionIn,
  WITH_SCHEME,
  type Mismatch,
  type PropertyKind,
  type PropertyOption,
} from '@shared/property-types'
import { setHideEmpty, setPropertyHidden, setPropertyOptions, setPropertyType, usePropertyTypes } from '../property-types-store'
import { SelectValue } from './SelectValue'
import { IPC } from '@shared/ipc'
import { Toggle } from '../../../ui/Toggle'
import { summary } from '../property-summary'
import { ConfirmDialog } from '../../../ui/ConfirmDialog'

/**
 * Typed frontmatter, above the editor.
 *
 * The panel edits the note's own text - there is no separate store - so what
 * you see here and what is in the file cannot drift. Every change goes through
 * the tested pure functions in `shared/frontmatter.ts`, which is where the rule
 * lives that anything unrecognised is preserved untouched.
 *
 * This is also the data layer the Tasks board reads: a card's `status`,
 * `board` and `order` are just properties on a note.
 */

type Part = { kind: 'text'; text: string } | { kind: 'link'; target: string; heading: string | null; label: string }

const WIKILINK = /\[\[([^\]|#]+)(#[^\]|]+)?(\|[^\]]+)?\]\]/g
const HAS_LINK = /\[\[[^\]]+\]\]/

/**
 * A property value that holds links, shown as links.
 *
 * Read mode renders each `[[target]]` as a button that opens the note - the
 * reason to put a link in a property at all - with any plain list items beside
 * them as text. Clicking the empty part of the row switches to the raw text for
 * editing, because a link you can only click and never change is a link you
 * delete and retype.
 *
 * A link to nothing is drawn dashed, the same as in the editor, so a property
 * pointing at a renamed or deleted note is visible without opening anything.
 */
function LinkValue({
  field,
  onChange,
  onOpenLink,
  getCandidates,
  source,
}: {
  field: Field
  onChange: (value: Field['value']) => void
  onOpenLink: (target: string, heading: string | null) => void
  getCandidates: () => readonly LinkCandidate[]
  /** The note the properties are in: its links are read from there. */
  source: string
}): React.ReactElement {
  const isList = Array.isArray(field.value)
  const raw = isList ? (field.value as string[]).join(', ') : typeof field.value === 'string' ? field.value : ''
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(raw)
  const [unresolved, setUnresolved] = useState<ReadonlySet<string>>(new Set())

  const parts = useMemo((): Part[] => {
    const items = isList ? (field.value as string[]) : [raw]
    return items.flatMap((item): Part[] => {
      const links = [...item.matchAll(WIKILINK)]
      if (links.length === 0) return item.trim() === '' ? [] : [{ kind: 'text', text: item.trim() }]
      return links.map((match): Part => ({
        kind: 'link',
        target: (match[1] ?? '').trim(),
        heading: match[2]?.slice(1).trim() ?? null,
        label: (match[3]?.slice(1) ?? match[1] ?? '').trim(),
      }))
    })
  }, [field.value, isList, raw])

  const targets = parts.flatMap((part): string[] => (part.kind === 'link' ? [part.target] : []))
  const targetKey = targets.join('\n')
  useEffect(() => {
    if (targets.length === 0) return
    let cancelled = false
    void api.invoke(IPC.indexResolveLinks, targets, source).then((resolved) => {
      if (!cancelled) setUnresolved(new Set(targets.filter((target) => resolved[target] == null)))
    })
    return () => {
      cancelled = true
    }
    // Keyed on the joined targets, not the array identity, which is new every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [targetKey, source])

  const commit = (): void => {
    setEditing(false)
    if (draft === raw) return
    onChange(isList ? splitItems(draft) : draft)
  }

  if (editing) {
    return (
      <LinkInput
        className="prop__input"
        value={draft}
        autoFocus
        getCandidates={getCandidates}
        source={source}
        placeholder="[[Note name]]"
        onChange={setDraft}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === 'Enter') event.currentTarget.blur()
          if (event.key === 'Escape') {
            setDraft(raw)
            setEditing(false)
          }
        }}
      />
    )
  }

  return (
    <div
      className="prop__links"
      role="button"
      tabIndex={0}
      aria-label="Edit value"
      onClick={() => {
        setDraft(raw)
        setEditing(true)
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          setDraft(raw)
          setEditing(true)
        }
      }}
    >
      {parts.map((part, index) =>
        part.kind === 'link' ? (
          <button
            key={index}
            className={`prop__link${unresolved.has(part.target) ? ' is-unresolved' : ''}`}
            title={unresolved.has(part.target) ? `No note called “${part.target}” yet` : `Open ${part.target}`}
            onClick={(event) => {
              // The row's own click means "edit"; the link's means "go".
              event.stopPropagation()
              onOpenLink(part.target, part.heading)
            }}
          >
            {part.label}
          </button>
        ) : (
          <span key={index} className="prop__plain">
            {part.text}
          </span>
        ),
      )}
    </div>
  )
}

/**
 * `topics`, as chips: the topic's name without the `topics/` it is stored
 * under, in the dashed style of anything the machine wrote. × takes the topic
 * off this note - and the machine never gives it back.
 */
function TopicChips({ links, onRemove }: { links: string[]; onRemove: (link: string) => void }): React.ReactElement {
  return (
    <div className="prop__topics">
      {links.map((link) => {
        const label = link.toLowerCase().startsWith(TOPIC_PREFIX) ? link.slice(TOPIC_PREFIX.length) : link
        return (
          <span className="prop__topic" key={link}>
            {label}
            <button className="prop__topic-x" aria-label={`Remove topic ${label}`} onClick={() => onRemove(link)}>
              <Icon name="x" size={10} />
            </button>
          </span>
        )
      })}
    </div>
  )
}

/** Editing widget per kind; text is the fallback for anything else. */
function ValueEditor({
  field,
  kind,
  options,
  onOptions,
  onRenameOption,
  onChange,
  onOpenLink,
  getCandidates,
  source,
}: {
  field: Field
  kind: PropertyKind
  /** A select's, multi-select's or status's options, and how they change. */
  options: readonly PropertyOption[]
  onOptions: (options: PropertyOption[]) => void
  onRenameOption: (from: string, to: string) => void
  onChange: (value: Field['value']) => void
  onOpenLink: (target: string, heading: string | null) => void
  getCandidates: () => readonly LinkCandidate[]
  /** The note the properties are in: its links are read from there. */
  source: string
}): React.ReactElement {
  // A list of links (`related: ["[[A]]", "[[B]]"]`) is links to follow, not options to pick.
  const linked = kind === 'link' || (kind === 'multi' && Array.isArray(field.value) && field.value.some((item) => HAS_LINK.test(item)))
  if (linked) return <LinkValue field={field} onChange={onChange} onOpenLink={onOpenLink} getCandidates={getCandidates} source={source} />

  if (kind === 'select' || kind === 'multi' || kind === 'status')
    return <SelectValue kind={kind} value={field.value} options={options} onChange={onChange} onOptions={onOptions} onRename={onRenameOption} />

  // Shown as written and marked, where a switch or a date picker could not show it at all.
  const problem = mismatch(kind, field.value)
  if (kind === 'number' || (problem !== null && (kind === 'checkbox' || kind === 'date')))
    return <PlainDraft kind={kind} value={field.value} problem={problem} onChange={onChange} />

  if (kind === 'checkbox') {
    return <Toggle on={field.value === true} onChange={() => onChange(field.value !== true)} small />
  }

  if (kind === 'date') {
    const stored = typeof field.value === 'string' ? field.value : ''
    return (
      <input
        className="prop__input"
        type="date"
        // The stored value may carry a time; the picker only wants the date, and the time is kept.
        value={stored.slice(0, 10)}
        onChange={(event) => onChange(event.target.value === '' ? null : event.target.value + stored.slice(10))}
      />
    )
  }


  // A list read where text was meant (`a, b`) shown with its space, so an edit does not write `a,b`.
  const text = asText(field.value)
  if (kind === 'url' || kind === 'email') return <AddressDraft kind={kind} value={text} problem={problem} onChange={onChange} />

  return (
    <TextDraft
      value={text}
      placeholder="Empty"
      getCandidates={getCandidates}
      source={source}
      onCommit={(next) => onChange(next === '' ? null : next)}
    />
  )
}

/**
 * The sign on a value that does not fit its type, kept as written: under the
 * pointer with ⌘, which type it is not and exactly why.
 */
function MismatchMark({ problem }: { problem: Mismatch }): React.ReactElement {
  return (
    <Tip label={problem.problem} hint={problem.why}>
      <span className="prop__mismatch" role="img" aria-label={`${problem.problem}: ${problem.why}`}>
        <Icon name="alert-triangle" size={12} />
      </span>
    </Tip>
  )
}

/**
 * A web address or an email: typed as text, opened with the button beside it.
 * One that is not an address is written as typed and marked, with no button.
 */
function AddressDraft({
  kind,
  value,
  problem,
  onChange,
}: {
  kind: 'url' | 'email'
  value: string
  problem: Mismatch | null
  onChange: (value: Field['value']) => void
}): React.ReactElement {
  const draft = useDraft(value, (next) => onChange(fromTyped(kind, next)))
  const target = kind === 'email' ? `mailto:${value}` : WITH_SCHEME.test(value) ? value : `https://${value}`
  return (
    <span className="prop__address">
      <input
        className="prop__input"
        type={kind === 'email' ? 'email' : 'url'}
        value={draft.shown}
        placeholder="Empty"
        onChange={(event) => draft.setDraft(event.target.value)}
        onBlur={draft.onBlur}
        onKeyDown={draft.onKeyDown}
      />
      {problem !== null && <MismatchMark problem={problem} />}
      {value !== '' && problem === null && (
        <Tip label={kind === 'email' ? `Write to ${value}` : `Open ${value}`}>
          <button className="prop__open" aria-label={kind === 'email' ? 'Write an email' : 'Open the address'} onClick={() => void api.invoke(IPC.shellOpenExternal, target)}>
            <Icon name={kind === 'email' ? 'at-sign' : 'external-link'} size={12} />
          </button>
        </Tip>
      )}
    </span>
  )
}

/** The kinds a property can be, to pick one: for a new property, or from a property's icon. */
function KindMenu({ current, onPick, onClose }: { current: PropertyKind | null; onPick: (kind: PropertyKind) => void; onClose: () => void }): React.ReactElement {
  /**
   * A type picked: the menu is answered, not dismissed. The first property of
   * a note moves the panel as the note takes its frontmatter; the picked item
   * lost its focus in the move, and the menu, taking that for a click away,
   * closed the whole panel.
   */
  const picked = useRef(false)
  return (
    <div
      className="prop-kinds"
      role="menu"
      aria-label="Property type"
      tabIndex={-1}
      ref={(el) => el?.focus()}
      onBlur={(event) => {
        if (!picked.current && !event.currentTarget.contains(event.relatedTarget as Node | null)) onClose()
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') onClose()
      }}
    >
      {KINDS.map((k) => (
        <button
          key={k.kind}
          role="menuitem"
          className={`prop-kinds__item${k.kind === current ? ' is-current' : ''}`}
          onClick={() => {
            picked.current = true
            onPick(k.kind)
          }}
        >
          <Icon name={k.icon} size={13} />
          {k.label}
        </button>
      ))}
    </div>
  )
}

/**
 * What is typed in a value, kept here until it is done: written on blur or
 * Enter, dropped on Escape. Null while nothing is being typed, so a change made
 * elsewhere (a board, another app) shows at once.
 *
 * It used to be written on every key: each key rewrote the note, and the value
 * was trimmed as it went - `in progress` lost its space.
 */
function useDraft<T>(value: T, commit: (next: T) => void) {
  const [draft, setDraft] = useState<T | null>(null)
  return {
    shown: draft ?? value,
    setDraft,
    onBlur: (): void => {
      if (draft !== null && draft !== value) commit(draft)
      setDraft(null)
    },
    onKeyDown: (event: React.KeyboardEvent<HTMLInputElement>): void => {
      // On a Mac, Home and End in a field scroll the page: the note scrolled
      // away, its properties left the screen and took the field with them.
      if ((event.key === 'Home' || event.key === 'End') && !event.shiftKey && !event.metaKey && !event.altKey && !event.ctrlKey) {
        event.preventDefault()
        const at = event.key === 'Home' ? 0 : event.currentTarget.value.length
        event.currentTarget.setSelectionRange(at, at)
      }
      if (event.key === 'Enter') event.currentTarget.blur()
      if (event.key === 'Escape') {
        setDraft(null)
        // Blurred after the draft is gone, so nothing is written.
        const field = event.currentTarget
        requestAnimationFrame(() => field.blur())
      }
    },
  }
}

function TextDraft({
  value,
  placeholder,
  getCandidates,
  source,
  onCommit,
}: {
  value: string
  placeholder: string
  getCandidates: () => readonly LinkCandidate[]
  source: string
  onCommit: (next: string) => void
}): React.ReactElement {
  const draft = useDraft(value, onCommit)
  return (
    <LinkInput
      className="prop__input"
      value={draft.shown}
      placeholder={placeholder}
      getCandidates={getCandidates}
      source={source}
      onChange={draft.setDraft}
      onBlur={draft.onBlur}
      onKeyDown={draft.onKeyDown}
    />
  )
}

/**
 * A number - or a checkbox or date that does not fit its type - typed as text:
 * written as the type's value when it is one, else as typed, and marked.
 *
 * Not `<input type="number">`: it shows words in the file as nothing, cuts
 * `12 kg` to 12, and reads `-` or `1e` as no value, which emptied the property.
 */
function PlainDraft({
  kind,
  value,
  problem,
  onChange,
}: {
  kind: PropertyKind
  value: Field['value']
  problem: Mismatch | null
  onChange: (value: Field['value']) => void
}): React.ReactElement {
  const draft = useDraft(asText(value), (next) => onChange(fromTyped(kind, next)))
  return (
    <span className="prop__address">
      <input
        className="prop__input"
        inputMode={kind === 'number' ? 'decimal' : undefined}
        value={draft.shown}
        placeholder="Empty"
        onChange={(event) => draft.setDraft(event.target.value)}
        onBlur={draft.onBlur}
        onKeyDown={draft.onKeyDown}
      />
      {problem !== null && <MismatchMark problem={problem} />}
    </span>
  )
}

/** An option rename, counted and waiting to be done: `others` notes besides this one, `notes` in all. */
type OptionRename = { key: string; kind: PropertyKind; from: string; to: string; others: number; notes: number; merge: boolean }

const notesCount = (n: number): string => `${n} ${n === 1 ? 'note' : 'notes'}`

/** What a rename does, in a sentence: a merge said as one, so it is not taken for a plain rename. */
const renameBody = ({ key, from, to, notes, merge }: OptionRename): string =>
  merge
    ? `“${to}” is already an option of ${key}, so the two become one: “${from}” becomes “${to}” in the ${notesCount(notes)} that have it, and leaves the options.`
    : `“${from}” becomes “${to}” in the ${notesCount(notes)} that have it in ${key}.`

type Props = {
  /** The whole note text - frontmatter is part of the document. */
  text: string
  onChange: (next: string) => void
  /** Follow a `[[link]]` held in a property value. */
  onOpenLink: (target: string, heading: string | null) => void
  /** Note names offered after `[[` in a value. */
  getLinkCandidates: () => readonly LinkCandidate[]
  /** The note's path: links in its properties are read from there. */
  path: string
}

export function Properties({ text, onChange, onOpenLink, getLinkCandidates, path }: Props): React.ReactElement {
  /**
   * Shut until it is opened.
   *
   * It used to open itself on every note, so a header, a table and an "Add
   * property" button stood between the title and the first line of the text -
   * on a daily note, a third of the window spent on one `Link:` field. The
   * count in the header says whether there is anything in there worth opening.
   */
  const [collapsed, setCollapsed] = useState(true)
  /** Adding a property: its type being picked. */
  const [adding, setAdding] = useState(false)
  const [renaming, setRenaming] = useState<string | null>(null)
  /** The property whose type menu is open. */
  const [retyping, setRetyping] = useState<string | null>(null)
  const types = usePropertyTypes()

  /** The hidden properties shown for now, dimmed, to bring one back. */
  const [showHidden, setShowHidden] = useState(false)
  /**
   * Rows added or changed while the panel is open, in this note: kept on show
   * though Hide empty would take them, so a property does not vanish the
   * moment it is named, or its value cleared. Hide empty has them once the
   * panel closes.
   */
  const [kept, setKept] = useState<{ path: string; keys: ReadonlySet<string> }>({ path, keys: new Set() })
  const keep = (key: string): void => setKept((before) => ({ path, keys: new Set(before.path === path ? before.keys : []).add(key) }))
  const unkeep = (): void => setKept({ path, keys: new Set() })
  /** A row being dragged, and the row it would land before (null: at the end). */
  const [dragging, setDragging] = useState<string | null>(null)
  const [dropBefore, setDropBefore] = useState<string | null | undefined>(undefined)

  const parsed = useMemo(() => parseFrontmatter(text), [text])
  // The description is shown under the title (NoteDescription), not as a row.
  const all = parsed.fields.filter((field) => field.key !== DESCRIPTION_KEY)
  const empty = (field: Field): boolean => field.value === null || (Array.isArray(field.value) && field.value.length === 0) || field.value === ''
  // Hidden in every note by name, or for having no value: still in the file, out of the panel.
  const isHidden = (field: Field): boolean =>
    types.hidden.includes(field.key) || (types.hideEmpty && empty(field) && !(kept.path === path && kept.keys.has(field.key)))
  const shownFields = all.filter((field) => !isHidden(field))
  const hiddenCount = all.length - shownFields.length
  // Shown for now only while there is something hidden: brought back one by one, the list closes itself.
  const fields = showHidden && hiddenCount > 0 ? all : shownFields
  useEffect(() => {
    if (hiddenCount === 0 && showHidden) setShowHidden(false)
  }, [hiddenCount, showHidden])
  const count = all.length + parsed.opaque.length

  const drop = (before: string | null): void => {
    const key = dragging
    setDragging(null)
    setDropBefore(undefined)
    if (key === null || key === before) return
    onChange(moveField(text, key, before))
  }
  const kindFor = (field: Field): PropertyKind => kindOf(field, types.own, types.obsidian)

  /** The note as it is now, for a rename answered after a wait (the index, the question). */
  const latest = useRef(text)
  latest.current = text
  /** An option rename waiting for its answer: how many notes hold it, and whether it merges into another. */
  const [optionRename, setOptionRename] = useState<OptionRename | null>(null)

  /**
   * An option renamed: counted first in the other notes (the index), then
   * done at once when only this note holds it, else asked - saying how many
   * notes change, and that the two become one when the new name is already
   * an option.
   */
  const askRename = async (field: Field, from: string, to: string): Promise<void> => {
    const kind = kindFor(field)
    const merge = optionsOf(field.key, kind, types.options).some((o) => o.name === to)
    const here = renameOptionIn(latest.current, field.key, from, to) !== latest.current
    const { notes } = await api.invoke(IPC.propertiesRenameOption, field.key, from, to, path, false)
    const plan: OptionRename = { key: field.key, kind, from, to, others: notes, notes: notes + (here ? 1 : 0), merge }
    if (notes === 0 && !merge) renameNow(plan)
    else setOptionRename(plan)
  }

  const renameNow = (plan: OptionRename): void => {
    const list = optionsOf(plan.key, plan.kind, types.options)
    setPropertyOptions(plan.key, plan.merge ? list.filter((o) => o.name !== plan.from) : list.map((o) => (o.name === plan.from ? { ...o, name: plan.to } : o)))
    // This note through the editor: one edit to undo, and nothing typed lost. The others in main.
    const next = renameOptionIn(latest.current, plan.key, plan.from, plan.to)
    if (next !== latest.current) {
      keep(plan.key)
      onChange(next)
    }
    if (plan.others > 0) void api.invoke(IPC.propertiesRenameOption, plan.key, plan.from, plan.to, path, true)
  }

  /**
   * A property made at once by its type, named by it (`Checkbox`, then
   * `Checkbox 2`), with nothing focused: its name and its value are changed
   * where they are, as the person picks.
   */
  const add = (kind: PropertyKind): void => {
    setAdding(false)
    const label = kindInfo(kind).label
    let key = label
    for (let n = 2; parsed.fields.some((field) => field.key === key); n++) key = `${label} ${n}`
    // Its type is the vault's from now on, as Obsidian keeps one per name. Empty: a bare `key:`
    // (null, not `''`, which would be `key: ""`), what a human would have typed.
    if (kind !== 'text' || types.own[key] !== undefined) setPropertyType(key, kind)
    keep(key)
    onChange(setField(text, key, emptyValue(kind)))
  }

  /**
   * A property renamed, its type and options going with it: types are kept by
   * name, so a Status renamed Stage would otherwise read as text. A name that
   * already has a type keeps its own, as the vault has it.
   */
  const rename = (field: Field, to: string): void => {
    const next = renameField(text, field.key, to)
    if (next === text) return
    const kind = types.own[field.key] ?? types.obsidian[field.key]
    if (kind !== undefined && types.own[to] === undefined && types.obsidian[to] === undefined) setPropertyType(to, kind)
    const options = types.options[field.key]
    if (options !== undefined && types.options[to] === undefined) setPropertyOptions(to, options)
    keep(to)
    onChange(next)
  }

  const retype = (field: Field, kind: PropertyKind): void => {
    setRetyping(null)
    setPropertyType(field.key, kind)
    keep(field.key)
    const value = convertValue(field.value, kind)
    // Made a select, multi-select or status: what it held becomes its options, gray until coloured.
    if (kind === 'select' || kind === 'multi' || kind === 'status') {
      const have = [...optionsOf(field.key, kind, types.options)]
      const fresh = pickedOf(value).filter((name) => !have.some((o) => o.name === name))
      for (const name of fresh) have.push(newOption(name, kind))
      if (fresh.length > 0) setPropertyOptions(field.key, have)
    }
    if (JSON.stringify(value) !== JSON.stringify(field.value)) onChange(setField(text, field.key, value))
  }

  return (
    <section className={`props${collapsed ? ' is-collapsed' : ''}`}>
      {count === 0 && collapsed ? (
        <button
          className="props__head"
          onClick={() => {
            // Straight to the type menu: there is no table yet to open.
            setCollapsed(false)
            setAdding(true)
          }}
        >
          <Icon name="plus" size={12} />
          <span className="props__summary">Add property</span>
        </button>
      ) : (
        <button
          className="props__head"
          // Pressing it keeps the focus where it is: an open type menu losing it closed the panel under the
          // press, the head became "Add property", and the click that followed opened it all again.
          onMouseDown={(event) => event.preventDefault()}
          onClick={(event) => {
            const closing = !collapsed
            // A value being typed is written first, as leaving its field would write it. A property still being
            // made (its type or name being picked) is dropped instead: closing is not saying yes to it.
            const typing = document.activeElement
            if (closing && !adding && typing instanceof HTMLElement && event.currentTarget.closest('.props')?.contains(typing) === true) typing.blur()
            setCollapsed(closing)
            if (closing) {
              setAdding(false)
              setRetyping(null)
              unkeep()
            }
          }}
          aria-expanded={!collapsed}
        >
          <span className={`props__chevron${collapsed ? '' : ' is-open'}`}>{'›'}</span>
          <span className="props__summary">
            {shownFields.map((field, i) => (
              <span key={field.key}>
                {i > 0 && <span className="props__dot"> · </span>}
                <span className="props__key">{field.key}</span> {summary(field.value)}
              </span>
            ))}
            {shownFields.length === 0 && (hiddenCount > 0 ? `${hiddenCount} hidden` : 'Properties')}
          </span>
        </button>
      )}

      {!collapsed && (
        <div className="props__body">
          {fields.map((field) => (
            <div
              className={`prop${isHidden(field) ? ' prop--hidden' : ''}${dropBefore === field.key ? ' is-drop-before' : ''}${dragging === field.key ? ' is-dragging' : ''}`}
              key={field.key}
              onDragOver={(event) => {
                if (dragging === null) return
                event.preventDefault()
                event.stopPropagation()
                setDropBefore(field.key)
              }}
              onDrop={(event) => {
                if (dragging === null) return
                event.preventDefault()
                event.stopPropagation()
                drop(field.key)
              }}
            >
              <span className="prop__key">
                <span
                  className="prop__grip"
                  draggable
                  role="button"
                  aria-label={`Move ${field.key}`}
                  title="Drag to move"
                  onDragStart={(event) => {
                    event.stopPropagation()
                    event.dataTransfer.effectAllowed = 'move'
                    event.dataTransfer.setData('application/x-recto-property', field.key)
                    setDragging(field.key)
                  }}
                  onDragEnd={() => {
                    setDragging(null)
                    setDropBefore(undefined)
                  }}
                >
                  <Icon name="grip-vertical" size={12} />
                </span>
                <Tip label={`${kindInfo(kindFor(field)).label} · change type`} placement="right">
                  <button className="prop__type" aria-label={`Type of ${field.key}`} onClick={() => setRetyping(retyping === field.key ? null : field.key)}>
                    <Icon name={kindInfo(kindFor(field)).icon} size={13} />
                  </button>
                </Tip>
                {renaming === field.key ? (
                  <input
                    className="prop__rename"
                    aria-label={`Name of ${field.key}`}
                    defaultValue={field.key}
                    autoFocus
                    // The caret at the end, nothing selected: what to change is the person's to pick.
                    onFocus={(event) => event.currentTarget.setSelectionRange(field.key.length, field.key.length)}
                    onBlur={(event) => {
                      setRenaming(null)
                      const to = event.target.value.trim()
                      if (to !== '' && to !== field.key) rename(field, to)
                    }}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') event.currentTarget.blur()
                      if (event.key === 'Escape') setRenaming(null)
                    }}
                  />
                ) : (
                  <Tip label={field.key} hint="Click to rename" placement="right">
                    <button className="prop__keyname" onClick={() => setRenaming(field.key)}>
                      {field.key}
                    </button>
                  </Tip>
                )}
              </span>

              {field.key === TOPICS_PROPERTY ? (
                <TopicChips
                  links={linksIn(text, TOPICS_PROPERTY)}
                  onRemove={(link) =>
                    onChange(
                      writeLinks(
                        text,
                        TOPICS_PROPERTY,
                        linksIn(text, TOPICS_PROPERTY).filter((l) => l !== link),
                      ),
                    )
                  }
                />
              ) : (
                <ValueEditor
                  field={field}
                  kind={kindFor(field)}
                  options={optionsOf(field.key, kindFor(field), types.options)}
                  onOptions={(list) => setPropertyOptions(field.key, list)}
                  onRenameOption={(from, to) => void askRename(field, from, to)}
                  onChange={(value) => {
                    keep(field.key)
                    onChange(setField(text, field.key, value))
                  }}
                  onOpenLink={onOpenLink}
                  getCandidates={getLinkCandidates}
                  source={path}
                />
              )}

              <Tip label={types.hidden.includes(field.key) ? `Show “${field.key}” again` : `Hide “${field.key}” in every note`} hint="It stays in the notes">
                <button
                  className="prop__hide"
                  aria-label={types.hidden.includes(field.key) ? `Show ${field.key}` : `Hide ${field.key}`}
                  onClick={() => {
                    const hide = !types.hidden.includes(field.key)
                    // Hiding one is putting it away: the hidden ones are not left on show with it.
                    if (hide) setShowHidden(false)
                    setPropertyHidden(field.key, hide)
                  }}
                >
                  <Icon name={types.hidden.includes(field.key) ? 'eye' : 'eye-off'} size={12} />
                </button>
              </Tip>
              <Tip label={`Remove “${field.key}”`}>
                <button className="prop__remove" aria-label={`Remove ${field.key}`} onClick={() => onChange(removeField(text, field.key))}>
                  <Icon name="x" size={12} />
                </button>
              </Tip>
              {/* Under the row, across it, in the note's flow: what is below moves down to make room. */}
              {retyping === field.key && <KindMenu current={kindFor(field)} onPick={(kind) => retype(field, kind)} onClose={() => setRetyping(null)} />}
            </div>
          ))}

          {parsed.opaque.length > 0 && (
            <div className="prop prop--opaque">
              <pre className="prop__opaque">{parsed.opaque.join('\n')}</pre>
              <span className="prop__opaque-note">Kept exactly as written — nested YAML is not edited here, so nothing is flattened.</span>
            </div>
          )}

          {adding ? (
            <div className="prop prop--adding">
              <KindMenu
                current={null}
                onPick={add}
                onClose={() => {
                  setAdding(false)
                  if (count === 0) setCollapsed(true)
                }}
              />
            </div>
          ) : (
            <div
              className={`props__foot${dropBefore === null ? ' is-drop-before' : ''}`}
              onDragOver={(event) => {
                if (dragging === null) return
                event.preventDefault()
                event.stopPropagation()
                setDropBefore(null)
              }}
              onDrop={(event) => {
                if (dragging === null) return
                event.preventDefault()
                event.stopPropagation()
                drop(null)
              }}
            >
              <button className="props__add" onClick={() => setAdding(true)}>
                <Icon name="plus" size={13} />
                Add a property
              </button>
              <span className="props__gap" />
              {hiddenCount > 0 && (
                <button className="props__add props__toggle" aria-pressed={showHidden} onClick={() => setShowHidden(!showHidden)}>
                  {showHidden ? `Hide ${hiddenCount} again` : `${hiddenCount} hidden`}
                </button>
              )}
              <button
                className="props__add props__toggle"
                aria-pressed={types.hideEmpty}
                onClick={() => {
                  // Pressed, it hides every empty one, those just added too.
                  if (!types.hideEmpty) {
                    setShowHidden(false)
                    unkeep()
                  }
                  setHideEmpty(!types.hideEmpty)
                }}
              >
                {types.hideEmpty ? 'Show empty' : 'Hide empty'}
              </button>
            </div>
          )}
        </div>
      )}
      {optionRename !== null && (
        <ConfirmDialog
          title={optionRename.merge ? `Merge “${optionRename.from}” into “${optionRename.to}”?` : `Rename “${optionRename.from}”?`}
          body={renameBody(optionRename)}
          confirmLabel={`${optionRename.merge ? 'Merge' : 'Rename'} in ${notesCount(optionRename.notes)}`}
          danger={false}
          onConfirm={() => {
            renameNow(optionRename)
            setOptionRename(null)
          }}
          onCancel={() => setOptionRename(null)}
        />
      )}
    </section>
  )
}
