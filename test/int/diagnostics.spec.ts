import type { DiagnoseSetupArgs } from '@digitalvantage/payload-visual-editor'

import { diagnoseSetup, needsAttention, summarizeRegions } from '@digitalvantage/payload-visual-editor'
import { describe, expect, it } from 'vitest'

const base: DiagnoseSetupArgs = {
  adminOrigin: 'http://admin.example.com',
  adminProtocolVersion: 1,
  adminSdkVersion: '1.2.0',
  handshake: { draft: true, protocolVersion: 1, sdkVersion: '1.2.0', status: 'connected' },
  hasDrafts: true,
  previewOrigin: 'http://site.example.com',
  regions: { inDocument: 3, total: 4 },
}

const statuses = (args: Partial<DiagnoseSetupArgs>) =>
  Object.fromEntries(diagnoseSetup({ ...base, ...args }).map((check) => [check.id, check.status]))

describe('diagnoseSetup', () => {
  it('passes a healthy setup without asking for attention', () => {
    const checks = diagnoseSetup(base)
    expect(statuses({})).toEqual({ connection: 'ok', regions: 'ok' })
    expect(checks.find((check) => check.id === 'regions')?.params).toEqual({ count: 3 })
    expect(needsAttention(checks)).toBe(false)
  })

  it('waits quietly while the handshake is pending', () => {
    const checks = diagnoseSetup({ ...base, handshake: { status: 'pending' } })
    expect(statuses({ handshake: { status: 'pending' } })).toEqual({ connection: 'pending' })
    expect(needsAttention(checks)).toBe(false)
  })

  it('names both origins when the page never answers', () => {
    const [check] = diagnoseSetup({ ...base, handshake: { status: 'timeout' } })
    expect(check).toEqual({
      id: 'connection',
      message: 'pluginVisualEditor:diagConnectionTimeout',
      params: { adminOrigin: 'http://admin.example.com', previewOrigin: 'http://site.example.com' },
      status: 'fail',
    })
  })

  it('fails a protocol mismatch and warns about differing package versions', () => {
    const connected = { draft: true, sdkVersion: '1.1.0', status: 'connected' } as const
    expect(statuses({ handshake: { ...connected, protocolVersion: 2 } }).versions).toBe('fail')
    const checks = diagnoseSetup({ ...base, handshake: { ...connected, protocolVersion: 1 } })
    expect(checks.find((check) => check.id === 'versions')).toMatchObject({
      params: { admin: '1.2.0', page: '1.1.0' },
      status: 'warn',
    })
  })

  it('checks draft mode only for documents with drafts', () => {
    const published = { draft: false, protocolVersion: 1, sdkVersion: '1.2.0', status: 'connected' } as const
    expect(statuses({ handshake: published }).draft).toBe('warn')
    expect(statuses({ handshake: published, hasDrafts: false }).draft).toBeUndefined()
    expect(statuses({ handshake: { ...published, draft: undefined } }).draft).toBe('info')
  })

  it('warns when the page marks nothing, or nothing of this document', () => {
    expect(statuses({ regions: null }).regions).toBe('info')
    expect(statuses({ regions: { inDocument: 0, total: 0 } }).regions).toBe('warn')
    expect(statuses({ regions: { inDocument: 0, total: 5 } }).regions).toBe('warn')
  })
})

describe('summarizeRegions', () => {
  const region = (scope: string) => ({ kind: 'field' as const, path: 'title', regionId: scope, scope })

  it('counts the regions scoped to the edited document', () => {
    const regions = [
      region('collection:pages;id:1'),
      region('collection:pages;id:2'),
      region('collection:pages'),
      region('global:header'),
      region('not a scope'),
    ]
    expect(summarizeRegions(regions, { collectionSlug: 'pages', id: 1 })).toEqual({ inDocument: 2, total: 5 })
    expect(summarizeRegions(regions, { globalSlug: 'header' })).toEqual({ inDocument: 1, total: 5 })
  })
})
