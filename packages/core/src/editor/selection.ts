import type { SiteBridge } from '../bridge.js'
import type { RowChip, RowChipAction } from '../overlay/chips.js'
import type { OverlayRenderer } from '../overlay/index.js'
import type { RegionRegistry, ScannedRegion } from '../scanner.js'
import type { BlockOps } from './blockOps.js'
import type { DocAccess } from './docAccess.js'
import type { InlineEdit } from './inlineEdit.js'
import type { RowDrag } from './rowDrag.js'

import { PVE_ATTR } from '../attrs.js'
import { historyShortcut, isTypingTarget } from '../keys.js'

export type Selection = {
  /** Adds the document listeners for hover, click-to-lock and dblclick-to-edit. */
  attach: () => void
  chipAction: (action: RowChipAction) => void
  chipDragStart: (event: PointerEvent) => void
  /** Admin-initiated clear (`deselect`) — not echoed back. */
  clearLock: () => void
  detach: () => void
  /** Flash the best region for a path (reverse focus sync), scrolling it into view. */
  flashPath: (path: string) => void
  /**
   * The region of the last `select` sent to the admin. Region ids repeat when
   * a path is rendered twice; this is the element the user actually picked.
   * It outlives the lock on purpose: the admin's `inline-edit` answers that
   * `select`, and the caller re-checks that the element is still connected.
   */
  lastSelected: () => null | ScannedRegion
  /** Drops hover and lock without notifying the admin. */
  reset: () => void
  /** Nodes may be replaced (live-preview re-render) or removed (block op) — re-resolve by identity. */
  resolveAfterRescan: (regions: ScannedRegion[]) => void
}

export type SelectionDeps = {
  access: DocAccess
  blockOps: Pick<BlockOps, 'moveRow' | 'opsForRow' | 'rowAction'>
  bridge: Pick<SiteBridge, 'readOnly' | 'send'>
  chip: Pick<RowChip, 'hide' | 'show'>
  /** Pointer events inside a field being edited in place belong to the text, not the canvas. */
  inline: Pick<InlineEdit, 'contains'>
  overlay: Pick<OverlayRenderer, 'flash' | 'layerContains' | 'setHover' | 'setLocked'>
  registry: Pick<RegionRegistry, 'regionForElement' | 'regions'>
  rowDrag: Pick<RowDrag, 'active' | 'start'>
}

/** Popover anchor near an element's top-right corner, where the chip sits — clamped to the viewport. */
const anchorNear = (element: Element): { x: number; y: number } => {
  const rect = element.getBoundingClientRect()
  return {
    x: Math.max(8, Math.min(rect.right - 12, window.innerWidth - 8)),
    y: Math.max(8, Math.min(rect.top + 12, window.innerHeight - 8)),
  }
}

/** A region's counterpart in a fresh scan: same element, same identity, or — for a row — same row id. */
const relocate = (region: ScannedRegion, regions: ScannedRegion[]): null | ScannedRegion =>
  regions.find((candidate) => candidate.element === region.element && candidate.kind === region.kind) ??
  regions.find((candidate) => candidate.regionId === region.regionId) ??
  (region.rowId
    ? regions.find(
        (candidate) => candidate.kind === 'row' && candidate.rowId === region.rowId && candidate.scope === region.scope,
      )
    : undefined) ??
  null

/**
 * Pointer- and keyboard-driven selection on the page: hover highlight, click-to-lock with
 * the row chip, dblclick-to-edit and doc-switch requests, and the admin's
 * hover/select/deselect notifications that go with them. Arrow keys step the
 * lock through editable regions in document order; Enter edits the locked one;
 * Alt+arrows move the locked row.
 */
