import type { PveRegion } from '@digitalvantage/payload-visual-editor-core'

import { parseScope } from '@digitalvantage/payload-visual-editor-core'

import type { PluginTranslationKey } from '../translations/index.js'

export type Handshake =
  | {
      /** `draft` from hello-ack; undefined when the page does not report it. */
      draft?: boolean
      /** The SDK can edit plain-text fields in place (hello-ack `inlineEdit`). */
      inlineEdit?: boolean
      /** Protocol version on the hello-ack envelope. */
      protocolVersion: number
      sdkVersion: string
      status: 'connected'
    }
  | { status: 'pending' }
  | { status: 'timeout' }

export type DiagnosticStatus = 'fail' | 'info' | 'ok' | 'pending' | 'warn'

export type DiagnosticCheck = {
  id: 'connection' | 'draft' | 'regions' | 'versions'
  message: PluginTranslationKey
  params?: Record<string, number | string>
  status: DiagnosticStatus
}

/** What the page reported in its last `regions` message; null before edit mode reports any. */
export type RegionSummary = { inDocument: number; total: number }

export type DiagnoseSetupArgs = {
  /** Origin the SDK's `serverURL` has to name: this admin's, as the browser sees it. */
  adminOrigin: string
  /** SDK version bundled with the admin (the packages ship in lockstep). */
  adminSdkVersion: string
  adminProtocolVersion: number
  handshake: Handshake
  /** Without drafts the published document is the one edited — no draft check. */
  hasDrafts: boolean
  previewOrigin: null | string
  regions: null | RegionSummary
}

type DocLike = { collectionSlug?: string; globalSlug?: string; id?: number | string }

/** How many of the page's regions belong to the document being edited. */
export const summarizeRegions = (regions: PveRegion[], doc: DocLike): RegionSummary => {
  const inDocument = regions.filter((region) => {
    const scope = parseScope(region.scope)
    if (!scope) {
      return false
    }
    if ('global' in scope) {
      return scope.global === doc.globalSlug
    }
    return (
      scope.collection === doc.collectionSlug &&
      (scope.id == null || doc.id == null || String(scope.id) === String(doc.id))
    )
  }).length
  return { inDocument, total: regions.length }
}

/**
 * Why the overlay might not show, check by check. The SDK ignores messages
 * from a wrong origin without a word (by design), so a wrong `serverURL` and a
 * page without the SDK look the same from here: a hello that is never acked.
 */
export const diagnoseSetup = ({
  adminOrigin,
  adminProtocolVersion,
  adminSdkVersion,
  handshake,
  hasDrafts,
  previewOrigin,
  regions,
}: DiagnoseSetupArgs): DiagnosticCheck[] => {
  if (handshake.status === 'pending') {
    return [{ id: 'connection', message: 'pluginVisualEditor:diagConnectionPending', status: 'pending' }]
  }
  if (handshake.status === 'timeout') {
    return [
      {
        id: 'connection',
        message: 'pluginVisualEditor:diagConnectionTimeout',
        params: { adminOrigin, previewOrigin: previewOrigin ?? '?' },
        status: 'fail',
      },
    ]
  }

  const checks: DiagnosticCheck[] = [
    {
      id: 'connection',
      message: 'pluginVisualEditor:diagConnectionOk',
      params: { version: handshake.sdkVersion },
      status: 'ok',
    },
  ]

  if (handshake.protocolVersion !== adminProtocolVersion) {
    checks.push({
      id: 'versions',
      message: 'pluginVisualEditor:diagProtocolMismatch',
      params: { admin: adminSdkVersion, page: handshake.sdkVersion },
      status: 'fail',
    })
  } else if (handshake.sdkVersion !== adminSdkVersion) {
    checks.push({
      id: 'versions',
      message: 'pluginVisualEditor:diagVersionMismatch',
      params: { admin: adminSdkVersion, page: handshake.sdkVersion },
      status: 'warn',
    })
  }

  if (hasDrafts) {
    if (handshake.draft === false) {
      checks.push({ id: 'draft', message: 'pluginVisualEditor:diagDraftOff', status: 'warn' })
    } else if (handshake.draft === undefined) {
      checks.push({ id: 'draft', message: 'pluginVisualEditor:diagDraftUnknown', status: 'info' })
    }
  }

  if (!regions) {
    checks.push({ id: 'regions', message: 'pluginVisualEditor:diagRegionsUnknown', status: 'info' })
  } else if (regions.total === 0) {
    checks.push({ id: 'regions', message: 'pluginVisualEditor:diagRegionsNone', status: 'warn' })
  } else if (regions.inDocument === 0) {
    checks.push({
      id: 'regions',
      message: 'pluginVisualEditor:diagRegionsOtherDoc',
      params: { count: regions.total },
      status: 'warn',
    })
  } else {
    checks.push({
      id: 'regions',
      message: 'pluginVisualEditor:diagRegionsOk',
      params: { count: regions.inDocument },
      status: 'ok',
    })
  }

  return checks
}

/** The toolbar offers the panel only when something needs the editor's attention. */
export const needsAttention = (checks: DiagnosticCheck[]): boolean =>
  checks.some((check) => check.status === 'fail' || check.status === 'warn')
