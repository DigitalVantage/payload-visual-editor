import type { FieldSchemaLike } from '@digitalvantage/payload-visual-editor'

import { collectAdminLabels, collectBlockLabels, resolveLabel } from '@digitalvantage/payload-visual-editor'
import { describe, expect, it } from 'vitest'

const heroBlock = { slug: 'hero', fields: [{ name: 'heading', type: 'text' }], labels: { singular: 'Hero section' } }
const ctaBlock = { slug: 'cta', fields: [{ name: 'label', type: 'text' }], labels: { singular: 'Call to action' } }

describe('collectBlockLabels', () => {
  it('collects singular labels from inline blocks, nested ones included', () => {
    const fields: FieldSchemaLike[] = [
      {
        name: 'layout',
        type: 'blocks',
        blocks: [{ slug: 'section', fields: [{ name: 'content', type: 'blocks', blocks: [ctaBlock] }] }, heroBlock],
      },
    ]
    expect(collectBlockLabels(fields)).toEqual({ cta: 'Call to action', hero: 'Hero section', section: 'section' })
  })

  it('resolves block references through blocksMap', () => {
    const fields: FieldSchemaLike[] = [{ name: 'layout', type: 'blocks', blocks: [], blockReferences: ['hero', 'cta'] }]
    expect(collectBlockLabels(fields, { cta: ctaBlock, hero: heroBlock })).toEqual({
      cta: 'Call to action',
      hero: 'Hero section',
    })
  })

  it('terminates on a block that references itself', () => {
    const section = {
      slug: 'section',
      fields: [{ name: 'children', type: 'blocks', blocks: [], blockReferences: ['section'] }],
      labels: { singular: 'Section' },
    }
    const fields: FieldSchemaLike[] = [{ name: 'layout', type: 'blocks', blocks: [], blockReferences: ['section'] }]
    expect(collectBlockLabels(fields, { section })).toEqual({ section: 'Section' })
  })
})

describe('resolveLabel', () => {
  const pl = { fallbackLanguage: 'en', language: 'pl' }

  it('takes a string as is and a label per language in the admin language, else its fallback, else any', () => {
    expect(resolveLabel('Heading', pl)).toBe('Heading')
    expect(resolveLabel({ en: 'Heading', pl: 'Nagłówek' }, pl)).toBe('Nagłówek')
    expect(resolveLabel({ de: 'Überschrift', en: 'Heading' }, pl)).toBe('Heading')
    expect(resolveLabel({ de: 'Überschrift' }, pl)).toBe('Überschrift')
    expect(resolveLabel({ de: 'Überschrift' }, { fallbackLanguage: false, language: 'pl' })).toBe('Überschrift')
  })

  it('gives nothing for a hidden or empty label, or a per-language one without a language', () => {
    expect(resolveLabel(false, pl)).toBeUndefined()
    expect(resolveLabel('', pl)).toBeUndefined()
    expect(resolveLabel({ pl: '' }, pl)).toBeUndefined()
    expect(resolveLabel({ pl: 'Nagłówek' })).toBeUndefined()
  })
})

describe('collectAdminLabels', () => {
  const language = { fallbackLanguage: 'en', language: 'pl' }

  it('walks a block that references itself once, keyed from its row', () => {
    const section = {
      slug: 'section',
      fields: [
        { name: 'title', type: 'text', label: { en: 'Title', pl: 'Tytuł' } },
        { name: 'children', type: 'blocks', blocks: [], blockReferences: ['section'], label: 'Children' },
      ],
    }
    const fields: FieldSchemaLike[] = [{ name: 'layout', type: 'blocks', blocks: [], blockReferences: ['section'] }]
    expect(
      collectAdminLabels({ blocksMap: { section }, collections: [], fields, globals: [], language }).blockFields,
    ).toEqual({ section: { children: 'Children', title: 'Tytuł' } })
  })

  it('labels collections by their singular label and globals by their label', () => {
    const labels = collectAdminLabels({
      collections: [{ labels: { singular: { en: 'Page', pl: 'Strona' } }, slug: 'pages' }, { slug: 'media' }],
      fields: [],
      globals: [{ label: 'Nagłówek', slug: 'header' }],
      language,
    })
    expect(labels.collections).toEqual({ pages: 'Strona' })
    expect(labels.globals).toEqual({ header: 'Nagłówek' })
  })
})
