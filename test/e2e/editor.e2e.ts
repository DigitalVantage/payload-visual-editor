import type { FrameLocator, Page } from '@playwright/test'

import { expect, test } from '../fixtures'

const login = async (page: Page, email: string): Promise<void> => {
  await page.goto('/admin/login')
  await page.fill('#field-email', email)
  await page.fill('#field-password', 'test')
  await page.click('button[type="submit"]')
  await page.waitForURL('**/admin')
}

// Caret to the start / end of an editable element: macOS uses ⌘+↑ / ⌘+↓ for what Ctrl+Home / Ctrl+End do elsewhere
const caretToStart = process.platform === 'darwin' ? 'Meta+ArrowUp' : 'Control+Home'
const caretToEnd = process.platform === 'darwin' ? 'Meta+ArrowDown' : 'Control+End'

// Enter Live Preview (stock toggler) unless a saved preference already enabled it
const enterLivePreview = async (page: Page): Promise<FrameLocator> => {
  const toggler = page.locator('#live-preview-toggler')
  await toggler.waitFor()
  await page.waitForLoadState('networkidle')
  const isPreviewing = await toggler.evaluate((el) => el.classList.contains('live-preview-toggler--active'))
  if (!isPreviewing) {
    await toggler.click()
  }
  return page.frameLocator('iframe#live-preview-iframe')
}

// Navigate by id (list-view order shifts as e2e fixture pages accumulate)
const openHomePageInLivePreview = async (page: Page, email: string): Promise<FrameLocator> => {
  await login(page, email)
  const response = await page.request.get('/api/pages?where[slug][equals]=home&limit=1&depth=0')
  expect(response.ok()).toBe(true)
  const { docs } = (await response.json()) as { docs: { id: number | string }[] }
  expect(docs).toHaveLength(1)
  await page.goto(`/admin/collections/pages/${docs[0]!.id}`)
  const frame = await enterLivePreview(page)
  await expect(frame.locator('h1')).toContainText('Visual editing for Payload')
  return frame
}

const enableEditMode = async (page: Page): Promise<void> => {
  const editToggle = page.getByRole('button', { name: 'Edit on page' })
  await expect(editToggle).toBeEnabled({ timeout: 15_000 })
  await editToggle.click()
}

// Row collapse state persists in per-user preferences across tests — normalize it
const ensureHeroRowExpanded = async (page: Page): Promise<void> => {
  await page.locator('#field-layout').waitFor()
  const heading = page.locator('#field-layout__0__heading')
  if (!(await heading.isVisible())) {
    await page.locator('#field-layout .collapsible__toggle').first().click()
    await expect(heading).toBeVisible()
  }
}

// Block ops mutate document state (autosaved drafts) — each mutating test gets
// its own page so tests stay independent and re-runnable.
const createdPageIds: string[] = []

const richTextValue = (text: string) => ({
  root: {
    children: [
      {
        children: [{ detail: 0, format: 0, mode: 'normal', style: '', text, type: 'text', version: 1 }],
        direction: 'ltr',
        format: '',
        indent: 0,
        type: 'paragraph',
        version: 1,
      },
    ],
    direction: 'ltr',
    format: '',
    indent: 0,
    type: 'root',
    version: 1,
  },
})

const defaultLayout = [
  { blockType: 'hero', heading: 'E2E hero', subheading: 'Block ops fixture' },
  { blockType: 'cta', label: 'E2E button', url: '/admin' },
]

const createTestPage = async (page: Page, slugPrefix: string, layout: object[] = defaultLayout): Promise<string> => {
  const slug = `${slugPrefix}-${Date.now()}-${Math.floor(Math.random() * 1e6)}`
  const response = await page.request.post('/api/pages', {
    data: {
      _status: 'published',
      layout,
      slug,
      title: `E2E ${slug}`,
    },
  })
  expect(response.ok()).toBe(true)
  const { doc } = (await response.json()) as { doc: { id: number | string } }
  createdPageIds.push(String(doc.id))
  return String(doc.id)
}

// Fixture pages would otherwise accumulate in the dev DB across runs
test.afterEach(async ({ page }) => {
  while (createdPageIds.length > 0) {
    const id = createdPageIds.pop()
    await page.request.delete(`/api/pages/${id}`).catch(() => undefined)
  }
})

const openTestPage = async (
  page: Page,
  slugPrefix = 'e2e',
  layout: object[] = defaultLayout,
): Promise<{ frame: FrameLocator; id: string }> => {
  const id = await createTestPage(page, slugPrefix, layout)
  await page.goto(`/admin/collections/pages/${id}`)
  const frame = await enterLivePreview(page)
  await expect(frame.locator('h1')).toContainText('E2E hero')
  await enableEditMode(page)
  return { frame, id }
}

const publishedLayout = async (page: Page, id: string): Promise<string[]> => {
  const response = await page.request.get(`/api/pages/${id}?draft=false&depth=0`)
  expect(response.ok()).toBe(true)
  const { layout } = (await response.json()) as { layout: { blockType: string }[] }
  return layout.map((block) => block.blockType)
}

const hoverRowChip = async (frame: FrameLocator, rowSelector: string) => {
  await frame.locator(rowSelector).hover({ position: { x: 8, y: 8 } })
  const chip = frame.locator('[data-pve-chip]')
  await expect(chip).toBeVisible()
  return chip
}

