// @vitest-environment jsdom
/**
 * The controller's block-op handler on its cancel and race paths: a dismissed
 * picker or remove confirmation, a second add or remove while the first still
 * waits, a remove cancelled or confirmed after the rows moved.
 */
import type { PveOp } from '@digitalvantage/payload-visual-editor-core'

import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { BlockOpHandlerOptions } from '../../../packages/plugin/dist/components/VisualEditorController/useBlockOpHandler.js'

import { useBlockOpHandler } from '../../../packages/plugin/dist/components/VisualEditorController/useBlockOpHandler.js'
import { form, i18n, modals, toast } from './payload-internals.mock.js'

vi.mock('../../../packages/plugin/dist/internal/payload-internals.js', () => import('./payload-internals.mock.js'))

const schemaFields = [
  {
    name: 'layout',
    type: 'blocks',
    blocks: [
      { slug: 'hero', fields: [{ name: 'heading', type: 'text' }], labels: { singular: { en: 'Hero', pl: 'Baner' } } },
    ],
  },
] as BlockOpHandlerOptions['schemaFields']

const rows = (...ids: string[]) => ({ layout: { rows: ids.map((id) => ({ blockType: 'hero', id })) } })

const op = (overrides: Partial<PveOp>): PveOp => ({
  containerPath: 'layout',
  op: 'add',
  opId: 'op-1',
  scope: 'collection:pages:1',
  ...overrides,
})

let handleOp: (op: PveOp) => void
const sendAck = vi.fn()
const history = { recordInsert: vi.fn(), recordMove: vi.fn(), recordRemove: vi.fn() }

const Harness = ({ canSave = true }: { canSave?: boolean }) => {
  const handler = useBlockOpHandler({
    blocksMap: {},
    canSave,
    enabledOps: { add: true, duplicate: true, move: true, remove: true },
    history,
    schemaFields,
    sendAck,
  })
  handleOp = handler.handleOp
  return handler.dialogs
}

const send = (message: PveOp) => act(() => handleOp(message))

beforeEach(() => {
  form.getFields.mockReturnValue(rows('a', 'b'))
})

afterEach(() => {
  cleanup()
  modals.reset()
  vi.clearAllMocks()
})

