import type {
  PveDocRef,
  PveMessagePayloads,
  PveMessageType,
  PvePermissionSummary,
  PveRegion,
} from '@digitalvantage/payload-visual-editor-core'

import { canUpdatePath, scopeMatchesDoc } from '@digitalvantage/payload-visual-editor-core'
import { useCallback, useRef } from 'react'

import type { BlocksMapLike, FieldSchemaLike } from '../../utils/fieldPaths.js'

import { useLatestCallback } from '../../hooks/useLatestCallback.js'
import { useForm } from '../../internal/payload-internals.js'
import { rowBlockType } from '../../utils/blockOps.js'
import { blockTypeAt, resolveInlineEdit, resolvePathByRowIds, rowIdsOnPath } from '../../utils/inlineEdit.js'
import { resolvePopoverTarget } from '../../utils/popoverTarget.js'

export type InlineEditOptions = {
  blocksMap: BlocksMapLike
  /** The document this form edits: the page may only write into its fields. */
  getDoc: () => PveDocRef
  /** Plugin option, drawer and SDK capability combined; read when a region is selected. */
  isEnabled: () => boolean
  getRegion: (regionId: string) => PveRegion | undefined
  /** The permission summary the page gets in `hello`; read when a region is selected. */
  getPermissions: () => PvePermissionSummary
  schemaFields: FieldSchemaLike[]
  send: <T extends PveMessageType>(type: T, payload: PveMessagePayloads[T]) => void
}

type PendingEdit = {
  multiline: boolean
  path: string
  regionId: string
  /** Ids of the rows on `path`, so a commit lands on the same field if rows moved meanwhile. */
  rowIds: string[]
  /** Opened in the popover or panel if the page cannot edit in place; null once that no longer fits. */
  select: null | PveMessagePayloads['select']
}

/**
 * In-place editing of `text` / `textarea` fields: on a double-click the admin
 * asks the page to make the region editable (`inline-edit`) instead of opening
 * the popover, and applies the committed text to that field through form
 * state, as the field's own input would. The page only ever reports a value
 * for the field the admin asked it to edit.
 */
export const useInlineEdit = ({
  blocksMap,
  getDoc,
  getPermissions,
  getRegion,
  isEnabled,
  schemaFields,
  send,
}: InlineEditOptions) => {
  // `disabled`: the document form is read-only (locked by another user, trashed, no save permission)
  const { disabled, dispatchFields, getFields, setModified } = useForm()
  const pending = useRef<null | PendingEdit>(null)

  /** Starts an in-place edit for a `select`; false when the field needs the popover. */
  const start = useLatestCallback((select: PveMessagePayloads['select']): boolean => {
    if (!isEnabled() || disabled) {
      return false
    }
    const { path, regionId } = select
    const region = getRegion(regionId)
    if (region?.kind !== 'field' || region.path !== path || !scopeMatchesDoc(region.scope, [getDoc()])) {
      return false
    }
    const fields = getFields()
    if (!canUpdatePath(path, getPermissions(), (rowPath) => blockTypeAt(fields, rowPath))) {
      return false
    }
    const target = resolvePopoverTarget({
      blocksMap,
      fields: schemaFields,
      getBlockType: (containerPath, rowIndex) => rowBlockType(fields, containerPath, rowIndex),
      path,
    })
    const inline = target && resolveInlineEdit(target, fields[path])
    const rowIds = rowIdsOnPath(fields, path)
    if (!inline || !rowIds) {
      return false
    }
    pending.current = { multiline: inline.multiline, path, regionId, rowIds, select }
    send('inline-edit', { ...inline, path, point: select.point, regionId })
    return true
  })

  /**
   * Handles `inline-edit-end`. Returns the `select` when the page could not
   * edit the region in place, so the caller opens the popover, with the path
   * the field has now; without the click point if the row moved since.
   */
  const end = useLatestCallback(
    (message: PveMessagePayloads['inline-edit-end']): null | PveMessagePayloads['select'] => {
      const edit = pending.current
      if (!edit || edit.path !== message.path || edit.regionId !== message.regionId) {
        return null
      }
      pending.current = null
      // The row may have moved or gone while the page answered or the text was typed
      const path = resolvePathByRowIds(getFields(), edit.path, edit.rowIds)
      if (path === null) {
        return null
      }
      if (message.outcome === 'unsupported') {
        if (!edit.select || path === edit.path) {
          return edit.select
        }
        // The row moved: the clicked point no longer marks the field, so the popover takes its default place
        const { path: _clickedPath, point: _point, rect: _rect, ...moved } = edit.select
        return { ...moved, path }
      }
      if (message.outcome !== 'commit' || typeof message.value !== 'string' || disabled) {
        return null
      }
      // A single-line field never takes line breaks, whatever the page sent
      const value = edit.multiline ? message.value : message.value.replace(/[\r\n]+/g, ' ')
      dispatchFields({ path, type: 'UPDATE', value })
      setModified(true)
      return null
    },
  )

  const reset = useCallback(() => {
    pending.current = null
  }, [])

  /** Keeps the waiting edit's text but opens no editor if the page refuses it (edit mode turned off). */
  const dropFallback = useCallback(() => {
    if (pending.current) {
      pending.current = { ...pending.current, select: null }
    }
  }, [])

  return { dropFallback, end, reset, start }
}