test.describe('visual editor', () => {
  test('dev playground serves the seeded page', async ({ page }) => {
    await page.goto('/client-mode/home')
    await expect(page.locator('h1')).toContainText('Visual editing for Payload')
  })

  test('hover-highlight inside admin Live Preview', async ({ page }) => {
    const frame = await openHomePageInLivePreview(page, 'dev@payloadcms.com')
    await enableEditMode(page)

    // Overlay mounts inside the iframe once edit mode is on
    const overlay = frame.locator('[data-pve-overlay]')
    await expect(overlay).toHaveCount(1)

    // Hovering a marked field shows the highlight box + label
    await frame.locator('[data-pve-field="layout.0.heading"]').hover()
    const hoverBox = frame.locator('[data-pve-hover-box]')
    const hoverLabel = frame.locator('[data-pve-hover-label]')
    await expect(hoverBox).toBeVisible()
    await expect(hoverLabel).toHaveText('Heading')

    // Hovering a block row (its padding, outside child fields) shows the block label
    await frame.locator('[data-pve-block-type="hero"]').hover({ position: { x: 8, y: 8 } })
    await expect(hoverLabel).toHaveText('Hero')

    // Toggling edit mode off removes the overlay
    await page.getByRole('button', { name: 'Editing on page' }).click()
    await expect(overlay).toHaveCount(0)
  })

  // Select → expand/scroll/focus; reverse focus flash. Editing takes a
  // double-click — a single click only selects.
  test('site CSS cannot restyle or hide the overlay', async ({ page }) => {
    await login(page, 'dev@payloadcms.com')
    // The `hostile-css` slug prefix adds global !important resets, `div:empty`
    // hiding, a fixed-element killer and inherited typography to the page
    const { frame } = await openTestPage(page, 'hostile-css')

    const heading = frame.locator('[data-pve-field="layout.0.heading"]')
    await heading.hover()
    const hoverBox = frame.locator('[data-pve-hover-box]')
    const hoverLabel = frame.locator('[data-pve-hover-label]')
    await expect(hoverBox).toBeVisible()
    await expect(hoverBox).toHaveCSS('border-top-width', '2px')
    await expect(hoverLabel).toHaveCSS('text-transform', 'none')
    await expect(hoverLabel).toHaveCSS('font-size', '11px')
    // Still fixed to the viewport, so the box lands on the element it outlines
    const [boxRect, headingRect] = await Promise.all([hoverBox.boundingBox(), heading.boundingBox()])
    expect(Math.abs(boxRect!.y - headingRect!.y)).toBeLessThan(2)
    expect(Math.abs(boxRect!.width - headingRect!.width)).toBeLessThan(2)

    // The layer stays click-through, so the page under it is still selectable
    await heading.click()
    await expect(frame.locator('[data-pve-locked-box]')).toBeVisible()

    // And its own buttons keep their size and still work
    const chip = await hoverRowChip(frame, '[data-pve-block-type="hero"]')
    const duplicate = chip.locator('[data-pve-chip-action="duplicate"]')
    expect((await duplicate.boundingBox())!.width).toBe(20)
    await duplicate.click()
    await expect(frame.locator('[data-pve-block-type="hero"]')).toHaveCount(2)
  })

  test('a transformed body does not pull the overlay off its regions', async ({ page }) => {
    await login(page, 'dev@payloadcms.com')
    // `transform` on body re-anchors position: fixed to the body, so a fixed
    // overlay scrolls with the page; the top layer is anchored to the viewport
    const { frame } = await openTestPage(page, 'hostile-css-transform')

    const heading = frame.locator('[data-pve-field="layout.0.heading"]')
    // The page starts a viewport down: hovering scrolls it into view
    await heading.hover()
    expect(await heading.evaluate(() => window.scrollY)).toBeGreaterThan(100)
    const hoverBox = frame.locator('[data-pve-hover-box]')
    await expect(hoverBox).toBeVisible()
    const [boxRect, headingRect] = await Promise.all([hoverBox.boundingBox(), heading.boundingBox()])
    expect(Math.abs(boxRect!.y - headingRect!.y)).toBeLessThan(2)

    const chip = await hoverRowChip(frame, '[data-pve-block-type="hero"]')
    await chip.locator('[data-pve-chip-action="duplicate"]').click()
    await expect(frame.locator('[data-pve-block-type="hero"]')).toHaveCount(2)
  })

  test('the overlay stays on top of, and usable in, a modal dialog the site opens', async ({ page }) => {
    await login(page, 'dev@payloadcms.com')
    const { frame } = await openTestPage(page, 'hostile-css-modal')
    // Reopen it now that edit mode is on: the dialog enters the top layer after
    // the overlay, and everything outside it turns inert
    await frame.locator('dialog[data-modal-frame]').evaluate((dialog: HTMLDialogElement) => {
      dialog.close()
      dialog.showModal()
    })

    const heading = frame.locator('[data-pve-field="layout.0.heading"]')
    await heading.hover()
    const hoverBox = frame.locator('[data-pve-hover-box]')
    await expect(hoverBox).toBeVisible()
    const [boxRect, headingRect] = await Promise.all([hoverBox.boundingBox(), heading.boundingBox()])
    expect(Math.abs(boxRect!.y - headingRect!.y)).toBeLessThan(2)

    // A click lands on the chip, not on the dialog underneath
    const chip = await hoverRowChip(frame, '[data-pve-block-type="hero"]')
    await chip.locator('[data-pve-chip-action="duplicate"]').click()
    await expect(frame.locator('[data-pve-block-type="hero"]')).toHaveCount(2)
  })

  test('double-click edits a text field in place and the commit lands in the form', async ({ page }) => {
    await login(page, 'dev@payloadcms.com')
    // Throwaway page: the shared home draft accumulates blocks across runs,
    // which shifts layout indices this test depends on
    const { frame } = await openTestPage(page, 'e2e-select', [
      { blockType: 'hero', heading: 'E2E hero', subheading: 'Click-to-edit fixture' },
      {
        blockType: 'section',
        columns: [{ content: [{ blockType: 'cta', label: 'Nested button', url: '/admin' }] }],
        heading: 'Section',
      },
    ])

    // A single click only locks the selection on the page
    const pageHeading = frame.locator('[data-pve-field="layout.0.heading"]')
    await pageHeading.click()
    await expect(frame.locator('[data-pve-locked-box]')).toBeVisible()
    await expect(pageHeading).not.toHaveAttribute('contenteditable')

    // A double-click turns the heading into a text field; Enter commits into the form
    await pageHeading.dblclick()
    await expect(pageHeading).toHaveAttribute('contenteditable', /.+/)
    await page.keyboard.press('End')
    await page.keyboard.type(' edited')
    await page.keyboard.press('Enter')
    await expect(pageHeading).not.toHaveAttribute('contenteditable')
    await expect(page.locator('#field-layout__0__heading')).toHaveValue('E2E hero edited')
    await expect(pageHeading).toHaveText('E2E hero edited')

    // Spaces typed at the end of a line, which browsers insert as no-break ones, reach the field as plain spaces
    await pageHeading.dblclick()
    await expect(pageHeading).toHaveAttribute('contenteditable', /.+/)
    await page.keyboard.press(caretToEnd)
    await page.keyboard.type('  twice ')
    await page.keyboard.press('Enter')
    await expect(pageHeading).not.toHaveAttribute('contenteditable')
    await expect(page.locator('#field-layout__0__heading')).toHaveValue('E2E hero edited  twice ')

    // A field nested in blocks-in-arrays-in-blocks resolves too; Escape drops
    // the typing, and the link it sits in is not followed
    const label = frame.locator('[data-pve-field="layout.1.columns.0.content.0.label"]')
    await label.dblclick()
    await expect(label).toHaveAttribute('contenteditable', /.+/)
    await label.click()
    await page.keyboard.type('xyz')
    await page.keyboard.press('Escape')
    await expect(label).toHaveText('Nested button')
    await expect(page.locator('#field-layout__1__columns__0__content__0__label')).toHaveValue('Nested button')
    await expect(pageHeading).toBeVisible()
  })

  test('typing next to a no-break space of the field keeps it, whatever the browser does to it', async ({ page }) => {
    await login(page, 'dev@payloadcms.com')
    const { frame } = await openTestPage(page, 'e2e-inline-nbsp', [
      { blockType: 'hero', heading: 'E2E hero 10\u00A0km' },
    ])
    const heading = frame.locator('[data-pve-field="layout.0.heading"]')
    await heading.dblclick()
    await expect(heading).toHaveAttribute('contenteditable', /.+/)
    await page.keyboard.press(caretToEnd)
    await page.keyboard.press('ArrowLeft')
    await page.keyboard.press('ArrowLeft')
    await page.keyboard.type('x')
    await page.keyboard.press('Enter')
    await expect(heading).not.toHaveAttribute('contenteditable')
    await expect(page.locator('#field-layout__0__heading')).toHaveValue('E2E hero 10\u00A0xkm')
  })

  test('turning edit mode off while editing in place keeps the typed text', async ({ page }) => {
    await login(page, 'dev@payloadcms.com')
    const { frame } = await openTestPage(page, 'e2e-inline-off')
    const heading = frame.locator('[data-pve-field="layout.0.heading"]')
    await heading.dblclick()
    await expect(heading).toHaveAttribute('contenteditable', /.+/)
    await page.keyboard.press('End')
    await page.keyboard.type(' kept')

    // Leaving the page for the toolbar commits the text before edit mode goes off
    await page.getByRole('button', { name: 'Editing on page' }).click()
    await expect(page.getByRole('button', { name: 'Edit on page' })).toBeVisible()
    await expect(heading).not.toHaveAttribute('contenteditable')
    await expect(page.locator('#field-layout__0__heading')).toHaveValue('E2E hero kept')
  })

  test('double-click on a field that is not plain text focuses it in the fields panel', async ({ page }) => {
    await login(page, 'dev@payloadcms.com')
    const { frame } = await openTestPage(page, 'e2e-panel-focus', [
      { blockType: 'hero', heading: 'E2E hero', subheading: 'Panel focus fixture' },
      { blockType: 'content', body: richTextValue('Rich text body') },
    ])

    const body = frame.locator('[data-pve-field="layout.1.body"]')
    await body.dblclick()
    await expect(page.locator('.collection-edit__main [data-lexical-editor="true"]')).toBeFocused()
    await expect(body).not.toHaveAttribute('contenteditable')
  })

  for (const mode of ['plaintext-only', 'true'] as const) {
    const suffix = mode === 'true' ? ' (engine without plaintext-only)' : ''
    test(`a textarea edits in place across lines, and an untouched blur changes nothing${suffix}`, async ({ page }) => {
      if (mode === 'true') {
        // An engine without plaintext-only editing: the SDK falls back to contenteditable="true".
        // The script runs in every frame, the admin's too; only the plaintext-only value is affected.
        await page.addInitScript(() => {
          const native = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'contentEditable')!
          Object.defineProperty(HTMLElement.prototype, 'contentEditable', {
            ...native,
            get(this: HTMLElement) {
              return this.getAttribute('contenteditable') === 'plaintext-only' ? 'inherit' : native.get!.call(this)
            },
          })
        })
      }
      await login(page, 'dev@payloadcms.com')
      const slug = `e2e-textarea-${Date.now()}-${Math.floor(Math.random() * 1e6)}`
      const response = await page.request.post('/api/posts', {
        data: { excerpt: 'Line one  two', slug, title: 'Textarea fixture' },
      })
      expect(response.ok()).toBe(true)
      const { doc } = (await response.json()) as { doc: { id: number | string } }
      try {
        await page.goto(`/admin/collections/posts/${doc.id}`)
        const frame = await enterLivePreview(page)
        await enableEditMode(page)
        const excerpt = frame.locator('[data-pve-field="excerpt"]')
        const field = page.locator('#field-excerpt')

        // Focus leaving untouched text is a cancel: the double space survives
        await excerpt.dblclick()
        await expect(excerpt).toHaveAttribute('contenteditable', mode)
        await frame.locator('h1').click()
        await expect(excerpt).not.toHaveAttribute('contenteditable')
        await expect(field).toHaveValue('Line one  two')

        // Enter breaks the line, Ctrl/⌘+Enter commits
        await excerpt.dblclick()
        await expect(excerpt).toHaveAttribute('contenteditable', /.+/)
        await page.keyboard.press(caretToEnd)
        await page.keyboard.press('Enter')
        await page.keyboard.type('Line three')
        await page.keyboard.press('ControlOrMeta+Enter')
        await expect(field).toHaveValue('Line one  two\nLine three')

        // A line typed and deleted again leaves nothing behind; an empty last line stays one
        for (const [keys, expected] of [
          [['Enter', 'Backspace'], 'Line one  two\nLine three'],
          [['Enter'], 'Line one  two\nLine three\n'],
        ] as const) {
          await excerpt.dblclick()
          await expect(excerpt).toHaveAttribute('contenteditable', /.+/)
          await page.keyboard.press(caretToEnd)
          for (const key of keys) {
            await page.keyboard.press(key)
          }
          await page.keyboard.press('ControlOrMeta+Enter')
          await expect(excerpt).not.toHaveAttribute('contenteditable')
          await expect(field).toHaveValue(expected)
        }

        // Paste takes plain text only. With plaintext-only the browser sees to it, with
        // contenteditable="true" the SDK does. Real copy and paste keys, from rich text on
        // the page, so the clipboard holds HTML too
        await frame.locator('body').evaluate((body) => {
          const source = document.createElement('div')
          source.id = 'e2e-paste-source'
          source.innerHTML = '<b>Bold</b> text'
          body.append(source)
          const range = document.createRange()
          range.selectNodeContents(source)
          window.getSelection()!.removeAllRanges()
          window.getSelection()!.addRange(range)
        })
        await page.keyboard.press('ControlOrMeta+C')
        await frame.locator('#e2e-paste-source').evaluate((source) => source.remove())
        await excerpt.dblclick()
        await expect(excerpt).toHaveAttribute('contenteditable', mode)
        // At the start: where the caret goes past a hidden final line feed differs between engines
        await page.keyboard.press(caretToStart)
        await page.keyboard.press('ControlOrMeta+V')
        await expect(excerpt).toContainText('Bold text')
        await expect(excerpt.locator('b')).toHaveCount(0)
        await page.keyboard.press('ControlOrMeta+Enter')
        await expect(field).toHaveValue('Bold textLine one  two\nLine three\n')
      } finally {
        await page.request.delete(`/api/posts/${doc.id}`)
      }
    })
  }

  test('double-click-to-edit expands a collapsed block row for the panel, not for in-place text', async ({ page }) => {
    await login(page, 'dev@payloadcms.com')
    const { frame } = await openTestPage(page, 'e2e-collapsed', [
      { blockType: 'hero', heading: 'E2E hero', subheading: 'Collapsed rows fixture' },
      { blockType: 'content', body: richTextValue('Rich text body') },
    ])
    const toggles = page.locator('#field-layout .collapsible__toggle')
    const heading = page.locator('#field-layout__0__heading')
    const body = page.locator('#field-layout [data-lexical-editor="true"]')
    // By keyboard: the block name input lies over a row's toggle
    for (const index of [0, 1]) {
      await toggles.nth(index).focus()
      await page.keyboard.press('Enter')
    }
    await expect(heading).toBeHidden()
    await expect(body).toBeHidden()

    // Text edited on the page leaves its row as it was
    const pageHeading = frame.locator('[data-pve-field="layout.0.heading"]')
    await pageHeading.dblclick()
    await expect(pageHeading).toHaveAttribute('contenteditable', /.+/)
    await page.keyboard.press('Escape')
    await expect(pageHeading).not.toHaveAttribute('contenteditable')
    await expect(heading).toBeHidden()

    // A field that opens in the panel expands its row first
    await frame.locator('[data-pve-field="layout.1.body"]').dblclick()
    await expect(body).toBeVisible()
    await expect(heading).toBeHidden()
  })

  test('focusing an admin field flashes the element on the page', async ({ page }) => {
    const frame = await openHomePageInLivePreview(page, 'dev@payloadcms.com')
    await enableEditMode(page)
    await ensureHeroRowExpanded(page)

    await page.locator('#field-layout__0__heading').click()
    await expect(frame.locator('[data-pve-flash-box]')).toBeVisible()
  })

  test('read-only user sees no edit affordances', async ({ page }) => {
    const frame = await openHomePageInLivePreview(page, 'viewer@payloadcms.com')
    await enableEditMode(page)

    await expect(frame.locator('[data-pve-overlay]')).toHaveCount(1)
    await frame.locator('[data-pve-field="layout.0.heading"]').hover()
    await expect(frame.locator('[data-pve-hover-box]')).toBeHidden()

    // No row chips either
    await frame.locator('[data-pve-block-type="hero"]').hover({ position: { x: 8, y: 8 } })
    await expect(frame.locator('[data-pve-chip]')).toBeHidden()

    await frame.locator('[data-pve-field="layout.0.heading"]').dblclick()
    await expect(page.locator('#field-layout__0__heading')).not.toBeFocused()
  })

  test('arrow keys step through regions on the page and Enter edits one', async ({ page }) => {
    await login(page, 'dev@payloadcms.com')
    const { frame } = await openTestPage(page)
    await ensureHeroRowExpanded(page)

    // Give the iframe keyboard focus without selecting anything
    await frame.locator('body').click({ position: { x: 2, y: 2 } })
    await page.keyboard.press('ArrowDown')
    await expect(frame.locator('[data-pve-locked-box]')).toBeVisible()
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('Enter')
    await expect(frame.locator('[data-pve-field="layout.0.heading"]')).toHaveAttribute('contenteditable', /.+/)
  })

  test('Alt+arrows move the selected row, and the selection follows it', async ({ page }) => {
    await login(page, 'dev@payloadcms.com')
    const { frame } = await openTestPage(page)
    const rows = frame.locator('[data-pve-container="layout"] [data-pve-row]')

    await frame.locator('[data-pve-block-type="hero"]').click({ position: { x: 8, y: 8 } })
    await page.keyboard.press('Alt+ArrowDown')
    await expect(rows.first()).toHaveAttribute('data-pve-block-type', 'cta')
    // Once the page settles, the selection highlight sits on the moved row
    const hero = frame.locator('[data-pve-block-type="hero"]')
    await expect
      .poll(async () => {
        const [box, target] = await Promise.all([
          frame.locator('[data-pve-locked-box]').boundingBox(),
          hero.boundingBox(),
        ])
        return box && target ? Math.abs(box.y - target.y) < 4 : false
      })
      .toBe(true)
    await page.keyboard.press('Alt+ArrowUp')
    await expect(rows.first()).toHaveAttribute('data-pve-block-type', 'hero')
  })

  test('Outline all outlines every editable region until turned off', async ({ page }) => {
    const frame = await openHomePageInLivePreview(page, 'dev@payloadcms.com')
    await enableEditMode(page)
    const outlines = frame.locator('[data-pve-outline]')
    // Entering edit mode flashes them briefly
    await expect(outlines).toHaveCount(0, { timeout: 5_000 })

    const toggle = page.getByRole('button', { name: 'Outline all' })
    await toggle.click()
    const regions = await frame.locator('[data-pve-field]').count()
    await expect(outlines).not.toHaveCount(0)
    expect(await outlines.count()).toBeLessThanOrEqual(regions)
    await page.waitForTimeout(2_000)
    await expect(outlines).not.toHaveCount(0)
    if (process.env.PVE_SHOT) {
      await page.screenshot({ path: process.env.PVE_SHOT })
    }

    await toggle.click()
    await expect(outlines).toHaveCount(0)
  })

  test('markup that matches no field is reported in the admin console', async ({ expectPluginWarning, page }) => {
    const warning = expectPluginWarning(
      /data-pve-field="layout\.0\.headline" \(scope "collection:pages;id:[^"]+"\) matches no field/,
    )
    const frame = await openHomePageInLivePreview(page, 'dev@payloadcms.com')
    // The SDK scans and reports regions while edit mode is on
    await enableEditMode(page)

    // A typo in a path, as a site might ship it: the SDK rescans on DOM changes
    await frame.locator('[data-pve-field="layout.0.heading"]').evaluate((element) => {
      element.setAttribute('data-pve-field', 'layout.0.headline')
    })
    await expect.poll(() => warning.seen.length).toBe(1)
  })

  test('a preview rendering published content shows a draft warning', async ({ page }) => {
    await openHomePageInLivePreview(page, 'dev@payloadcms.com')
    await expect(page.getByRole('button', { name: 'Edit on page' })).toBeEnabled({ timeout: 15_000 })
    const warning = page.locator('.pve-draft-warning')
    await expect(warning).toBeHidden()

    // Reload the iframe on the published-content variant; the admin re-handshakes
    const siteFrame = (await (await page.locator('iframe#live-preview-iframe').elementHandle())!.contentFrame())!
    const url = new URL(siteFrame.url())
    url.searchParams.set('preview', 'published')
    await siteFrame.goto(url.toString())
    await expect(warning).toHaveText('Preview shows published content — edits appear after publishing')

    // The setup check offers the fix
    await page.locator('.pve-diagnostics button').click()
    await expect(page.getByRole('dialog', { name: 'Visual editor setup' })).toContainText(
      'The page renders published content',
    )
  })

  test('a page without React edits through plain HTML and one module script', async ({ page }) => {
    await login(page, 'dev@payloadcms.com')
    const id = await createTestPage(page, 'vanilla')
    const { slug } = (await (await page.request.get(`/api/pages/${id}?depth=0`)).json()) as { slug: string }
    await page.goto(`/admin/collections/pages/${id}`)
    const frame = await enterLivePreview(page)
    // `/vanilla/[slug]` is a route handler: server-rendered HTML, no React on the page
    const siteFrame = (await (await page.locator('iframe#live-preview-iframe').elementHandle())!.contentFrame())!
    await siteFrame.goto(new URL(`/vanilla/${slug}`, siteFrame.url()).toString())
    await expect(frame.locator('h1')).toHaveText('E2E hero')
    await enableEditMode(page)

    await frame.locator('[data-pve-field="layout.0.heading"]').hover()
    await expect(frame.locator('[data-pve-hover-label]')).toHaveText('Heading')

    // A block op saves the draft; the page re-fetches itself on the document event
    const chip = await hoverRowChip(frame, '[data-pve-block-type="hero"]')
    await chip.locator('[data-pve-chip-action="duplicate"]').click()
    await expect(frame.locator('[data-pve-block-type="hero"]')).toHaveCount(2)

    // In-place editing works on server-rendered HTML too
    const heading = frame.locator('[data-pve-field="layout.0.heading"]')
    await heading.dblclick()
    await expect(heading).toHaveAttribute('contenteditable', /.+/)
    await page.keyboard.press('End')
    await page.keyboard.type(' plain')
    await page.keyboard.press('Enter')
    await expect(page.locator('#field-layout__0__heading')).toHaveValue('E2E hero plain')
  })

  test('the setup check explains a page that never answers the handshake', async ({ page }) => {
    await openHomePageInLivePreview(page, 'dev@payloadcms.com')
    await expect(page.getByRole('button', { name: 'Edit on page' })).toBeEnabled({ timeout: 15_000 })
    // A healthy page needs no setup check
    const diagnostics = page.locator('.pve-diagnostics')
    await expect(diagnostics).toBeHidden()

    // A route without the SDK: the hello goes unanswered until the retries run out
    const siteFrame = (await (await page.locator('iframe#live-preview-iframe').elementHandle())!.contentFrame())!
    await siteFrame.goto(new URL('/client-mode/no-such-page', siteFrame.url()).toString())
    await expect(diagnostics).toBeVisible({ timeout: 20_000 })
    await diagnostics.locator('button').click()
    const panel = page.getByRole('dialog', { name: 'Visual editor setup' })
    await expect(panel).toContainText('The page did not answer')
    await expect(panel).toContainText(`serverURL="${new URL(page.url()).origin}"`)

    await page.keyboard.press('Escape')
    await expect(panel).toBeHidden()
  })

  // Row chips, BlocksDrawer add flow, duplicate/remove, drag-reorder + drop
  // indicators, SSR pending states
  test('chip add opens the native BlocksDrawer and inserts the picked block', async ({ page }) => {
    await login(page, 'dev@payloadcms.com')
    const { frame } = await openTestPage(page)

    const chip = await hoverRowChip(frame, '[data-pve-block-type="hero"]')
    await chip.locator('[data-pve-chip-action="add-below"]').click()

    // The native block picker opens in the admin panel
    const contentCard = page.locator('button.thumbnail-card', { hasText: 'Content' })
    await expect(contentCard).toBeVisible()
    // Blocks' imageURL shows as the card thumbnail (the playground draws SVG sketches)
    await expect(contentCard.locator('img')).toHaveAttribute('src', /^data:image\/svg\+xml/)
    if (process.env.PVE_SHOT) {
      await page.screenshot({ path: process.env.PVE_SHOT })
    }
    await contentCard.click()

    const layoutRows = frame.locator('[data-pve-container="layout"] [data-pve-row]')
    await expect(layoutRows).toHaveCount(3)
    await expect(layoutRows.nth(1)).toHaveAttribute('data-pve-block-type', 'content')
  })

  test('dismissing the BlocksDrawer acks the add as cancelled', async ({ page }) => {
    await login(page, 'dev@payloadcms.com')
    const { frame } = await openTestPage(page)

    // Record op-acks as the SDK receives them
    const siteFrame = (await (await page.locator('iframe#live-preview-iframe').elementHandle())!.contentFrame())!
    const readAcks = () => siteFrame.evaluate(() => (window as unknown as { __pveAcks: unknown[] }).__pveAcks)
    await siteFrame.evaluate(() => {
      const acks: unknown[] = []
      ;(window as unknown as { __pveAcks: unknown[] }).__pveAcks = acks
      window.addEventListener('message', (event: MessageEvent<{ payload?: unknown; type?: string }>) => {
        if (event.data?.type === 'payload-visual-editor:op-ack') {
          acks.push(event.data.payload)
        }
      })
    })

    const chip = await hoverRowChip(frame, '[data-pve-block-type="hero"]')
    await chip.locator('[data-pve-chip-action="add-below"]').click()
    const drawer = page.locator('.drawer__content', { has: page.locator('button.thumbnail-card') })
    await expect(drawer).toBeVisible()
    // The drawer's own close button: Escape depends on which frame has focus,
    // and Firefox keeps it in the iframe after the chip click
    await page.locator('.drawer__header__close').click()
    await expect(drawer).toBeHidden()

    await expect.poll(readAcks).toEqual([expect.objectContaining({ error: 'cancelled', ok: false })])
    await expect(frame.locator('[data-pve-container="layout"] [data-pve-row]')).toHaveCount(2)
  })

  test('chip duplicate clones the row', async ({ page }) => {
    await login(page, 'dev@payloadcms.com')
    const { frame } = await openTestPage(page)

    const chip = await hoverRowChip(frame, '[data-pve-block-type="hero"]')
    await chip.locator('[data-pve-chip-action="duplicate"]').click()

    const heroes = frame.locator('[data-pve-block-type="hero"]')
    await expect(heroes).toHaveCount(2)
    await expect(heroes.nth(1).locator('h1')).toHaveText('E2E hero')
  })

  test('chip remove confirms first; an emptied container gets an add affordance', async ({ page }) => {
    await login(page, 'dev@payloadcms.com')
    const { frame } = await openTestPage(page)

    let chip = await hoverRowChip(frame, '[data-pve-block-type="cta"]')
    await chip.locator('[data-pve-chip-action="remove"]').click()
    const confirm = page.locator('.confirmation-modal')
    await expect(confirm).toContainText('Are you sure you want to remove this Cta?')
    await confirm.getByRole('button', { name: 'Remove' }).click()
    await expect(frame.locator('[data-pve-block-type="cta"]')).toHaveCount(0)

    const layoutRows = frame.locator('[data-pve-container="layout"] [data-pve-row]')
    chip = await hoverRowChip(frame, '[data-pve-block-type="hero"]')
    await chip.locator('[data-pve-chip-action="remove"]').click()
    await page.locator('.confirmation-modal').getByRole('button', { name: 'Remove' }).click()
    await expect(layoutRows).toHaveCount(0)

    // Empty container → persistent add affordance → native picker → new row
    const addButton = frame.locator('[data-pve-empty-add]')
    await expect(addButton).toBeVisible()
    await addButton.click()
    const heroCard = page.locator('button.thumbnail-card', { hasText: 'Hero' })
    await expect(heroCard).toBeVisible()
    await heroCard.click()
    await expect(layoutRows).toHaveCount(1)
  })

  test('cancelling the remove confirmation keeps the row', async ({ page }) => {
    await login(page, 'dev@payloadcms.com')
    const { frame } = await openTestPage(page)

    const chip = await hoverRowChip(frame, '[data-pve-block-type="cta"]')
    await chip.locator('[data-pve-chip-action="remove"]').click()
    await page.locator('.confirmation-modal').getByRole('button', { name: 'Cancel' }).click()
    await expect(frame.locator('[data-pve-block-type="cta"]')).toHaveCount(1)
  })

  test('undo restores a removed row with its content; redo removes it again', async ({ page }) => {
    await login(page, 'dev@payloadcms.com')
    const { frame, id } = await openTestPage(page)
    const undo = page.getByRole('button', { exact: true, name: 'Undo' })
    const redo = page.getByRole('button', { exact: true, name: 'Redo' })
    await expect(undo).toBeDisabled()

    const chip = await hoverRowChip(frame, '[data-pve-block-type="cta"]')
    await chip.locator('[data-pve-chip-action="remove"]').click()
    await page.locator('.confirmation-modal').getByRole('button', { name: 'Remove' }).click()
    const cta = frame.locator('[data-pve-block-type="cta"]')
    await expect(cta).toHaveCount(0)

    await undo.click()
    await expect(cta).toHaveCount(1)
    await expect(cta).toContainText('E2E button')
    await expect(frame.locator('[data-pve-container="layout"] [data-pve-row]').nth(1)).toHaveAttribute(
      'data-pve-block-type',
      'cta',
    )
    // The restored row is real form data: autosave writes it back to the draft
    await expect
      .poll(async () => {
        const response = await page.request.get(`/api/pages/${id}?draft=true&depth=0`)
        const { layout } = (await response.json()) as { layout: { blockType: string; label?: string }[] }
        return layout.map((block) => block.label ?? block.blockType)
      })
      .toEqual(['hero', 'E2E button'])

    await redo.click()
    await expect(cta).toHaveCount(0)
    await expect(redo).toBeDisabled()
  })

  test('undo reverts a drag-reorder and a duplicate, newest first', async ({ page }) => {
    await login(page, 'dev@payloadcms.com')
    const { frame } = await openTestPage(page)
    const rows = frame.locator('[data-pve-container="layout"] [data-pve-row]')

    let chip = await hoverRowChip(frame, '[data-pve-block-type="hero"]')
    const handleBox = (await chip.locator('[data-pve-chip-action="drag"]').boundingBox())!
    const ctaBox = (await frame.locator('[data-pve-block-type="cta"]').boundingBox())!
    await page.mouse.move(handleBox.x + handleBox.width / 2, handleBox.y + handleBox.height / 2)
    await page.mouse.down()
    await page.mouse.move(ctaBox.x + 20, ctaBox.y + ctaBox.height - 2, { steps: 8 })
    await page.mouse.up()
    await expect(rows.first()).toHaveAttribute('data-pve-block-type', 'cta')

    chip = await hoverRowChip(frame, '[data-pve-block-type="cta"]')
    await chip.locator('[data-pve-chip-action="duplicate"]').click()
    await expect(rows).toHaveCount(3)

    const undo = page.getByRole('button', { exact: true, name: 'Undo' })
    await undo.click()
    await expect(rows).toHaveCount(2)
    await undo.click()
    await expect(rows.first()).toHaveAttribute('data-pve-block-type', 'hero')
    await expect(undo).toBeDisabled()
  })

  test('undo/redo shortcuts work from the page and from the admin', async ({ page }) => {
    await login(page, 'dev@payloadcms.com')
    const { frame } = await openTestPage(page)
    const rows = frame.locator('[data-pve-container="layout"] [data-pve-row]')

    const chip = await hoverRowChip(frame, '[data-pve-block-type="cta"]')
    await chip.locator('[data-pve-chip-action="duplicate"]').click()
    await expect(rows).toHaveCount(3)

    // Focus is in the iframe after the chip click: the SDK forwards the chord
    await page.keyboard.press('ControlOrMeta+z')
    await expect(rows).toHaveCount(2)

    // Back in the admin, outside any text field
    await page
      .locator('.doc-header, .document-fields')
      .first()
      .click({ position: { x: 4, y: 4 } })
    await page.keyboard.press('ControlOrMeta+Shift+z')
    await expect(rows).toHaveCount(3)
  })

  test('drag handle reorders rows with a drop indicator', async ({ page }) => {
    await login(page, 'dev@payloadcms.com')
    const { frame } = await openTestPage(page)

    const chip = await hoverRowChip(frame, '[data-pve-block-type="hero"]')
    const handle = chip.locator('[data-pve-chip-action="drag"]')
    const handleBox = (await handle.boundingBox())!
    const ctaBox = (await frame.locator('[data-pve-block-type="cta"]').boundingBox())!

    await page.mouse.move(handleBox.x + handleBox.width / 2, handleBox.y + handleBox.height / 2)
    await page.mouse.down()
    await page.mouse.move(ctaBox.x + 20, ctaBox.y + ctaBox.height - 2, { steps: 8 })
    await expect(frame.locator('[data-pve-drop-indicator]')).toBeVisible()
    await page.mouse.up()

    await expect(frame.locator('[data-pve-drop-indicator]')).toBeHidden()
    await expect(frame.locator('[data-pve-container="layout"] [data-pve-row]').first()).toHaveAttribute(
      'data-pve-block-type',
      'cta',
    )
  })

  test('SSR mode shows a pending shimmer until the refreshed page lands', async ({ page }) => {
    await login(page, 'dev@payloadcms.com')
    // The ssr- slug prefix routes Live Preview through /ssr-mode (RefreshRouteOnSave)
    const { frame } = await openTestPage(page, 'ssr-e2e')

    const chip = await hoverRowChip(frame, '[data-pve-block-type="hero"]')
    await chip.locator('[data-pve-chip-action="duplicate"]').click()

    // No instant data stream in SSR mode: the shimmer bridges autosave + refresh
    await expect(frame.locator('[data-pve-pending]')).toBeVisible({ timeout: 5_000 })
    await expect(frame.locator('[data-pve-block-type="hero"]')).toHaveCount(2, { timeout: 15_000 })
    await expect(frame.locator('[data-pve-pending]')).toHaveCount(0)
  })

  // Dedicated view via render-document, top toolbar, doc-switch drawers
  test('unauthenticated users are redirected from the dedicated view to login', async ({ page }) => {
    await page.goto('/admin/visual-editor/pages/1')
    await page.waitForURL('**/admin/login?redirect=*')
  })

  test('the stock edit view links into the dedicated view', async ({ page }) => {
    await login(page, 'dev@payloadcms.com')
    const id = await createTestPage(page, 'e2e-entry')
    await page.goto(`/admin/collections/pages/${id}`)

    const entry = page.getByRole('link', { name: 'Open visual editor' })
    await expect(entry).toBeVisible({ timeout: 15_000 })
    await entry.click()
    await page.waitForURL(`**/admin/visual-editor/pages/${id}`)
  })

  test('dedicated view hosts the full editor behind a bare toolbar shell', async ({ page }) => {
    await login(page, 'dev@payloadcms.com')
    const id = await createTestPage(page, 'e2e-view')
    await page.goto(`/admin/visual-editor/pages/${id}`)

    // Live preview is forced on and edit mode auto-enabled
    const frame = page.frameLocator('iframe#live-preview-iframe')
    await expect(frame.locator('h1')).toContainText('E2E hero', { timeout: 20_000 })
    await expect(frame.locator('[data-pve-overlay]')).toHaveCount(1, { timeout: 15_000 })
    await expect(page.locator('.doc-header')).toBeHidden()

    // In-place edits go into the same form the hidden layout panel shows
    const heading = frame.locator('[data-pve-field="layout.0.heading"]')
    await heading.dblclick()
    await expect(heading).toHaveAttribute('contenteditable', /.+/)
    await page.keyboard.press('End')
    await page.keyboard.type(' in view')
    await page.keyboard.press('Enter')

    // The layout panel starts hidden (popover editing is primary) and toggles
    await expect(page.locator('.collection-edit__main')).toBeHidden()
    await page.getByRole('button', { name: 'Show layout' }).click()
    await expect(page.locator('.collection-edit__main')).toBeVisible()
    await expect(page.locator('#field-layout__0__heading')).toHaveValue('E2E hero in view')
    await page.getByRole('button', { name: 'Hide layout' }).click()
    await expect(page.locator('.collection-edit__main')).toBeHidden()

    // Exit returns to the stock edit view
    await page.getByRole('link', { name: 'Exit' }).click()
    await page.waitForURL(`**/admin/collections/pages/${id}`)
  })

  test('dedicated view publishes block ops through the toolbar', async ({ page }) => {
    await login(page, 'dev@payloadcms.com')
    const id = await createTestPage(page, 'e2e-view-publish')
    await page.goto(`/admin/visual-editor/pages/${id}`)

    const frame = page.frameLocator('iframe#live-preview-iframe')
    await expect(frame.locator('[data-pve-overlay]')).toHaveCount(1, { timeout: 20_000 })

    const chip = await hoverRowChip(frame, '[data-pve-block-type="hero"]')
    await chip.locator('[data-pve-chip-action="duplicate"]').click()
    await expect(frame.locator('[data-pve-block-type="hero"]')).toHaveCount(2)

    await page.getByRole('button', { name: 'Publish changes' }).click()
    await expect(page.locator('.payload-toast-container')).toContainText(/updated successfully/i)
    expect(await publishedLayout(page, id)).toEqual(['hero', 'hero', 'cta'])
  })

  test('double-clicking a header region opens the global in a doc-switch drawer', async ({ page }) => {
    await login(page, 'dev@payloadcms.com')
    const id = await createTestPage(page, 'e2e-doc-switch')
    await page.goto(`/admin/visual-editor/pages/${id}`)

    const frame = page.frameLocator('iframe#live-preview-iframe')
    await expect(frame.locator('[data-pve-overlay]')).toHaveCount(1, { timeout: 20_000 })

    // Hover names the other document; double-click opens it in a drawer
    const navLabel = frame.locator('[data-pve-scope="global:header"] [data-pve-field="navItems.0.label"]')
    await navLabel.hover()
    await expect(frame.locator('[data-pve-hover-label]')).toHaveText('Site header')
    await navLabel.dblclick()

    const drawer = page.locator('.drawer--is-open')
    const labelField = drawer.locator('#field-navItems__0__label')
    await expect(labelField).toBeVisible({ timeout: 15_000 })

    try {
      await labelField.fill('Client mode edited')
      await drawer.getByRole('button', { name: 'Save', exact: true }).click()
      await expect(page.locator('.payload-toast-container')).toContainText(/updated successfully/i)

      const response = await page.request.get('/api/globals/header?depth=0')
      const header = (await response.json()) as { navItems: { label: string }[] }
      expect(header.navItems[0]!.label).toBe('Client mode edited')

      await page.locator('.pve-doc-drawer__close').click()
      await expect(drawer).toHaveCount(0)
    } finally {
      // The header global is shared state — restore the seeded value (dev/seed.ts)
      await page.request.post('/api/globals/header', {
        data: {
          navItems: [
            { label: 'Home', url: '/client-mode/landing' },
            { label: 'About', url: '/client-mode/about' },
            { label: 'Blog', url: '/posts/designing-for-the-editor' },
            { label: 'Client mode', url: '/client-mode/home' },
            { label: 'SSR mode', url: '/ssr-mode/ssr-showcase' },
          ],
        },
      })
    }
  })

  // RenderFields popover on the shared Form context, render-field for server
  // components, upload/relationship drawer flows
  test('popover edits stream through the shared form to the preview', async ({ page }) => {
    await login(page, 'dev@payloadcms.com')
    const id = await createTestPage(page, 'e2e-popover')
    await page.goto(`/admin/visual-editor/pages/${id}`)

    const frame = page.frameLocator('iframe#live-preview-iframe')
    await expect(frame.locator('[data-pve-overlay]')).toHaveCount(1, { timeout: 20_000 })

    const popover = page.locator('.pve-popover')
    const openHeroPopover = async (): Promise<void> => {
      const chip = await hoverRowChip(frame, '[data-pve-block-type="hero"]')
      await chip.locator('[data-pve-chip-action="edit"]').click()
      await expect(popover).toBeVisible()
    }
    await openHeroPopover()

    // Same Form context: typing streams straight into the live preview
    const input = popover.locator('#field-layout__0__heading')
    await input.fill('Popover edited')
    await expect(frame.locator('h1')).toHaveText('Popover edited')

    // Double-clicking a text field swaps the popover for in-place editing
    const label = frame.locator('[data-pve-field="layout.1.label"]')
    await label.dblclick()
    await expect(popover).toHaveCount(0)
    await expect(label).toHaveAttribute('contenteditable', /.+/)
    await page.keyboard.press('Escape')
    await expect(label).not.toHaveAttribute('contenteditable')

    // Escape closes the popover and releases the page-side selection lock
    await openHeroPopover()
    await page.keyboard.press('Escape')
    await expect(popover).toHaveCount(0)
    await expect(frame.locator('[data-pve-locked-box]')).toBeHidden()

    // Clicking unmarked page space closes it from the iframe side (deselect).
    // The header's padding carries only a scope attribute — no field region.
    await openHeroPopover()
    await frame.locator('header').click({ position: { x: 4, y: 4 } })
    await expect(popover).toHaveCount(0)
  })

  test('row popover edits the whole block, upload drawers included', async ({ page }) => {
    await login(page, 'dev@payloadcms.com')
    const id = await createTestPage(page, 'e2e-popover-row')
    await page.goto(`/admin/visual-editor/pages/${id}`)

    const frame = page.frameLocator('iframe#live-preview-iframe')
    await expect(frame.locator('[data-pve-overlay]')).toHaveCount(1, { timeout: 20_000 })

    // Double-clicking row padding (outside child fields) targets the row region
    await frame.locator('[data-pve-block-type="hero"]').dblclick({ position: { x: 8, y: 8 } })
    const popover = page.locator('.pve-popover')
    await expect(popover).toBeVisible()
    await expect(popover.locator('.pve-popover__title')).toHaveText('Hero')
    await expect(popover.locator('#field-layout__0__heading')).toBeVisible()
    await expect(popover.locator('#field-layout__0__subheading')).toBeVisible()

    // The block's upload field ships with its native drawer flow
    await popover.getByRole('button', { name: 'Choose from existing' }).click()
    const drawer = page.locator('.drawer--is-open')
    await expect(drawer).toBeVisible()

    // Escape while a drawer is open closes the drawer, not the popover
    await page.keyboard.press('Escape')
    await expect(drawer).toHaveCount(0)
    await expect(popover).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(popover).toHaveCount(0)
  })

  test('chip edit opens the row popover; chip show-in-layout reveals the isolated panel row', async ({ page }) => {
    await login(page, 'dev@payloadcms.com')
    const id = await createTestPage(page, 'e2e-chip-edit')
    await page.goto(`/admin/visual-editor/pages/${id}`)

    const frame = page.frameLocator('iframe#live-preview-iframe')
    await expect(frame.locator('[data-pve-overlay]')).toHaveCount(1, { timeout: 20_000 })

    // The chip's edit button is the pointer-free route to the row popover
    let chip = await hoverRowChip(frame, '[data-pve-block-type="hero"]')
    await chip.locator('[data-pve-chip-action="edit"]').click()
    const popover = page.locator('.pve-popover')
    await expect(popover).toBeVisible()
    await expect(popover.locator('.pve-popover__title')).toHaveText('Hero')
    await page.keyboard.press('Escape')
    await expect(popover).toHaveCount(0)

    // Show-in-layout opens the hidden panel with the row isolated: the target
    // expanded and focused, sibling rows collapsed
    await expect(page.locator('.collection-edit__main')).toBeHidden()
    chip = await hoverRowChip(frame, '[data-pve-block-type="cta"]')
    await chip.locator('[data-pve-chip-action="show-in-layout"]').click()
    await expect(page.locator('.collection-edit__main')).toBeVisible()
    await expect(page.locator('#field-layout__1__label')).toBeVisible()
    await expect(page.locator('#field-layout__0__heading')).toBeHidden()
  })

  test('richText popover renders the server-rendered Lexical editor', async ({ page }) => {
    await login(page, 'dev@payloadcms.com')
    const id = await createTestPage(page, 'e2e-popover-rich', [
      { blockType: 'hero', heading: 'E2E hero', subheading: 'Rich text fixture' },
      { blockType: 'content', body: richTextValue('Rich text body') },
    ])
    await page.goto(`/admin/visual-editor/pages/${id}`)

    const frame = page.frameLocator('iframe#live-preview-iframe')
    await expect(frame.locator('[data-pve-overlay]')).toHaveCount(1, { timeout: 20_000 })

    await frame.locator('[data-pve-field="layout.1.body"]').dblclick()
    const popover = page.locator('.pve-popover')
    await expect(popover).toBeVisible()

    // Lexical only exists as a server-rendered custom component — its presence
    // proves the customComponents/render-field pipeline
    const editor = popover.locator('[data-lexical-editor="true"]')
    await expect(editor).toBeVisible({ timeout: 15_000 })
    await expect(editor).toContainText('Rich text body')

    await editor.click()
    await page.keyboard.press('End')
    await page.keyboard.type(' extended')
    await expect(frame.locator('[data-pve-field="layout.1.body"]')).toContainText('Rich text body extended')
  })

  // Save → published document correct — ops only touch the working draft
  // until the editor publishes, and publishing lands them verbatim.
  test('publishing after block ops lands them in the published document', async ({ page }) => {
    await login(page, 'dev@payloadcms.com')
    const { frame, id } = await openTestPage(page, 'e2e-publish')

    const chip = await hoverRowChip(frame, '[data-pve-block-type="hero"]')
    await chip.locator('[data-pve-chip-action="duplicate"]').click()
    await expect(frame.locator('[data-pve-block-type="hero"]')).toHaveCount(2)

    // The op autosaves to the draft; the published version is untouched
    expect(await publishedLayout(page, id)).toEqual(['hero', 'cta'])

    await page.getByRole('button', { name: 'Publish changes' }).click()
    await expect(page.locator('.payload-toast-container')).toContainText(/updated successfully/i)

    expect(await publishedLayout(page, id)).toEqual(['hero', 'hero', 'cta'])
  })
})
