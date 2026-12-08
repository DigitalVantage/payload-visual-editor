import type { PveDocRef, PveLabels, PvePermissionSummary } from '@digitalvantage/payload-visual-editor-core'
import type { SanitizedDocumentPermissions, SanitizedFieldsPermissions } from 'payload'

import type { BlockSchemaLike, BlocksMapLike, FieldSchemaLike } from './fieldPaths.js'
import type { LabelLanguage } from './labels.js'

import { blocksOf } from './fieldPaths.js'
import { resolveLabel } from './labels.js'

const flattenFieldPermissions = (
  fields: SanitizedFieldsPermissions | undefined,
  prefix: string,
  out: PvePermissionSummary['fields'],
): void => {
  if (!fields || fields === true) {
    return
  }
  for (const [name, permission] of Object.entries(fields)) {
    const path = prefix ? `${prefix}.${name}` : name
    if (permission === true) {
      out[path] = { update: true }
      continue
    }
    out[path] = { update: permission.update === true }
    flattenFieldPermissions(permission.fields, path, out)
    if (permission.blocks) {
      for (const [blockSlug, blockPermission] of Object.entries(permission.blocks)) {
        if (blockPermission !== true) {
          flattenFieldPermissions(blockPermission.fields, `${path}.${blockSlug}`, out)
        }
      }
    }
  }
}

/**
 * Paths-only permission summary for `hello`. Paths are name-paths
 * (no row indexes), matching how Payload keys sanitized field permissions.
 */
export const buildPermissionSummary = (args: {
  canPublish: boolean
  canSave: boolean
  docPermissions?: SanitizedDocumentPermissions
}): PvePermissionSummary => {
  const fields: PvePermissionSummary['fields'] = {}
  flattenFieldPermissions(args.docPermissions?.fields, '', fields)
  return { canPublish: args.canPublish, canSave: args.canSave, fields }
}

const blockLabel = (block: BlockSchemaLike, language?: LabelLanguage): string =>
  resolveLabel(block.labels?.singular, language) ?? block.slug

/**
 * Map of block slug → display label, collected from every blocks field in the
 * schema, inline blocks and `blockReferences` (via `blocksMap`) alike. Each
 * block is visited once, so self-referencing blocks terminate. Without
 * `language`, a label given per language falls back to the slug.
 */
export const collectBlockLabels = (
  fields: FieldSchemaLike[],
  blocksMap?: BlocksMapLike,
  language?: LabelLanguage,
): Record<string, string> => {
  const labels: Record<string, string> = {}
  const visited = new Set<BlockSchemaLike>()
  const visitFields = (list: FieldSchemaLike[]): void => {
    for (const field of list) {
      for (const block of blocksOf(field, blocksMap)) {
        if (visited.has(block)) {
          continue
        }
        visited.add(block)
        if (!(block.slug in labels)) {
          labels[block.slug] = blockLabel(block, language)
        }
        visitFields(block.fields)
      }
      if (field.fields) {
        visitFields(field.fields)
      }
      for (const tab of field.tabs ?? []) {
        visitFields(tab.fields)
      }
    }
  }
  visitFields(fields)
  return labels
}

type EntityLike = { label?: unknown; labels?: { singular?: unknown }; slug: string }

const labelsBySlug = (entities: EntityLike[], label: (entity: EntityLike) => unknown, language: LabelLanguage) => {
  const out: Record<string, string> = {}
  for (const entity of entities) {
    const resolved = resolveLabel(label(entity), language)
    if (resolved) {
      out[entity.slug] = resolved
    }
  }
  return out
}

/**
 * The labels the page shows on its regions (`PveLabels`), in the admin's
 * language. Field keys mirror the permission summary's name paths (named
 * fields and named tabs add a segment, unnamed wrappers and array rows none),
 * restarted at each block, so every block is walked once.
 */
export const collectAdminLabels = (args: {
  blocksMap?: BlocksMapLike
  collections: EntityLike[]
  fields: FieldSchemaLike[]
  globals: EntityLike[]
  language: LabelLanguage
}): PveLabels => {
  const { blocksMap, language } = args
  const blockFields: PveLabels['blockFields'] = {}
  const visited = new Set<BlockSchemaLike>()
  const visitFields = (list: FieldSchemaLike[], prefix: string, out: Record<string, string>): void => {
    for (const field of list) {
      const path = field.name ? (prefix ? `${prefix}.${field.name}` : field.name) : prefix
      const label = field.name ? resolveLabel(field.label, language) : undefined
      if (label) {
        out[path] = label
      }
      if (field.fields) {
        visitFields(field.fields, path, out)
      }
      for (const tab of field.tabs ?? []) {
        const tabPath = tab.name ? (path ? `${path}.${tab.name}` : tab.name) : path
        const tabLabel = tab.name ? resolveLabel(tab.label, language) : undefined
        if (tabLabel) {
          out[tabPath] = tabLabel
        }
        visitFields(tab.fields, tabPath, out)
      }
      for (const block of blocksOf(field, blocksMap)) {
        // A slug names one block: the first definition found wins, as in `collectBlockLabels`
        if (!visited.has(block) && !(block.slug in blockFields)) {
          visited.add(block)
          blockFields[block.slug] = {}
          visitFields(block.fields, '', blockFields[block.slug])
        }
      }
    }
  }
  const docFields: Record<string, string> = {}
  visitFields(args.fields, '', docFields)
  return {
    blockFields,
    collections: labelsBySlug(args.collections, (collection) => collection.labels?.singular, language),
    docFields,
    globals: labelsBySlug(args.globals, (global) => global.label, language),
  }
}

export const buildDocRef = (args: { collectionSlug?: string; globalSlug?: string; id?: number | string }): PveDocRef =>
  args.globalSlug
    ? { global: args.globalSlug }
    : { collection: args.collectionSlug, id: args.id !== undefined ? String(args.id) : undefined }
