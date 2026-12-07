/**
 * Contract test for the permission summary against a real Payload instance.
 * `permissions.spec.ts` feeds hand-written summaries; here Payload computes
 * the document permissions the way the edit view does (`docAccessOperation`
 * on in-memory SQLite) for a user denied field-level access, the plugin
 * flattens them with `buildPermissionSummary`, and the SDK's `canUpdatePath`
 * must reach the same verdict for form-state data paths.
 */
import type { PvePermissionSummary } from '@digitalvantage/payload-visual-editor-core'
import type { Access, CollectionConfig, FieldAccess, Payload, SanitizedDocumentPermissions } from 'payload'

import { buildPermissionSummary } from '@digitalvantage/payload-visual-editor'
import { canUpdatePath } from '@digitalvantage/payload-visual-editor-core'
import { sqliteAdapter } from '@payloadcms/db-sqlite'
import { buildConfig, createLocalReq, docAccessOperation, getPayload } from 'payload'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

type User = { id: number | string; role: 'admin' | 'editor' }

const adminsOnly: FieldAccess = ({ req }) => (req.user as null | User)?.role === 'admin'
const signedIn: Access = ({ req }) => Boolean(req.user)

const pages: CollectionConfig = {
  slug: 'pages',
  access: { create: signedIn, read: signedIn, update: signedIn },
  fields: [
    { name: 'title', type: 'text', access: { update: adminsOnly } },
    { name: 'subtitle', type: 'text' },
    {
      name: 'links',
      type: 'array',
      fields: [
        { name: 'label', type: 'text' },
        { name: 'url', type: 'text', access: { update: adminsOnly } },
      ],
    },
    {
      name: 'layout',
      type: 'blocks',
      blocks: [
        {
          slug: 'hero',
          fields: [
            { name: 'heading', type: 'text', access: { update: adminsOnly } },
            { name: 'subheading', type: 'text' },
          ],
        },
        {
          slug: 'section',
          fields: [
            {
              name: 'columns',
              type: 'array',
              fields: [
                {
                  name: 'content',
                  type: 'blocks',
                  blocks: [{ slug: 'cta', fields: [{ name: 'label', type: 'text', access: { update: adminsOnly } }] }],
                },
              ],
            },
          ],
        },
      ],
    },
    {
      name: 'settings',
      type: 'group',
      fields: [
        { name: 'visible', type: 'checkbox' },
        { name: 'hidden', type: 'checkbox', access: { update: adminsOnly } },
      ],
    },
    {
      type: 'tabs',
      tabs: [
        { name: 'meta', fields: [{ name: 'description', type: 'text', access: { update: adminsOnly } }] },
        { fields: [{ name: 'note', type: 'text', access: { update: adminsOnly } }], label: 'Notes' },
      ],
    },
    { name: 'locked', type: 'group', access: { update: adminsOnly }, fields: [{ name: 'code', type: 'text' }] },
  ],
}

const users: CollectionConfig = {
  slug: 'users',
  auth: true,
  fields: [{ name: 'role', type: 'select', defaultValue: 'editor', options: ['admin', 'editor'], required: true }],
}

// Row block types, as the SDK reads them from `data-pve-block-type`
const blockTypes = new Map([
  ['layout.0', 'hero'],
  ['layout.1', 'section'],
  ['layout.1.columns.0.content.0', 'cta'],
])
const getBlockType = (rowPath: string) => blockTypes.get(rowPath)

let payload: Payload
let pageId: number | string

const summaryFor = async (role: User['role']): Promise<PvePermissionSummary> => {
  const user = await payload.create({
    collection: 'users',
    data: { email: `${role}@example.com`, password: 'test', role },
  })
  const req = await createLocalReq({ user: { ...user, collection: 'users' } }, payload)
  const docPermissions = (await docAccessOperation({
    id: pageId,
    collection: { config: payload.collections.pages.config },
    data: { _status: 'draft' },
    req,
  })) as SanitizedDocumentPermissions
  return buildPermissionSummary({
    canPublish: false,
    canSave: Boolean(docPermissions.update),
    docPermissions,
  })
}

beforeAll(async () => {
  const config = await buildConfig({
    collections: [pages, users],
    db: sqliteAdapter({ client: { url: ':memory:' }, push: true }),
    logger: { options: { level: 'error' } },
    secret: 'permissions-contract',
    telemetry: false,
    typescript: { autoGenerate: false },
  })
  payload = await getPayload({ config, key: 'permissions-contract' })
  const page = await payload.create({ collection: 'pages', data: { title: 'Contract' } })
  pageId = page.id
}, 60_000)

afterAll(async () => {
  await payload?.destroy()
})

describe('buildPermissionSummary with permissions computed by Payload', () => {
  const restrictedPaths = [
    'title',
    'links.0.url',
    'layout.0.heading',
    'layout.1.columns.0.content.0.label',
    'settings.hidden',
    'meta.description',
    'note',
    'locked.code',
  ]
  const openPaths = ['subtitle', 'links.0.label', 'layout.0.subheading', 'settings.visible', 'layout.0', 'links.0']

  it('denies the fields an editor may not update, and only those', async () => {
    const summary = await summaryFor('editor')
    expect(summary.canSave).toBe(true)
    for (const path of restrictedPaths) {
      expect(canUpdatePath(path, summary, getBlockType), path).toBe(false)
    }
    for (const path of openPaths) {
      expect(canUpdatePath(path, summary, getBlockType), path).toBe(true)
    }
  })

  it('allows every field for an admin', async () => {
    const summary = await summaryFor('admin')
    for (const path of [...restrictedPaths, ...openPaths]) {
      expect(canUpdatePath(path, summary, getBlockType), path).toBe(true)
    }
  })
})
