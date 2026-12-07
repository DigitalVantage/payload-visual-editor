---
paths:
  - "**/collections/**"
  - "**/globals/**"
  - "**/blocks/**"
  - "**/payload.config.ts"
  - "**/app/**/*.ts"
  - "**/app/**/*.tsx"
  - "**/lib/**/*.ts"
  - "**/utilities/**/*.ts"
---

<!-- Generated from dv-docs/standards/payload/payload-data.md @ dc19e9f. Edit it there; changes made here are overwritten. -->

# Payload CMS: data access and configuration

## Queries

- **Select what you use.** Pass `select` (and the lowest `depth` that works) to Local API queries.
  Exclude heavy fields such as rich text, related documents and populated authors from list and
  card queries.
- **Pass `locale` explicitly** in the Local API and REST when the collection is localized. Do not
  rely on the default locale or fallback.
- **Access control on reads made for someone.** Data that depends on who asks (an account, a
  customer's documents, drafts) is read with `overrideAccess: false` and the `user`.
  `overrideAccess: true` (the Local API default) is for trusted server tasks and for public
  content, and then the query filters what the public may see itself (`_status: published`, a
  visibility or tenant field). Never let a visitor's input widen such a query.
- **No direct database access** (`payload.db.*`, raw driver calls) outside migrations.
- **Keep `@payload-config` out of client bundles.** Client components call a Server Action or a
  route; they never import the config.

## Configuration changes

- After changing collections, fields or globals, regenerate types (`generate:types`) and, when admin
  components changed, the import map (`generate:importmap`). Commit the generated files with the
  change.
- A change to the shape of stored data (a field becomes localized, renamed, moved) ships with a
  migration, not with a one-off script.
- Every new upload collection needs persistent storage in every deployment (a volume mount or object
  storage). Container filesystems are wiped on redeploy; the database keeps the records, the files
  are gone.
- Admin labels and descriptions use the localisation the repository already uses; do not mix
  hard-coded single-language labels into a translated admin.

## User-facing text

- No hard-coded user-facing strings in components. Use the repository's i18n mechanism (message
  files, `next-intl`, or CMS fields).
