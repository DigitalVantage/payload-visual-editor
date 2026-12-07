// @vitest-environment jsdom
/**
 * FieldPopover. Closing: Escape and the close button close it, an Escape a
 * drawer above it consumes does not, and after a re-render Escape calls the
 * latest onClose. Rendering: a server-rendered field is requested once and
 * replaces the shimmer.
 */
import type { FieldPopoverProps } from '../../../packages/plugin/dist/components/FieldPopover/index.js'

import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { StrictMode } from 'react'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

import { FieldPopover } from '../../../packages/plugin/dist/components/FieldPopover/index.js'
import { modals, serverFunctions } from './payload-internals.mock.js'

vi.mock('../../../packages/plugin/dist/internal/payload-internals.js', () => import('./payload-internals.mock.js'))

const textTarget: FieldPopoverProps['target'] = {
  fieldSchemaPath: 'title',
  fieldType: 'text',
  fields: [{ name: 'title', type: 'text' }],
  kind: 'field',
  parentPath: '',
  parentSchemaPath: '',
  path: 'title',
}

const popover = (overrides: Partial<FieldPopoverProps> = {}) => (
  <FieldPopover
    anchor={{ x: 10, y: 10 }}
    entitySchemaPrefix="collection.pages"
    label="Title"
    onClose={vi.fn()}
    permissions={true}
    target={textTarget}
    {...overrides}
  />
)

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    disconnect() {}
    observe() {}
    unobserve() {}
  }
})

afterEach(() => {
  cleanup()
  modals.reset()
  vi.clearAllMocks()
})

describe('FieldPopover', () => {
  it('closes on Escape and on the close button', () => {
    const onClose = vi.fn()
    render(popover({ onClose }))

    fireEvent.keyDown(document, { key: 'Escape' })
    fireEvent.click(screen.getByRole('button', { name: 'general:close' }))

    expect(onClose).toHaveBeenCalledTimes(2)
  })

  it('leaves Escape to a drawer opened above it', () => {
    const onClose = vi.fn()
    render(popover({ onClose }))
    act(() => modals.open('upload-drawer'))

    fireEvent.keyDown(document, { key: 'Escape' })

    expect(onClose).not.toHaveBeenCalled()
  })

  it('closes through the latest onClose after a re-render', () => {
    const first = vi.fn()
    const latest = vi.fn()
    const { rerender } = render(popover({ onClose: first }))
    rerender(popover({ onClose: latest }))

    fireEvent.keyDown(document, { key: 'Escape' })

    expect(first).not.toHaveBeenCalled()
    expect(latest).toHaveBeenCalledOnce()
  })

  it('requests a server-rendered field once, even when effects run twice, and swaps it in', async () => {
    let resolve!: (value: { Field: unknown }) => void
    serverFunctions._internal_renderField.mockReturnValue(new Promise((done) => (resolve = done)))
    const richText = { ...textTarget, fieldType: 'richText' }
    render(<StrictMode>{popover({ target: richText })}</StrictMode>)
    expect(screen.getByTestId('shimmer')).toBeTruthy()

    await act(async () => resolve({ Field: <p>editor</p> }))

    expect(serverFunctions._internal_renderField).toHaveBeenCalledOnce()
    expect(serverFunctions._internal_renderField).toHaveBeenCalledWith(
      expect.objectContaining({ path: 'title', schemaPath: 'collection.pages.title' }),
    )
    expect(screen.getByText('editor')).toBeTruthy()
    expect(screen.queryByTestId('shimmer')).toBeNull()
  })
})
