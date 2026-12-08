# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html). All three packages (`@digitalvantage/payload-visual-editor`, `@digitalvantage/payload-visual-editor-core`, `@digitalvantage/payload-visual-editor-react`) are versioned in lockstep.

## [1.2.0] — Unreleased (candidate: 1.2.0-rc.1)

### Added

- The selected region's label is a breadcrumb of its enclosing blocks (`Hero › Card › Title`), so nested blocks are easier to tell apart. Past four levels the outermost give way to `…`. The hover label stays short.
- A **Setup check** button next to **Edit on page** appears when the setup needs attention and opens a panel saying why: the page never answered the handshake (with the `serverURL` it needs; a wrong origin and a page without the SDK look the same from the admin, since the SDK ignores other origins by design), plugin and SDK versions or protocols differ, the preview renders published content, or the page marks no regions of the edited document (its hint names every way to mark them: `payloadEditable` in React, `pveAttr` from the core SDK, `data-pve-*` attributes written by hand). `AdminBridge` takes an `onHelloTimeout` callback.
- In-place text editing: double-clicking a `text` or `textarea` field (or pressing Enter on it) edits its text right on the page. Enter (Ctrl/⌘+Enter in a textarea) or clicking away puts it into the document form, Escape drops it. The page only does this when the element holds exactly the field's text and the field is a plain one the user may update; otherwise the double-click opens the popover or the admin field as before. `visualEditor({ inlineEdit: false })` turns it off. New protocol messages `inline-edit` / `inline-edit-end`, and `hello-ack` reports `inlineEdit`; an older SDK keeps the popover. Typography the page renders (a no-break space after a one-letter word, a thin thousands separator) never reaches the field: every untouched character keeps the field's own, wherever the edits are (short of about a thousand characters inserted and deleted in one edit), and a typed no-break space is saved as a plain one.
- README recipe for sites without React (plain HTML, Astro, …): the core SDK's `pveAttr` helpers and `initVisualEditing`, with a fetch-and-swap refresh on Live Preview's document events. The playground serves such a page at `/vanilla/[slug]`, covered by e2e.

### Changed

- The page overlay renders in the browser's top layer (`popover="manual"` on the `[data-pve-overlay]` host), so a site's modal dialog (`showModal()`) or popover no longer covers it, and a `transform` / `filter` on `body` no longer pulls it off the regions it outlines. While a site modal is open the overlay moves into it, so its buttons stay clickable. Browsers without the Popover API (Safari < 17, Firefox < 125) keep the `z-index` fallback.
- Long pages stay smooth with **Outline all** on: hovering and selecting no longer re-measure every outline, outlines are measured in one pass and only near the viewport, and the page's regions are indexed by element for pointer lookups. On a 300-block page with the CPU slowed 4×, a pointer move went from 10.1 ms to 1.3 ms and a scroll frame from 13.3 ms to 0.9 ms. README → Performance has the numbers.

### Fixed

- Region labels on the page are the labels the admin shows, in its language: a field reads `Nagłówek` where the config says so, not its humanized name `Heading`, and a region of another document names its collection or global the same way. A block or field label given per language (`{ en, pl }`) is translated too, on the page, in the popover header and in the remove confirmation, where it used to show the block's slug or the field's name. `hello` carries the labels in `adminLabels`; a page on an older SDK ignores them.
- The development warning about a marked element outside any `data-pve-scope` names the core SDK's `pveAttr.scope(…)` next to `payloadEditable.scope(…)`. It used to point sites without React at the React adapter.
- A click or double-click on an element the page had just rendered (a fetch-and-swap refresh, a re-render after a save) used to do nothing until the SDK's debounced rescan picked the element up. It now rescans at once when the pointer lands on an element it does not know yet.
- Dismissing the remove confirmation with Escape now acks the remove as `cancelled`. It used to stay pending on the page until it expired after 60 s, and a second remove arriving while the confirmation was open dropped the first one's ack; it now cancels the first.

## [1.1.0] — 2026-11-02

> Supersedes the `1.0.3-rc.0` candidate: the fixes it carried ship here together with new features, hence the minor version.

### Added

