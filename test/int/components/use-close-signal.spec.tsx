// @vitest-environment jsdom
/** The open → closed signal shared by the doc-switch drawers and the block-op modals. */
import { cleanup, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { useCloseSignal } from '../../../packages/plugin/dist/hooks/useCloseSignal.js'

afterEach(cleanup)

describe('useCloseSignal', () => {
  it('fires once per open → closed transition, and not before the first open', () => {
    const onClose = vi.fn()
    const { rerender } = renderHook(({ isOpen }) => useCloseSignal(isOpen, onClose), {
      initialProps: { isOpen: false },
    })
    expect(onClose).not.toHaveBeenCalled()

    rerender({ isOpen: true })
    rerender({ isOpen: false })
    rerender({ isOpen: false })
    expect(onClose).toHaveBeenCalledTimes(1)

    rerender({ isOpen: true })
    rerender({ isOpen: false })
    expect(onClose).toHaveBeenCalledTimes(2)
  })

  it('runs the latest callback, and a new callback alone fires nothing', () => {
    const first = vi.fn()
    const second = vi.fn()
    const { rerender } = renderHook<void, { isOpen: boolean; onClose: () => void }>(
      ({ isOpen, onClose }) => useCloseSignal(isOpen, onClose),
      { initialProps: { isOpen: true, onClose: first } },
    )
    rerender({ isOpen: true, onClose: second })
    rerender({ isOpen: false, onClose: second })
    rerender({ isOpen: false, onClose: () => first() })

    expect(first).not.toHaveBeenCalled()
    expect(second).toHaveBeenCalledTimes(1)
  })
})
