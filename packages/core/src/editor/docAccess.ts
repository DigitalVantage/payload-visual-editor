import type { PveBlockOps, PveDocRef, PveMessagePayloads, PvePermissionSummary } from '../protocol.js'
import type { ScannedRegion } from '../scanner.js'

import { parseScope } from '../attrs.js'
import { canUpdatePath } from '../permissions.js'
import { ALL_BLOCK_OPS } from '../protocol.js'
import { enclosingRowPaths, humanizePathTail, scopeMatchesDoc } from './paths.js'

const CRUMB_SEPARATOR = ' › '
// The label has a max width; past this many crumbs the outermost give way to `…`
const MAX_CRUMBS = 4

export type DocAccess = {
  applyHello: (hello: PveMessagePayloads['hello']) => void
  readonly blockOps: PveBlockOps
  canUpdateContainer: (containerPath: string, scope: string) => boolean
  /** Remembers each row's block type — permissions are per block type. */
  indexRows: (regions: ScannedRegion[]) => void
  isEditable: (region: ScannedRegion) => boolean
  /** A foreign-scope region is clickable as a document switch, not editable in place. */
  isSwitchRegion: (region: ScannedRegion) => boolean
  matchesDoc: (scope: string) => boolean
  /** The region's label prefixed with its enclosing blocks: `Hero › Heading`. */
  regionBreadcrumb: (region: ScannedRegion) => string
  regionLabel: (region: ScannedRegion) => string
  /** Label for a region of another document: the entity name. */
  scopeLabel: (scope: string) => string
}

/**
 * What the admin's `hello` says this page may do: which documents it edits,
 * field permissions, enabled block ops and block labels. Affordance-level
 * gating only — the admin form and server access control remain
 * authoritative for anything the iframe requests.
 */
export const createDocAccess = ({ isReadOnly }: { isReadOnly: () => boolean }): DocAccess => {
  let labels: Record<string, string> = {}
  let docs: PveDocRef[] = []
  let permissions: null | PvePermissionSummary = null
  let blockOps: PveBlockOps = ALL_BLOCK_OPS
  let rowBlockTypes = new Map<string, string>()
  // Keyed by scope too: breadcrumbs must not borrow a block from another document
  let scopedRowBlockTypes = new Map<string, string>()

  const blockLabel = (blockType: string): string => labels[blockType] ?? blockType

  const regionLabel = (region: ScannedRegion): string =>
    region.kind === 'row' && region.blockType ? blockLabel(region.blockType) : humanizePathTail(region.path)

  const getBlockType = (rowPath: string): string | undefined => rowBlockTypes.get(rowPath)

  const canUpdate = (path: string, scope: string): boolean => {
    if (!scopeMatchesDoc(scope, docs)) {
      return false
    }
    return permissions ? canUpdatePath(path, permissions, getBlockType) : true
  }

  return {
    applyHello: (hello) => {
      labels = hello.labels ?? {}
      docs = hello.docs ?? []
      permissions = hello.permissions ?? null
      blockOps = hello.blockOps ?? ALL_BLOCK_OPS
    },
    get blockOps() {
      return blockOps
    },
    canUpdateContainer: canUpdate,
    indexRows: (regions) => {
      rowBlockTypes = new Map()
      scopedRowBlockTypes = new Map()
      for (const region of regions) {
        if (region.kind === 'row' && region.blockType) {
          rowBlockTypes.set(region.path, region.blockType)
          scopedRowBlockTypes.set(`${region.scope}|${region.path}`, region.blockType)
        }
      }
    },
    isEditable: (region) => canUpdate(region.path, region.scope),
    isSwitchRegion: (region) =>
      !scopeMatchesDoc(region.scope, docs) && parseScope(region.scope) !== null && !isReadOnly(),
    matchesDoc: (scope) => scopeMatchesDoc(scope, docs),
    regionBreadcrumb: (region) => {
      const crumbs = enclosingRowPaths(region.path).flatMap((rowPath) => {
        const blockType = scopedRowBlockTypes.get(`${region.scope}|${rowPath}`)
        return blockType ? [blockLabel(blockType)] : []
      })
      crumbs.push(regionLabel(region))
      return crumbs.length > MAX_CRUMBS
        ? ['…', ...crumbs.slice(-MAX_CRUMBS + 1)].join(CRUMB_SEPARATOR)
        : crumbs.join(CRUMB_SEPARATOR)
    },
    regionLabel,
    scopeLabel: (scope) => {
      const parsed = parseScope(scope)
      if (!parsed) {
        return scope
      }
      return humanizePathTail('global' in parsed ? parsed.global : parsed.collection)
    },
  }
}
