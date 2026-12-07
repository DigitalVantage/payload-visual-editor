import type { PveDocRef } from '../protocol.js'

import { parseScope } from '../attrs.js'

/** `layout.0.ctaLabel` → `Cta Label` — the last non-index segment, spaced and capitalized. */
export const humanizePathTail = (path: string): string => {
  const segments = path.split('.')
  let tail = segments.pop()
  while (tail !== undefined && /^\d+$/.test(tail)) {
    tail = segments.pop()
  }
  if (!tail) {
    return path
  }
  const spaced = tail.replace(/[_-]+/g, ' ').replace(/([a-z\d])([A-Z])/g, '$1 $2')
  return spaced.charAt(0).toUpperCase() + spaced.slice(1)
}

/** Whether a region scope (`collection:pages;id:1`) belongs to one of the edited documents. */
export const scopeMatchesDoc = (scope: string, docs: PveDocRef[]): boolean => {
  const parsed = parseScope(scope)
  if (!parsed) {
    return false
  }
  return docs.some((doc) => {
    if ('global' in parsed) {
      return doc.global === parsed.global
    }
    return (
      doc.collection === parsed.collection && (parsed.id === undefined || doc.id === undefined || doc.id === parsed.id)
    )
  })
}

/** Row paths strictly enclosing `path`: `layout.0.items.2.title` → `layout.0`, `layout.0.items.2`. */
export const enclosingRowPaths = (path: string): string[] => {
  const segments = path.split('.')
  const rows: string[] = []
  for (let index = 1; index < segments.length - 1; index += 1) {
    if (/^\d+$/.test(segments[index]!)) {
      rows.push(segments.slice(0, index + 1).join('.'))
    }
  }
  return rows
}

export const isRowPath = (path: string): boolean => /\.\d+$/.test(path)

export const containerPathOf = (rowPath: string): string => rowPath.replace(/\.\d+$/, '')

export const rowIndexOf = (rowPath: string): number => Number(rowPath.split('.').pop())