describe('useBlockOpHandler', () => {
  it('acks a dismissed block picker as cancelled', () => {
    render(<Harness />)
    send(op({ rowIndex: 1 }))
    expect(screen.getByText('pick hero')).toBeTruthy()

    act(() => modals.close(modals.openSlugs().at(-1)!))

    expect(sendAck).toHaveBeenCalledExactlyOnceWith({ error: 'cancelled', ok: false, opId: 'op-1' })
    expect(form.addFieldRow).not.toHaveBeenCalled()
    expect(toast.error).not.toHaveBeenCalled()
  })

  it('cancels the waiting add when a second add arrives, then completes the second', () => {
    render(<Harness />)
    send(op({ opId: 'first', rowIndex: 0 }))
    send(op({ opId: 'second', rowIndex: 2 }))
    expect(sendAck).toHaveBeenCalledExactlyOnceWith({ error: 'cancelled', ok: false, opId: 'first' })

    fireEvent.click(screen.getByText('pick hero'))

    expect(form.addFieldRow).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ blockType: 'hero', path: 'layout', rowIndex: 2 }),
    )
    expect(sendAck).toHaveBeenLastCalledWith({ error: undefined, ok: true, opId: 'second' })
    expect(sendAck).toHaveBeenCalledTimes(2)
  })

  it('does not ack a picked block a second time when the drawer closes', () => {
    render(<Harness />)
    send(op({ rowIndex: 0 }))
    fireEvent.click(screen.getByText('pick hero'))

    expect(screen.queryByText('pick hero')).toBeNull()
    expect(sendAck).toHaveBeenCalledExactlyOnceWith({ error: undefined, ok: true, opId: 'op-1' })
  })

  it('acks a remove confirmation dismissed with Escape as cancelled', () => {
    render(<Harness />)
    send(op({ op: 'remove', opId: 'rm', rowId: 'b', rowIndex: 1 }))
    expect(screen.getByText('confirm')).toBeTruthy()

    // Escape closes the latest modal without calling onCancel
    act(() => modals.close(modals.openSlugs().at(-1)!))

    expect(form.removeFieldRow).not.toHaveBeenCalled()
    expect(sendAck).toHaveBeenCalledExactlyOnceWith({ error: 'cancelled', ok: false, opId: 'rm' })
    expect(toast.error).not.toHaveBeenCalled()
  })

  it('names the block to remove by its label in the admin language', () => {
    i18n.language = 'pl'
    try {
      render(<Harness />)
      send(op({ op: 'remove', opId: 'rm', rowId: 'b', rowIndex: 1 }))
      expect(screen.getByText('pluginVisualEditor:removeBlockConfirm {"label":"Baner"}')).toBeTruthy()
    } finally {
      i18n.language = 'en'
    }
  })

  it('cancels the waiting remove when a second remove arrives, then confirms the second', () => {
    render(<Harness />)
    send(op({ op: 'remove', opId: 'first', rowId: 'a', rowIndex: 0 }))
    send(op({ op: 'remove', opId: 'second', rowId: 'b', rowIndex: 1 }))
    expect(sendAck).toHaveBeenCalledExactlyOnceWith({ error: 'cancelled', ok: false, opId: 'first' })

    fireEvent.click(screen.getByText('confirm'))

    expect(form.removeFieldRow).toHaveBeenCalledExactlyOnceWith({ path: 'layout', rowIndex: 1 })
    expect(sendAck).toHaveBeenLastCalledWith({ error: undefined, ok: true, opId: 'second' })
    expect(sendAck).toHaveBeenCalledTimes(2)
  })

  it('acks a cancelled remove without touching the form', () => {
    render(<Harness />)
    send(op({ op: 'remove', opId: 'rm', rowId: 'b', rowIndex: 1 }))
    fireEvent.click(screen.getByText('cancel'))

    expect(form.removeFieldRow).not.toHaveBeenCalled()
    expect(sendAck).toHaveBeenCalledExactlyOnceWith({ error: 'cancelled', ok: false, opId: 'rm' })
  })

  it('removes the row by id when the rows moved while the confirmation was open', () => {
    render(<Harness />)
    send(op({ op: 'remove', opId: 'rm', rowId: 'b', rowIndex: 1 }))
    form.getFields.mockReturnValue(rows('b', 'a'))
    fireEvent.click(screen.getByText('confirm'))

    expect(form.removeFieldRow).toHaveBeenCalledExactlyOnceWith({ path: 'layout', rowIndex: 0 })
    expect(sendAck).toHaveBeenCalledExactlyOnceWith({ error: undefined, ok: true, opId: 'rm' })
  })

  it('fails a confirmed remove whose row is gone, with a toast', () => {
    render(<Harness />)
    send(op({ op: 'remove', opId: 'rm', rowId: 'b', rowIndex: 1 }))
    form.getFields.mockReturnValue(rows('a'))
    fireEvent.click(screen.getByText('confirm'))

    expect(form.removeFieldRow).not.toHaveBeenCalled()
    expect(sendAck).toHaveBeenCalledExactlyOnceWith({ error: 'unknown-row', ok: false, opId: 'rm' })
    expect(toast.error).toHaveBeenCalledOnce()
  })

  it('refuses every op without save permission', () => {
    render(<Harness canSave={false} />)
    send(op({ rowIndex: 0 }))

    expect(screen.queryByText('pick hero')).toBeNull()
    expect(sendAck).toHaveBeenCalledExactlyOnceWith({ error: 'not-allowed', ok: false, opId: 'op-1' })
  })
})