- Admin strings are translatable through Payload's i18n under the `pluginVisualEditor` namespace. English ships built in and fills every admin language without its own translation; projects can override any string via `i18n.translations`. Close, Locale and Remove reuse Payload's own translated labels.
- The overlay on the page (chip button titles, the empty-container "Add block" button) follows the admin language too: the admin sends translated text in `hello` (new optional `strings` field). An SDK talking to an older admin keeps English.
- Undo / Redo buttons next to "Edit on page" revert and reapply block changes made on the page: add, duplicate, remove (the row returns with its content) and drag-reorder. Steps are tracked by row id, so edits in between do not misdirect them; a step whose block is gone is skipped with a toast. Field edits are not part of this history.
- Undo/redo shortcuts (Ctrl/⌘+Z, Ctrl/⌘+Shift+Z, Ctrl+Y) on the page and in the admin, outside text fields. The page forwards them over a new `history` message.
- Keyboard navigation on the page in edit mode: ↓ / ↑ step the selection through editable regions in page order (scrolling them into view), Enter opens the selected one for editing, Alt+↓ / Alt+↑ move the selected row (keyboard alternative to drag).
- Development warnings for page markup that cannot work. While edit mode is on, the admin checks every `data-pve-*` region against the document schema and warns once in its console about paths that match no field, rows and containers that point at the wrong kind of field, block types the field does not allow, and scopes that match no collection or global. Production builds skip the check. The page's own console flags marked elements outside any `data-pve-scope`, which the editor used to drop silently.
- Orientation on the page: entering edit mode briefly outlines every editable row and field, and an **Outline all** toolbar toggle keeps the outlines on. The admin sends the toggle over a new `outline-all` message and in `hello` (new optional `outlineAll` field); an older SDK ignores both.
- Polish translation (`pl`).
- README: new screenshots and demo recording, an architecture diagram, and credits for the project the code started from; `pnpm docs:media` regenerates the media.

### Changed

- The page overlay renders inside a shadow root, so site CSS can no longer hide or restyle it: global `!important` resets, `div:empty { display: none }`, rules aimed at fixed elements and inherited typography (`text-transform`, `letter-spacing`, …) stop at the shadow boundary. Only the `[data-pve-overlay]` host stays in the page DOM, pinned with inline `!important` styles. Code that queried overlay elements (`[data-pve-chip]`, `[data-pve-hover-box]`, …) through `document` must go through `document.querySelector('[data-pve-overlay]').shadowRoot`; Playwright locators pierce it on their own.
- Failed block actions (missing permission, a row that no longer exists, a disabled action, …) now show an error toast in the admin. Before, the only trace was a `console.warn` in the site iframe. Cancelling the block picker or the remove confirmation stays silent.
- A preview that reports `draft={false}` now shows a warning next to the "Edit on page" toggle instead of logging to the console. Documents without drafts no longer get the warning at all, since there the published document is the one being edited.

### Deprecated