export const createSelection = ({
  access,
  blockOps,
  bridge,
  chip,
  inline,
  overlay,
  registry,
  rowDrag,
}: SelectionDeps): Selection => {
  let hovered: null | ScannedRegion = null
  let locked: null | ScannedRegion = null
  let chipRegion: null | ScannedRegion = null
  let lastSelected: null | ScannedRegion = null
  // Switch regions highlight locally but are not admin hovers — dedupe on what
  // the admin actually saw last
  let lastHoverSent: null | string = null

  /** The row whose chip should show for a hovered region: itself, or the nearest marked row ancestor. */
  const rowRegionFor = (region: ScannedRegion): null | ScannedRegion => {
    if (region.kind === 'row') {
      return region
    }
    const rowElement = region.element.closest(`[${PVE_ATTR.field}][${PVE_ATTR.row}]`)
    if (!rowElement) {
      return null
    }
    return registry.regions.find((candidate) => candidate.kind === 'row' && candidate.element === rowElement) ?? null
  }

  // The chip pins to the locked row when one is set, so it can be reached
  // without the pointer needing to stay over the row; otherwise it follows the
  // hovered row. Switch regions never get a chip. Edit and
  // show-in-layout ride on row editability alone, independent of block-op config.
  const syncChip = (): void => {
    const active = locked ?? hovered
    const switching = active ? access.isSwitchRegion(active) : false
    const chipRow = active && !switching ? rowRegionFor(active) : null
    const ops = chipRow && !bridge.readOnly ? blockOps.opsForRow(chipRow) : null
    const editable = chipRow !== null && !bridge.readOnly && access.isEditable(chipRow)
    if (chipRow && (ops || editable)) {
      chipRegion = chipRow
      chip.show(chipRow.element, {
        ...(ops ?? { add: false, duplicate: false, move: false, remove: false }),
        edit: editable,
        reveal: editable,
      })
    } else {
      chipRegion = null
      chip.hide()
    }
  }

  const setHovered = (region: null | ScannedRegion): void => {
    if (hovered?.regionId === region?.regionId && hovered?.element === region?.element) {
      return
    }
    const changedIdentity = hovered?.regionId !== region?.regionId
    hovered = region
    const switching = region ? access.isSwitchRegion(region) : false
    overlay.setHover(
      region
        ? { element: region.element, label: switching ? access.scopeLabel(region.scope) : access.regionLabel(region) }
        : null,
    )
    syncChip()

    if (changedIdentity) {
      const visible = region && !switching ? region : null
      if ((visible?.regionId ?? null) !== lastHoverSent) {
        lastHoverSent = visible?.regionId ?? null
        bridge.send('hover', visible ? { path: visible.path, regionId: visible.regionId, scope: visible.scope } : null)
      }
    }
  }

  /**
   * Click-to-lock: a persistent "selected" highlight that keeps the row's chip
   * reachable. Clearing the lock or moving it to a different region notifies
   * the admin (`deselect` — closes the popover) unless the change was
   * admin-initiated in the first place.
   */
  const setLocked = (region: null | ScannedRegion, opts: { notify: boolean } = { notify: true }): void => {
    if (locked?.regionId === region?.regionId && locked?.element === region?.element) {
      return
    }
    const hadLock = locked !== null
    const changedIdentity = locked?.regionId !== region?.regionId
    locked = region
    overlay.setLocked(region ? { element: region.element, label: access.regionBreadcrumb(region) } : null)
    syncChip()
    if (opts.notify && hadLock && changedIdentity) {
      bridge.send('deselect', null)
    }
  }

  /** Lock the region (rows stand in for their leaves) and ask the admin to edit it. */
  const sendSelect = (region: ScannedRegion, point?: { x: number; y: number }): void => {
    lastSelected = region
    setLocked(rowRegionFor(region) ?? region)
    const rect = region.element.getBoundingClientRect()
    bridge.send('select', {
      path: region.path,
      point,
      rect: { height: rect.height, width: rect.width, x: rect.left, y: rect.top },
      regionId: region.regionId,
      scope: region.scope,
    })
  }

  const regionFromEventTarget = (target: EventTarget | null): null | ScannedRegion => {
    if (!(target instanceof Element)) {
      return null
    }
    // Nearest actionable marked ancestor: a denied leaf inside an allowed row
    // still selects the row; a region of another document is a doc-switch target.
    for (
      let element = target.closest(`[${PVE_ATTR.field}]`);
      element;
      element = element.parentElement?.closest(`[${PVE_ATTR.field}]`) ?? null
    ) {
      const region = registry.regionForElement(element)
      if (region && (access.isEditable(region) || access.isSwitchRegion(region))) {
        return region
      }
    }
    return null
  }

  const onPointerMove = (event: PointerEvent): void => {
    if (rowDrag.active) {
      return
    }
    // Pointer over the overlay's own UI (chip, add buttons): keep the current hover
    if (overlay.layerContains(event.target)) {
      return
    }
    setHovered(regionFromEventTarget(event.target))
  }

  const onPointerLeave = (): void => {
    if (!rowDrag.active) {
      setHovered(null)
    }
  }

  // Single click only selects (lock + chip); editing waits for a double-click
  // or the chip's edit button, so browsing marked content doesn't spawn popovers.
  const onClick = (event: MouseEvent): void => {
    if (overlay.layerContains(event.target) || inline.contains(event.target)) {
      return
    }
    const region = regionFromEventTarget(event.target)
    if (!region) {
      // Click on unmarked page space clears the current selection.
      setLocked(null)
      return
    }
    event.preventDefault()
    event.stopPropagation()
    if (!access.isSwitchRegion(region)) {
      setLocked(rowRegionFor(region) ?? region)
    }
  }

  const onDblClick = (event: MouseEvent): void => {
    if (overlay.layerContains(event.target) || inline.contains(event.target)) {
      return
    }
    const region = regionFromEventTarget(event.target)
    if (!region) {
      return
    }
    event.preventDefault()
    event.stopPropagation()
    window.getSelection?.()?.removeAllRanges()
    if (access.isSwitchRegion(region)) {
      bridge.send('doc-switch-request', { scope: region.scope })
    } else {
      sendSelect(region, { x: event.clientX, y: event.clientY })
    }
  }

  // The second mousedown of a double-click would select a word — suppress it
  // on marked regions so dblclick-to-edit doesn't highlight page text.
  const onMouseDown = (event: MouseEvent): void => {
    if (
      event.detail > 1 &&
      !overlay.layerContains(event.target) &&
      !inline.contains(event.target) &&
      regionFromEventTarget(event.target)
    ) {
      event.preventDefault()
    }
  }

  /** Editable leaves and rows in document order — what arrow keys step through. */
  const navigableRegions = (): ScannedRegion[] =>
    registry.regions.filter(
      (region) => region.kind !== 'container' && region.element.isConnected && access.isEditable(region),
    )

  const lockAndReveal = (region: ScannedRegion): void => {
    setLocked(region)
    const rect = region.element.getBoundingClientRect()
    if ((rect.top < 0 || rect.bottom > window.innerHeight) && typeof region.element.scrollIntoView === 'function') {
      region.element.scrollIntoView({ block: 'nearest' })
    }
  }

  const stepLock = (direction: -1 | 1): void => {
    const regions = navigableRegions()
    if (regions.length === 0) {
      return
    }
    const current = locked ? regions.findIndex((region) => region.regionId === locked?.regionId) : -1
    const next =
      current === -1
        ? direction === 1
          ? 0
          : regions.length - 1
        : Math.max(0, Math.min(regions.length - 1, current + direction))
    lockAndReveal(regions[next]!)
  }

  // Keys only act on the editing canvas — never while the page's own controls have focus
  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key === 'Escape' && locked) {
      setLocked(null)
      return
    }
    if (event.defaultPrevented || isTypingTarget(event.target)) {
      return
    }
    // Undo/redo live in the admin; the shortcut works from the page too
    const history = historyShortcut(event)
    if (history && !bridge.readOnly) {
      event.preventDefault()
      bridge.send('history', { action: history })
      return
    }
    if (event.ctrlKey || event.metaKey) {
      return
    }
    if (event.altKey && !event.shiftKey && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
      const row = locked ? rowRegionFor(locked) : null
      if (row) {
        event.preventDefault()
        blockOps.moveRow(row, event.key === 'ArrowDown' ? 1 : -1)
      }
      return
    }
    if (event.altKey || event.shiftKey) {
      return
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      stepLock(event.key === 'ArrowDown' ? 1 : -1)
      return
    }
    if (event.key === 'Enter' && locked) {
      event.preventDefault()
      sendSelect(locked, anchorNear(locked.element))
    }
  }

  return {
    attach: () => {
      document.addEventListener('pointermove', onPointerMove, { passive: true })
      document.documentElement.addEventListener('pointerleave', onPointerLeave)
      document.addEventListener('mousedown', onMouseDown, { capture: true })
      document.addEventListener('click', onClick, { capture: true })
      document.addEventListener('dblclick', onDblClick, { capture: true })
      document.addEventListener('keydown', onKeyDown)
    },
    chipAction: (action) => {
      const row = chipRegion
      if (!row) {
        return
      }
      if (action === 'edit') {
        sendSelect(row, anchorNear(row.element))
        return
      }
      if (action === 'show-in-layout') {
        setLocked(row)
        bridge.send('reveal', { path: row.path, regionId: row.regionId, scope: row.scope })
        return
      }
      blockOps.rowAction(row, action)
    },
    chipDragStart: (event) => {
      if (chipRegion) {
        rowDrag.start(chipRegion, event)
      }
    },
    clearLock: () => setLocked(null, { notify: false }),
    lastSelected: () => lastSelected,
    detach: () => {
      document.removeEventListener('pointermove', onPointerMove)
      document.documentElement.removeEventListener('pointerleave', onPointerLeave)
      document.removeEventListener('mousedown', onMouseDown, { capture: true })
      document.removeEventListener('click', onClick, { capture: true })
      document.removeEventListener('dblclick', onDblClick, { capture: true })
      document.removeEventListener('keydown', onKeyDown)
    },
    flashPath: (path) => {
      const kindOrder = { container: 2, field: 0, row: 1 } as const
      const candidates = registry.regions
        .filter((region) => region.path === path && region.element.isConnected)
        .sort(
          (a, b) =>
            Number(access.matchesDoc(b.scope)) - Number(access.matchesDoc(a.scope)) ||
            kindOrder[a.kind] - kindOrder[b.kind],
        )
      const target = candidates[0]
      if (!target) {
        return
      }
      const rect = target.element.getBoundingClientRect()
      const outOfView = rect.bottom < 0 || rect.top > window.innerHeight
      if (outOfView && typeof target.element.scrollIntoView === 'function') {
        target.element.scrollIntoView({ behavior: 'smooth', block: 'center' })
      }
      overlay.flash(target.element)
    },
    reset: () => {
      lastSelected = null
      setLocked(null, { notify: false })
      setHovered(null)
    },
    resolveAfterRescan: (regions) => {
      if (locked) {
        // The same region under a new path (its row moved) is still the selection
        const relocated = relocate(locked, regions)
        if (relocated) {
          setLocked(relocated, { notify: false })
        } else {
          setLocked(null)
        }
      }
      if (hovered && !hovered.element.isConnected) {
        setHovered(regions.find((region) => region.regionId === hovered?.regionId) ?? null)
      }
    },
  }
}
