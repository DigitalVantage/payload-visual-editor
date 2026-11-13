/**
 * Keeps the overlay host in the browser's top layer, above everything the
 * site can stack: `z-index` cannot beat a modal `<dialog>` or a popover, and a
 * `transform` / `filter` on `body` re-anchors `position: fixed` to the body
 * instead of the viewport. Top-layer elements escape both.
 *
 * The top layer is ordered by insertion, so the host is re-shown whenever the
 * site opens a dialog or popover after it. While a modal dialog is open the
 * rest of the document is inert, so the host moves into that dialog to keep
 * its buttons clickable, and back to `body` once the dialog closes.
 *
 * Without the Popover API (Safari < 17, Firefox < 125) the host still moves
 * into open modals, and its `z-index` covers the rest.
 */
export type TopLayer = {
  dispose: () => void
}

const supportsPopover = (element: HTMLElement): boolean => typeof element.showPopover === 'function'

const isModal = (element: Element): boolean => {
  try {
    return element.matches(':modal')
  } catch {
    // `:modal` unsupported: an open dialog is the best guess
    return element instanceof HTMLDialogElement && element.open
  }
}

export const keepInTopLayer = (host: HTMLElement): TopLayer => {
  const doc = host.ownerDocument
  const popover = supportsPopover(host)
  if (popover) {
    host.setAttribute('popover', 'manual')
  }
  // The dialog that opened last is the one on top
  let lastModal: HTMLDialogElement | null = null

  const topmostModal = (): HTMLDialogElement | null => {
    if (lastModal?.isConnected && isModal(lastModal)) {
      return lastModal
    }
    const modals = [...doc.querySelectorAll('dialog')].filter(isModal)
    return modals.at(-1) ?? null
  }

  const place = (): void => {
    const parent = topmostModal() ?? doc.body
    if (host.parentNode !== parent) {
      // Moving a popover closes it; it is shown again below
      parent.appendChild(host)
    }
    if (!popover) {
      return
    }
    try {
      // Re-show to move to the top of the top layer
      if (host.matches(':popover-open')) {
        host.hidePopover()
      }
      host.showPopover()
    } catch {
      // Not shown in the top layer: the z-index fallback applies
    }
  }

  const onToggle = (event: Event): void => {
    const target = event.target
    if (target === host || !(target instanceof Element)) {
      return
    }
    if (target instanceof HTMLDialogElement) {
      lastModal = target.open && isModal(target) ? target : lastModal
      place()
    } else if (target.hasAttribute('popover') && (event as ToggleEvent).newState === 'open') {
      place()
    }
  }

  // Dialogs announce themselves through the `open` attribute in every browser
  // (their `toggle` event is recent); a removed dialog takes the host with it
  const observer = new MutationObserver((mutations) => {
    let changed = !host.isConnected
    for (const mutation of mutations) {
      if (mutation.type === 'attributes' && mutation.target instanceof HTMLDialogElement) {
        if (mutation.target.open && isModal(mutation.target)) {
          lastModal = mutation.target
        }
        changed = true
      }
    }
    if (changed) {
      place()
    }
  })

  place()
  doc.addEventListener('toggle', onToggle, { capture: true })
  observer.observe(doc.documentElement, { attributeFilter: ['open'], attributes: true, childList: true, subtree: true })

  return {
    dispose: () => {
      observer.disconnect()
      doc.removeEventListener('toggle', onToggle, { capture: true })
      lastModal = null
    },
  }
}
