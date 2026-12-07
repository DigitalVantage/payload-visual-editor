import type { PopoverTarget } from '@digitalvantage/payload-visual-editor'
import type { FormState } from 'payload'

import { describe, expect, it } from 'vitest'

import {
  blockTypeAt,
  inlineEditAvailable,
  resolveInlineEdit,
  resolvePathByRowIds,
  rowIdsOnPath,
} from '../../packages/plugin/dist/utils/inlineEdit.js'

const target = (field: Record<string, unknown>, overrides: Partial<PopoverTarget> = {}): PopoverTarget => ({
  fields: [field as PopoverTarget['fields'][number]],
  fieldSchemaPath: String(field.name),
  fieldType: String(field.type),
  kind: 'field',
  parentPath: '',
  parentSchemaPath: '',
  path: String(field.name),
  ...overrides,
})

const title = { name: 'title', type: 'text' }

describe('resolveInlineEdit', () => {
  it('edits text in a single line and textarea in several', () => {
    expect(resolveInlineEdit(target(title), { value: 'Hi' })).toEqual({ multiline: false, value: 'Hi' })
    expect(resolveInlineEdit(target({ name: 'summary', type: 'textarea' }), { value: 'A\nB' })).toEqual({
      multiline: true,
      value: 'A\nB',
    })
  })

  it('leaves every other field type and rows to the popover', () => {
    expect(resolveInlineEdit(target({ name: 'n', type: 'number' }), { value: 'x' })).toBe(null)
    expect(resolveInlineEdit(target(title, { kind: 'row' }), { value: 'x' })).toBe(null)
  })

  it('refuses hasMany, read-only and disabled fields', () => {
    for (const field of [
      { ...title, hasMany: true },
      { ...title, admin: { readOnly: true } },
      { ...title, admin: { disabled: true } },
      { ...title, admin: { hidden: true } },
    ]) {
      expect(resolveInlineEdit(target(field), { value: 'x' })).toBe(null)
    }
  })

  it('refuses a custom Field component and a value that is not a string', () => {
    expect(resolveInlineEdit(target(title), { customComponents: { Field: {} }, value: 'x' })).toBe(null)
    expect(resolveInlineEdit(target(title), { value: undefined })).toBe(null)
    expect(resolveInlineEdit(target(title), undefined)).toBe(null)
  })

  it('refuses a field its admin condition hides', () => {
    expect(resolveInlineEdit(target(title), { passesCondition: false, value: 'x' })).toBe(null)
  })
})

const fields = {
  layout: {
    rows: [
      { blockType: 'hero', id: 'a' },
      { blockType: 'cards', id: 'b' },
    ],
  },
  'layout.1.items': { rows: [{ id: 'x' }, { id: 'y' }] },
} as unknown as FormState

describe('row ids along a path', () => {
  it('reads the block slug of a row', () => {
    expect(blockTypeAt(fields, 'layout.1')).toBe('cards')
    expect(blockTypeAt(fields, 'layout.5')).toBeUndefined()
  })

  it('collects the ids of every row on the path', () => {
    expect(rowIdsOnPath(fields, 'title')).toEqual([])
    expect(rowIdsOnPath(fields, 'layout.1.items.0.text')).toEqual(['b', 'x'])
    expect(rowIdsOnPath(fields, 'layout.3.heading')).toBe(null)
  })

  it('finds the path again after rows moved, and nothing once a row is gone', () => {
    const moved = {
      layout: { rows: [{ id: 'b' }, { id: 'a' }] },
      'layout.0.items': { rows: [{ id: 'y' }, { id: 'x' }] },
    } as unknown as FormState
    expect(resolvePathByRowIds(moved, 'layout.1.items.0.text', ['b', 'x'])).toBe('layout.0.items.1.text')
    expect(resolvePathByRowIds(moved, 'title', [])).toBe('title')
    expect(resolvePathByRowIds(moved, 'layout.1.heading', ['c'])).toBe(null)
  })
})

describe('inlineEditAvailable', () => {
  const connected = { inlineEdit: true, protocolVersion: 1, sdkVersion: '1.2.0', status: 'connected' } as const

  it('is on when the option allows it, outside a drawer, with an SDK that edits in place', () => {
    expect(inlineEditAvailable({ handshake: connected, inDrawer: false, option: true })).toBe(true)
  })

  it('is off with the option off, in a drawer, without a handshake, or with an older SDK', () => {
    expect(inlineEditAvailable({ handshake: connected, inDrawer: false, option: false })).toBe(false)
    expect(inlineEditAvailable({ handshake: connected, inDrawer: true, option: true })).toBe(false)
    expect(inlineEditAvailable({ handshake: { status: 'pending' }, inDrawer: false, option: true })).toBe(false)
    expect(inlineEditAvailable({ handshake: { status: 'timeout' }, inDrawer: false, option: true })).toBe(false)
    const olderSdk = { protocolVersion: 1, sdkVersion: '1.1.0', status: 'connected' } as const
    expect(inlineEditAvailable({ handshake: olderSdk, inDrawer: false, option: true })).toBe(false)
  })
})
