import { useEffect, useRef } from 'react'

import { useLatestCallback } from './useLatestCallback.js'

/**
 * Calls `onClose` once each time a modal or drawer goes from open to closed,
 * whatever closed it (a button, Escape, a click outside). For Payload modals
 * that have no cancel callback of their own. `onClose` runs as it is at that
 * moment; a new function on every render fires nothing.
 */
export const useCloseSignal = (isOpen: boolean, onClose: () => void): void => {
  const wasOpen = useRef(false)
  const fire = useLatestCallback(onClose)
  useEffect(() => {
    if (isOpen) {
      wasOpen.current = true
    } else if (wasOpen.current) {
      wasOpen.current = false
      fire()
    }
  }, [isOpen, fire])
}