- The `breakpoints` plugin option. It never had an effect (the preview uses Payload's `admin.livePreview.breakpoints`) and will be removed in 2.0.

### Fixed

- The "Add block" button over an empty container no longer shows up in the top-left corner when the container is not rendered (`display: none`, such as a column the site hides at the current breakpoint). It now hides until the container renders.
- Toolbar button labels ("Open visual editor" and others) no longer wrap onto several lines when Live Preview narrows the document controls.
- `LICENSE` keeps the original `payload-inline-visual-editor contributors` copyright line again, alongside ours, as MIT requires; the scope move had replaced it.
- The page selection now follows its row when the row moves (drag or keyboard). It used to keep the row's old path, so Enter, the chip's edit and add-above/below could act on whichever row took that index.
- The plugin's `next` peer range no longer promises Next versions Payload itself rejects (15.5+, 16.0–16.2.5). It now mirrors the range of `payload@3.85`, the lowest supported release.
- The admin controller no longer calls `useDocumentDrawerContext` conditionally (it sat behind a `||` short-circuit), which violated the Rules of Hooks and could break hook order if the drawer context changed between renders.
- Global blocks referenced through `blockReferences` now work beyond the row itself: double-clicking a field inside a referenced block opens its popover (it previously fell back to the panel), adding to an array/blocks container nested in a referenced block no longer fails with `unknown-container`, and the overlay labels referenced blocks with their `labels.singular` instead of the slug. `resolveDataPath` and `collectBlockLabels` accept an optional `blocksMap`.
- Dismissing the native block picker now acks the add as `cancelled` instead of leaving the SDK's pending op to expire after 60 s, and a second add arriving while the picker is still open cancels the first one instead of silently dropping its ack.

## [1.0.2] — 2026-10-31

First release from the Digital Vantage fork. Same code as 1.0.1, published under the `@digitalvantage` scope: `@digitalvantage/payload-visual-editor`, `@digitalvantage/payload-visual-editor-core`, `@digitalvantage/payload-visual-editor-react`. The dev playground runs on Payload 3.91 / Next 16.4.2.

> 1.0.1 under the new scope could not be published: the registry already counted `@digitalvantage/payload-visual-editor-core@1.0.1` as taken while serving 404 for it, so the set was reissued as 1.0.2.

## [1.0.1] — 2026-07-20

Initial public release. Requires `payload@^3.85` / `@payloadcms/ui@^3.85` and React 19.

> 1.0.0 was withdrawn during publishing: `@digitalvantage/payload-visual-editor-core@1.0.0` was unpublished, which left the other two packages depending on a version that no longer existed. npm permanently retires unpublished versions, so the release was reissued as 1.0.1. Do not use 1.0.0.

### Added

**Inline editing**

- Edit mode toggle ("Edit on page") in the document edit view, injected via `edit.beforeDocumentControls`.
- Hover-highlighting of every marked region, labelled with its block name.
- Double-click a marked region to expand, scroll to, and focus the corresponding field in the admin panel.
- Near-cursor popover editing in the dedicated view: a leaf region edits the single field, a block/array row edits the row's fields. Rich text renders the full Lexical editor; upload and relationship fields keep their native drawer flows.
- Cross-document editing — double-clicking a region belonging to another document (a global header, a related doc) opens that document in a drawer without leaving the page.

**Block operations**

- Add above / below, duplicate, remove, and drag-to-reorder rows directly on the page, plus an empty-state "add" affordance on containers.
- Row identity keys off the stable Payload row `id`, so indices are re-resolved from form state before each op.
- Per-entity `blockOps` gating (`add` / `duplicate` / `remove` / `move`), with field-level permissions applied on top — the overlay hides affordances the current user cannot update.

**Dedicated editor view**

- Full-screen editor at `/admin/visual-editor/:collectionSlug/:id` (globals: `…/globals/:globalSlug`), with no admin navigation and edit mode already on. Configurable via `view.enabled` / `view.path`.
- Toolbar with document status, save / publish, locale switcher, and exit — each control toggleable through `toolbar`.
- Dockable layout panel showing the stock Payload blocks UI beside the page, kept in sync with the preview; a block chip's "show in layout" scrolls to that row with the others collapsed.
- "Open visual editor" button added to every enabled document's edit view.

**Frontend SDK**

- `@digitalvantage/payload-visual-editor-core` — framework-agnostic, vanilla TS, zero runtime deps: `initVisualEditing()`, `pveAttr.scope/field/row/container`, protocol, scanner, bridge, overlay.
- `@digitalvantage/payload-visual-editor-react` — `<VisualEditing/>` and `payloadEditable()` / `.scope()` / `.container()`. The markup helpers return plain prop objects, so they are RSC/SSR-safe.
- `configurePayloadEditable({ enabled })` strips every `data-pve-*` attribute from production HTML.
- `draft` prop on `<VisualEditing/>`; the admin warns when the preview renders published-only content.

**Setup**

- Auto-enablement for every collection and global that has a Live Preview URL, or explicit opt-in via `collections` / `globals`. An explicitly listed entity without a preview URL throws at startup with an actionable message.
- Per-entity `url` override, and a `debug` option for verbose logging on both sides of the bridge.
- Both stock Live Preview modes supported — client mode (`useLivePreview`) streams changes immediately; SSR mode (`RefreshRouteOnSave`) shows a pending shimmer on the affected container until the page catches up.
- Cross-origin setups documented (CORS / CSRF / `sameSite: 'None'` cookies).

### Security

- The SDK stays inert until a valid `hello` from the configured admin origin; every message is checked against origin, `event.source`, and a per-load session id. No `'*'` postMessage targets.
- The intent channel carries paths and row ids only — document data flows exclusively through Payload's stock Live Preview pipeline.
- Edit mode can only be initiated from an authenticated admin session; all mutations execute in the admin form and pass through Payload's access control on save.
