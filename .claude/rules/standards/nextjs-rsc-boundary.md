---
paths:
  - "**/*.tsx"
  - "**/app/**/*.ts"
---

<!-- Generated from dv-docs/standards/nextjs/rsc-boundary.md @ ae35f54. Edit it there; changes made here are overwritten. -->

# Server and client components (Next.js App Router)

## Server first

- A component is a Server Component by default. Add `'use client'` only for state, effects, event
  handlers, browser APIs or a client-only library.
- Push `'use client'` as deep as possible: the server parent fetches and shapes the data, a small
  client child holds only the interactive part and receives `children` where it can.
- Decisions belong on the server. "Signed in or not", "which variant" and similar branches run in
  the server parent; the client child renders one case.
- Modules that must never reach the browser (database, Payload config, secrets) start with
  `import 'server-only'`.

## Every prop crossing the boundary is serialized

Each prop passed to a `'use client'` component is serialized into the HTML as RSC payload. Next does
not drop props the client ignores.

- **Pass a projection, never a whole document.** A client component that renders three fields gets
  those three fields (`Pick<Post, 'title' | 'slug'>` or a DTO), not a `Post` with rich text, image
  sizes and populated relations.
- **Compute derived data on the server.** Table of contents from rich text, the five titles out of
  a hundred posts, a formatted price: the server computes, the client renders the result.
- **Remove unused props from the interface.** Renaming a prop to `_foo` silences the linter but the
  object is still serialized.
- **Fetch lean.** Use the query's `select` (Payload) or an equivalent projection so the full shape is
  never loaded when it is not needed.

```tsx
// Wrong: the client gets the whole rich-text AST to extract headings
<TocClient content={post.content} />

// Right: the server extracts, the client gets a small array
const toc = buildToc(post.content, { from: 2, to: 4 })
<TocClient items={toc} />
```

## Measure heavy pages

After adding client interaction to a page with CMS content, compare the HTML size before and after
(`curl -s URL | wc -c`). An article page should stay under 1 MB; above 1.5 MB something is leaking
across the boundary.
