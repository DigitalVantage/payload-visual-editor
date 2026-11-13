import type { PveAttrRecord } from '@digitalvantage/payload-visual-editor-core'

import config from '@payload-config'
import { pveAttr } from '@digitalvantage/payload-visual-editor-core'
import { getPayload } from 'payload'

import type { LayoutBlock, PageDoc } from '@/lib/types'

const serverURL = process.env.NEXT_PUBLIC_SERVER_URL ?? 'http://localhost:3000'

const escape = (value: unknown): string =>
  String(value ?? '').replace(
    /[&<>"']/g,
    (char) => ({ '"': '&quot;', '&': '&amp;', "'": '&#39;', '<': '&lt;', '>': '&gt;' })[char]!,
  )

// The core SDK's attribute helpers return plain records; spread them into markup
const attrs = (record: PveAttrRecord): string =>
  Object.entries(record)
    .map(([name, value]) => ` ${name}="${escape(value)}"`)
    .join('')

const renderBlock = (block: LayoutBlock, index: number): string => {
  const path = `layout.${index}`
  const row = attrs(pveAttr.row(path, { blockType: block.blockType, id: block.id }))
  switch (block.blockType) {
    case 'cta':
      return `<section${row} style="padding:2rem;text-align:center">
        <a${attrs(pveAttr.field(`${path}.label`))} href="${escape(block.url)}">${escape(block.label)}</a>
      </section>`
    case 'hero':
      return `<section${row} style="padding:4rem 2rem;text-align:center">
        <h1${attrs(pveAttr.field(`${path}.heading`))}>${escape(block.heading)}</h1>
        ${block.subheading ? `<p${attrs(pveAttr.field(`${path}.subheading`))}>${escape(block.subheading)}</p>` : ''}
      </section>`
    default:
      return `<section${row} style="padding:2rem">${escape(block.blockType)} block</section>`
  }
}

const renderMain = (page: PageDoc): string => `
  <main${attrs(pveAttr.scope({ collection: 'pages', id: page.id }))}>
    <div${attrs(pveAttr.container('layout'))}>
      ${(page.layout ?? []).map(renderBlock).join('')}
    </div>
  </main>`

/**
 * The playground's framework-free page: server-rendered HTML plus one module
 * script, the integration README → "Without React" describes. On every save
 * or autosave Live Preview posts `payload-document-event`; the script fetches
 * the page again and swaps `<main>`, so the editor's ops land on the page.
 */
const renderDocument = (page: PageDoc): string => `<!doctype html>
<html lang="en">
  <head><meta charset="utf-8"><title>${escape(page.title)}</title></head>
  <body style="font-family:system-ui,sans-serif;margin:0">
    ${renderMain(page)}
    <script type="module">
      import { initVisualEditing } from '/vanilla-sdk/index.js'

      const serverURL = ${JSON.stringify(serverURL)}
      initVisualEditing({ draft: true, serverURL })

      window.addEventListener('message', async (event) => {
        if (event.origin !== serverURL || event.data?.type !== 'payload-document-event') return
        const html = await (await fetch(location.href, { credentials: 'include' })).text()
        const next = new DOMParser().parseFromString(html, 'text/html').querySelector('main')
        if (next) document.querySelector('main').replaceWith(next)
      })
      // Tell Live Preview the page listens for document events
      window.parent.postMessage({ ready: true, type: 'payload-live-preview' }, serverURL)
    </script>
  </body>
</html>`

export const dynamic = 'force-dynamic'

export async function GET(_request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const payload = await getPayload({ config })
  const { docs } = await payload.find({ collection: 'pages', draft: true, limit: 1, where: { slug: { equals: slug } } })
  const page = docs[0] as PageDoc | undefined
  if (!page) {
    return new Response('Not found', { status: 404 })
  }
  return new Response(renderDocument(page), { headers: { 'content-type': 'text/html; charset=utf-8' } })
}
