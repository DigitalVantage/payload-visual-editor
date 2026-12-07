import type { FormState } from 'payload'

import type { Handshake } from './diagnostics.js'
import type { PopoverTarget } from './popoverTarget.js'

import { resolveRowIndexById, rowAt, rowBlockType } from './blockOps.js'

/** What the admin knows about a field's form state, as far as in-place editing cares. */
export type InlineFieldState = {
  /** A custom `Field` component replaces the stock input: its UI cannot be reproduced on the page. */
  customComponents?: { Field?: unknown }
  /** False when the field's `admin.condition` hides it in the admin. */
  passesCondition?: boolean
  value?: unknown
}

type InlineFieldConfig = {
  admin?: { disabled?: boolean; hidden?: boolean; readOnly?: boolean }
  hasMany?: boolean
  name?: string
}

/**
 * Whether in-place editing is on for this controller: the plugin option
 * allows it, the form is not a nested drawer (it has no page of its own), and
 * the page's SDK said in `hello-ack` that it can edit in place. An older SDK
 * keeps the popover.
 */
export const inlineEditAvailable = (args: { handshake: Handshake; inDrawer: boolean; option: boolean }): boolean =>
  args.option && !args.inDrawer && args.handshake.status === 'connected' && args.handshake.inlineEdit === true

/**
 * Whether a selected field can be edited in place on the page, and how: only
 * plain `text` / `textarea` fields the admin shows, with a string value and
 * the stock input.
 * Everything else keeps the popover. Whether the user may update the field is
 * the caller's check, against the same permission summary the page gets.
 */
export const resolveInlineEdit = (
  target: PopoverTarget,
  fieldState: InlineFieldState | undefined,
): null | { multiline: boolean; value: string } => {
  if (target.kind !== 'field' || (target.fieldType !== 'text' && target.fieldType !== 'textarea')) {
    return null
  }
  const field = target.fields[0] as InlineFieldConfig | undefined
  if (!field?.name || field.hasMany || field.admin?.readOnly || field.admin?.disabled || field.admin?.hidden) {
    return null
  }
  if (
    !fieldState ||
    typeof fieldState.value !== 'string' ||
    fieldState.customComponents?.Field !== undefined ||
    fieldState.passesCondition === false
  ) {
    return null
  }
  return { multiline: target.fieldType === 'textarea', value: fieldState.value }
}

/** The block slug of the row at `rowPath` (`layout.0`), from form state. */
export const blockTypeAt = (fields: FormState, rowPath: string): string | undefined => {
  const dot = rowPath.lastIndexOf('.')
  return rowBlockType(fields, rowPath.slice(0, dot), Number(rowPath.slice(dot + 1)))
}

/** Ids of the rows a data path runs through (`layout.0.items.2.text` → two ids); null when a row is missing. */
export const rowIdsOnPath = (fields: FormState, path: string): null | string[] => {
  const ids: string[] = []
  const segments = path.split('.')
  for (let i = 0; i < segments.length; i++) {
    if (/^\d+$/.test(segments[i]!)) {
      const id = rowAt(fields, segments.slice(0, i).join('.'), Number(segments[i]))?.id
      if (!id) {
        return null
      }
      ids.push(id)
    }
  }
  return ids
}

/**
 * The path a field has now, when rows along it may have moved since `ids`
 * were taken: each row index is looked up again by its id. Null when one of
 * those rows is gone.
 */
export const resolvePathByRowIds = (fields: FormState, path: string, ids: string[]): null | string => {
  const out: string[] = []
  let next = 0
  for (const segment of path.split('.')) {
    if (!/^\d+$/.test(segment)) {
      out.push(segment)
      continue
    }
    const id = ids[next++]
    const index = id === undefined ? null : resolveRowIndexById(fields, out.join('.'), id)
    if (index === null) {
      return null
    }
    out.push(String(index))
  }
  return next === ids.length ? out.join('.') : null
}
