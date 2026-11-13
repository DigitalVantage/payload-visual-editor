import { readFile } from 'node:fs/promises'
import path from 'node:path'

// The built core SDK, served as plain ES modules for `/vanilla/[slug]`. A real
// site would bundle the package or load it from a CDN instead.
const DIST = path.join(process.cwd(), 'node_modules/@digitalvantage/payload-visual-editor-core/dist')

export async function GET(_request: Request, { params }: { params: Promise<{ path: string[] }> }) {
  const segments = (await params).path
  if (!segments.every((segment) => /^[\w-]+(\.[\w-]+)*$/.test(segment)) || !segments.at(-1)?.endsWith('.js')) {
    return new Response('Not found', { status: 404 })
  }
  try {
    const body = await readFile(path.join(DIST, ...segments))
    return new Response(body, { headers: { 'content-type': 'text/javascript; charset=utf-8' } })
  } catch {
    return new Response('Not found', { status: 404 })
  }
}
