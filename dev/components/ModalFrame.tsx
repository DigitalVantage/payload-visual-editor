'use client'

import React, { useEffect, useRef } from 'react'

/**
 * Renders its children inside a `<dialog>` opened with `showModal()`, the way
 * sites show newsletter or cookie modals: it sits in the browser's top layer,
 * above any z-index, and makes the rest of the page inert.
 */
export const ModalFrame: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const ref = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    const dialog = ref.current
    if (dialog && !dialog.open) {
      dialog.showModal()
    }
    return () => dialog?.close()
  }, [])

  return (
    <dialog data-modal-frame="" onCancel={(event) => event.preventDefault()} ref={ref} style={{ width: '80vw' }}>
      {children}
    </dialog>
  )
}
