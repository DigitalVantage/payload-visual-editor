// @vitest-environment jsdom
/**
 * The admin side of in-place editing: when it asks the page to edit a field,
 * which `inline-edit-end` answers it accepts, and how a commit reaches form
 * state.
 */
import type { PvePermissionSummary, PveRegion } from '@digitalvantage/payload-visual-editor-core'

import { cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { InlineEditOptions } from '../../../packages/plugin/dist/components/VisualEditorController/useInlineEdit.js'

import { useInlineEdit } from '../../../packages/plugin/dist/components/VisualEditorController/useInlineEdit.js'
import { form } from './payload-internals.mock.js'

vi.mock('../../../packages/plugin/dist/internal/payload-internals.js', () => import('./payload-internals.mock.js'))

const schemaFields = [
  { name: 'title', type: 'text' },
  { name: 'summary', type: 'textarea' },
  { name: 'count', type: 'number' },
  {
    name: 'layout',
    type: 'blocks',
    blocks: [{ slug: 'hero', fields: [{ name: 'heading', type: 'text' }] }],
  },
] as InlineEditOptions['schemaFields']

const formState = (rowIds = ['a', 'b']) => ({
  count: { value: 3 },
  layout: { rows: rowIds.map((id) => ({ blockType: 'hero', id })) },
  ...Object.fromEntries(rowIds.map((id, index) => [`layout.${index}.heading`, { value: `Heading ${id}` }])),
  summary: { value: 'One\nTwo' },
  title: { value: 'Hello' },
})

const allowAll: PvePermissionSummary = { canPublish: true, canSave: true, fields: {} }

const region = (path: string, scope = 'collection:pages;id:1'): PveRegion =>
  ({ kind: 'field', path, regionId: `r-${path}`, scope }) as PveRegion

const select = (path: string) => ({
  path,
  point: { x: 1, y: 2 },
  regionId: `r-${path}`,
  scope: 'collection:pages;id:1',
})

const send = vi.fn()

const options = (overrides: Partial<InlineEditOptions> = {}): InlineEditOptions => ({
  blocksMap: {},
  getDoc: () => ({ collection: 'pages', id: '1' }),
  getPermissions: () => allowAll,
  getRegion: (regionId) => region(regionId.slice(2)),
  isEnabled: () => true,
  schemaFields,
  send,
  ...overrides,
})

const setup = (overrides: Partial<InlineEditOptions> = {}) =>
  renderHook(() => useInlineEdit(options(overrides))).result.current

beforeEach(() => {
  form.getFields.mockReturnValue(formState())
})

afterEach(() => {
  form.disabled = false
  cleanup()
  vi.clearAllMocks()
})

describe('useInlineEdit', () => {
  it('asks the page to edit a text field in a single line and a textarea in several', () => {
    const inline = setup()

    expect(inline.start(select('title'))).toBe(true)
    expect(send).toHaveBeenLastCalledWith('inline-edit', {
      multiline: false,
      path: 'title',
      point: { x: 1, y: 2 },
      regionId: 'r-title',
      value: 'Hello',
    })
    expect(inline.start(select('summary'))).toBe(true)
    expect(send).toHaveBeenLastCalledWith(
      'inline-edit',
      expect.objectContaining({ multiline: true, value: 'One\nTwo' }),
    )
  })

  it('leaves the field to the popover when disabled, not a text field, or not updatable', () => {
    expect(setup({ isEnabled: () => false }).start(select('title'))).toBe(false)
    expect(setup().start(select('count'))).toBe(false)
    expect(setup({ getPermissions: () => ({ ...allowAll, canSave: false }) }).start(select('title'))).toBe(false)
    expect(
      setup({ getPermissions: () => ({ ...allowAll, fields: { title: { update: false } } }) }).start(select('title')),
    ).toBe(false)
    // Block fields are keyed by block slug in the permission summary
    expect(
      setup({ getPermissions: () => ({ ...allowAll, fields: { 'layout.hero.heading': { update: false } } }) }).start(
        select('layout.1.heading'),
      ),
    ).toBe(false)
    expect(send).not.toHaveBeenCalled()
  })

  it('leaves a read-only document form to the popover, and drops a commit once the form turned read-only', () => {
    form.disabled = true
    expect(setup().start(select('title'))).toBe(false)
    expect(send).not.toHaveBeenCalled()

    form.disabled = false
    const { rerender, result } = renderHook(() => useInlineEdit(options()))
    expect(result.current.start(select('title'))).toBe(true)
    // Another user took the document over while the text was being typed
    form.disabled = true
    rerender()
    result.current.end({ outcome: 'commit', path: 'title', regionId: 'r-title', value: 'x' })
    expect(form.dispatchFields).not.toHaveBeenCalled()
  })

  it('refuses a select whose region is not that field of the edited document', () => {
    expect(setup({ getRegion: () => undefined }).start(select('title'))).toBe(false)
    expect(setup({ getRegion: () => region('summary') }).start(select('title'))).toBe(false)
    // A field of another document (a related doc, a global the page also renders)
    expect(setup({ getRegion: () => region('title', 'collection:pages;id:2') }).start(select('title'))).toBe(false)
    expect(setup({ getRegion: () => region('title', 'global:header') }).start(select('title'))).toBe(false)
    expect(send).not.toHaveBeenCalled()
  })

  it('applies a commit through form state and marks the document modified', () => {
    const inline = setup()
    inline.start(select('title'))

    expect(inline.end({ outcome: 'commit', path: 'title', regionId: 'r-title', value: 'Hi there' })).toBe(null)

    expect(form.dispatchFields).toHaveBeenCalledExactlyOnceWith({ path: 'title', type: 'UPDATE', value: 'Hi there' })
    expect(form.setModified).toHaveBeenCalledWith(true)
  })

  it('keeps line breaks for a textarea and flattens them for a text field', () => {
    const inline = setup()
    inline.start(select('summary'))
    inline.end({ outcome: 'commit', path: 'summary', regionId: 'r-summary', value: 'A\nB' })
    inline.start(select('title'))
    inline.end({ outcome: 'commit', path: 'title', regionId: 'r-title', value: 'A\r\nB' })

    expect(form.dispatchFields.mock.calls).toEqual([
      [{ path: 'summary', type: 'UPDATE', value: 'A\nB' }],
      [{ path: 'title', type: 'UPDATE', value: 'A B' }],
    ])
  })

  it('takes a value only for the field it asked the page to edit', () => {
    const inline = setup()
    // Nothing asked yet
    inline.end({ outcome: 'commit', path: 'title', regionId: 'r-title', value: 'x' })
    inline.start(select('title'))
    inline.end({ outcome: 'commit', path: 'summary', regionId: 'r-title', value: 'x' })
    inline.end({ outcome: 'commit', path: 'title', regionId: 'r-summary', value: 'x' })
    expect(form.dispatchFields).not.toHaveBeenCalled()

    // The edit is still waiting for its own answer, which is taken once
    inline.end({ outcome: 'commit', path: 'title', regionId: 'r-title', value: 'y' })
    inline.end({ outcome: 'commit', path: 'title', regionId: 'r-title', value: 'z' })
    expect(form.dispatchFields).toHaveBeenCalledExactlyOnceWith({ path: 'title', type: 'UPDATE', value: 'y' })
  })

  it('hands the select back when the page cannot edit in place, and does nothing on cancel', () => {
    const inline = setup()
    inline.start(select('title'))
    expect(inline.end({ outcome: 'unsupported', path: 'title', regionId: 'r-title' })).toEqual(select('title'))

    inline.start(select('title'))
    expect(inline.end({ outcome: 'cancel', path: 'title', regionId: 'r-title' })).toBe(null)
    expect(form.dispatchFields).not.toHaveBeenCalled()
    expect(form.setModified).not.toHaveBeenCalled()
  })

  it('still takes the text but hands back no select once the fallback is dropped', () => {
    const inline = setup()
    inline.start(select('title'))
    inline.dropFallback()
    expect(inline.end({ outcome: 'unsupported', path: 'title', regionId: 'r-title' })).toBe(null)

    inline.start(select('title'))
    inline.dropFallback()
    inline.end({ outcome: 'commit', path: 'title', regionId: 'r-title', value: 'Kept' })
    expect(form.dispatchFields).toHaveBeenCalledExactlyOnceWith({ path: 'title', type: 'UPDATE', value: 'Kept' })
  })

  it('hands back the select with the path the field has after the rows moved, and none once the row is gone', () => {
    const inline = setup()
    inline.start(select('layout.1.heading'))
    form.getFields.mockReturnValue(formState(['b', 'a']))
    // The clicked point marked the row's old place: the popover must not anchor there
    expect(inline.end({ outcome: 'unsupported', path: 'layout.1.heading', regionId: 'r-layout.1.heading' })).toEqual({
      path: 'layout.0.heading',
      regionId: 'r-layout.1.heading',
      scope: 'collection:pages;id:1',
    })

    form.getFields.mockReturnValue(formState())
    expect(inline.start(select('layout.1.heading'))).toBe(true)
    form.getFields.mockReturnValue(formState(['a']))
    expect(inline.end({ outcome: 'unsupported', path: 'layout.1.heading', regionId: 'r-layout.1.heading' })).toBe(null)
  })

  it('forgets the waiting edit on reset', () => {
    const inline = setup()
    inline.start(select('title'))
    inline.reset()
    inline.end({ outcome: 'commit', path: 'title', regionId: 'r-title', value: 'x' })
    expect(form.dispatchFields).not.toHaveBeenCalled()
  })

  it('commits to the row it started on after the rows moved, and drops the text when the row is gone', () => {
    const inline = setup()
    inline.start(select('layout.1.heading'))
    form.getFields.mockReturnValue(formState(['b', 'a']))
    inline.end({ outcome: 'commit', path: 'layout.1.heading', regionId: 'r-layout.1.heading', value: 'New' })
    expect(form.dispatchFields).toHaveBeenLastCalledWith({ path: 'layout.0.heading', type: 'UPDATE', value: 'New' })

    form.getFields.mockReturnValue(formState())
    expect(inline.start(select('layout.1.heading'))).toBe(true)
    form.getFields.mockReturnValue(formState(['a']))
    inline.end({ outcome: 'commit', path: 'layout.1.heading', regionId: 'r-layout.1.heading', value: 'Lost' })
    expect(form.dispatchFields).toHaveBeenCalledTimes(1)
  })
})
