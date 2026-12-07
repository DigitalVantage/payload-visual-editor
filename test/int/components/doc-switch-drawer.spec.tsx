// @vitest-environment jsdom
/**
 * Doc-switch drawers on their close and race paths: closing reports once, a
 * failed load closes, a load that resolves after unmount stays silent; a
 * request for another document mounts a fresh drawer.
 */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  CollectionDocDrawer,
  DocSwitchDrawer,
  GlobalDocDrawer,
} from '../../../packages/plugin/dist/components/DocSwitchDrawer/index.js'
import { documentDrawer, modals, serverFunctions } from './payload-internals.mock.js'

vi.mock('../../../packages/plugin/dist/internal/payload-internals.js', () => import('./payload-internals.mock.js'))

const deferred = <T,>() => {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => {
    resolve = done
  })
  return { promise, resolve }
}

afterEach(() => {
  cleanup()
  modals.reset()
  documentDrawer.isDrawerOpen = false
  vi.clearAllMocks()
})

describe('CollectionDocDrawer', () => {
  it('opens on mount and reports the close only after it was open', () => {
    const onClose = vi.fn()
    const { rerender } = render(<CollectionDocDrawer collectionSlug="pages" id="1" onClose={onClose} />)
    expect(documentDrawer.openDrawer).toHaveBeenCalledOnce()
    expect(onClose).not.toHaveBeenCalled()

    documentDrawer.isDrawerOpen = true
    rerender(<CollectionDocDrawer collectionSlug="pages" id="1" onClose={onClose} />)
    documentDrawer.isDrawerOpen = false
    rerender(<CollectionDocDrawer collectionSlug="pages" id="1" onClose={onClose} />)

    expect(onClose).toHaveBeenCalledOnce()
  })
})

describe('GlobalDocDrawer', () => {
  it('renders the document once the server function answers', async () => {
    serverFunctions.renderDocument.mockResolvedValue({ Document: <p>header document</p> })
    render(<GlobalDocDrawer globalSlug="header" onClose={vi.fn()} />)

    expect(await screen.findByText('header document')).toBeTruthy()
    expect(serverFunctions.renderDocument).toHaveBeenCalledWith(
      expect.objectContaining({ collectionSlug: 'header', paramsOverride: { segments: ['globals', 'header'] } }),
    )
  })

  it('closes through the latest onClose when the document fails to load', async () => {
    const load = deferred<{ Document?: unknown }>()
    serverFunctions.renderDocument.mockReturnValue(load.promise)
    const first = vi.fn()
    const latest = vi.fn()
    const { rerender } = render(<GlobalDocDrawer globalSlug="header" onClose={first} />)
    rerender(<GlobalDocDrawer globalSlug="header" onClose={latest} />)

    await act(async () => load.resolve({}))

    expect(first).not.toHaveBeenCalled()
    expect(latest).toHaveBeenCalledOnce()
  })

  it('ignores a load that resolves after the drawer unmounted', async () => {
    const load = deferred<{ Document?: unknown }>()
    serverFunctions.renderDocument.mockReturnValue(load.promise)
    const onClose = vi.fn()
    const { unmount } = render(<GlobalDocDrawer globalSlug="header" onClose={onClose} />)
    unmount()

    await act(async () => load.resolve({}))

    expect(onClose).not.toHaveBeenCalled()
  })

  it('reports a close through its own close button and through Escape', async () => {
    serverFunctions.renderDocument.mockResolvedValue({ Document: <p>header document</p> })
    const onClose = vi.fn()
    const { unmount } = render(<GlobalDocDrawer globalSlug="header" onClose={onClose} />)
    await screen.findByText('header document')
    fireEvent.click(screen.getByRole('button', { name: 'general:close' }))
    expect(onClose).toHaveBeenCalledOnce()
    unmount()

    const onEscape = vi.fn()
    render(<GlobalDocDrawer globalSlug="header" onClose={onEscape} />)
    await screen.findByText('header document')
    act(() => modals.reset())
    expect(onEscape).toHaveBeenCalledOnce()
  })
})

describe('DocSwitchDrawer', () => {
  it('mounts a fresh collection drawer for each document the page asks for', () => {
    const onClose = vi.fn()
    const { rerender } = render(<DocSwitchDrawer onClose={onClose} scope={{ collection: 'pages', id: '1' }} />)
    rerender(<DocSwitchDrawer onClose={onClose} scope={{ collection: 'pages', id: '1' }} />)
    expect(documentDrawer.openDrawer).toHaveBeenCalledOnce()

    rerender(<DocSwitchDrawer onClose={onClose} scope={{ collection: 'pages', id: '2' }} />)
    expect(documentDrawer.openDrawer).toHaveBeenCalledTimes(2)
  })

  it('mounts a fresh global drawer for each global: the previous document does not linger while the next loads', async () => {
    const footer = deferred<{ Document?: unknown }>()
    serverFunctions.renderDocument
      .mockResolvedValueOnce({ Document: <p>header document</p> })
      .mockReturnValueOnce(footer.promise)
    const onClose = vi.fn()
    const { rerender } = render(<DocSwitchDrawer onClose={onClose} scope={{ global: 'header' }} />)
    expect(await screen.findByText('header document')).toBeTruthy()

    rerender(<DocSwitchDrawer onClose={onClose} scope={{ global: 'footer' }} />)
    expect(screen.queryByText('header document')).toBeNull()

    await act(async () => footer.resolve({ Document: <p>footer document</p> }))
    expect(screen.getByText('footer document')).toBeTruthy()
  })
})
