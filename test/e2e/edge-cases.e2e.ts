/**
 * Schema shapes outside the main fixtures (dev/collections/EdgeCases.ts):
 * global blocks via blockReferences, unnamed wrappers inside blocks, a
 * container nested in a referenced block, a localized field, no drafts.
 * Every test provisions its own document, so the run is independent of
 * seed state.
 */
import type { Page } from '@playwright/test'

import { expect, test } from '../fixtures'

const login = async (page: Page): Promise<void> => {
  await page.goto('/admin/login')
  await page.fill('#field-email', 'dev@payloadcms.com')
  await page.fill('#field-password', 'test')
  await page.click('button[type="submit"]')
  await page.waitForURL('**/admin')
}

const createdIds: string[] = []

test.afterEach(async ({ page }) => {
  while (createdIds.length > 0) {
    await page.request.delete(`/api/edge-cases/${createdIds.pop()}`).catch(() => undefined)
  }
})

const createEdgeCase = async (page: Page, titles: { en: string; pl?: string }): Promise<string> => {
  const slug = `e2e-edge-${Date.now()}-${Math.floor(Math.random() * 1e6)}`
  const response = await page.request.post('/api/edge-cases?locale=en', {
    data: {
      layout: [
        {
          blockType: 'feature',
          cards: [{ blockType: 'card', title: 'First card' }],
          hidden: 'Collapsed text',
          left: 'Left text',
          note: 'Note text',
          right: 'Right text',
          style: { background: 'Navy' },
        },
      ],
      slug,
      title: titles.en,
    },
  })
  expect(response.ok()).toBe(true)
  const { doc } = (await response.json()) as { doc: { id: number | string } }
  const id = String(doc.id)
  createdIds.push(id)
  if (titles.pl) {
    const patch = await page.request.patch(`/api/edge-cases/${id}?locale=pl`, { data: { title: titles.pl } })
    expect(patch.ok()).toBe(true)
  }
  return id
}

// The admin persists the chosen locale in user preferences, so a test that
// switches locale would leak into the next one; pin it on every navigation.
const openInView = async (page: Page, id: string) => {
  await page.goto(`/admin/visual-editor/edge-cases/${id}?locale=en`)
  const frame = page.frameLocator('iframe#live-preview-iframe')
  await expect(frame.locator('[data-pve-overlay]')).toHaveCount(1, { timeout: 20_000 })
  return frame
}

test.describe('edge-case schemas', () => {
  test('fields inside a referenced block edit in place, wrappers included', async ({ page }) => {
    await login(page)
    const id = await createEdgeCase(page, { en: 'Edge in place' })
    const frame = await openInView(page, id)

    // The row label comes from the referenced block's config, not its slug
    await frame.locator('[data-pve-block-type="feature"]').hover({ position: { x: 8, y: 8 } })
    await expect(frame.locator('[data-pve-hover-label]')).toHaveText('Feature')
    // A field is named by its label from the config, in the admin's language, not by its name
    await frame.locator('[data-pve-field="layout.0.cards.0.title"]').hover()
    await expect(frame.locator('[data-pve-hover-label]')).toHaveText('Card title')

    // Each commit writes the field at its data path; saving proves where it landed
    const paths = [
      'layout.0.cards.0.title',
      'layout.0.hidden',
      'layout.0.left',
      'layout.0.note',
      'layout.0.style.background',
    ]
    for (const path of paths) {
      const region = frame.locator(`[data-pve-field="${path}"]`)
      await region.dblclick()
      await expect(region, path).toHaveAttribute('contenteditable', /.+/)
      await page.keyboard.press('End')
      await page.keyboard.type(' ok')
      await page.keyboard.press('Enter')
      await expect(region, path).not.toHaveAttribute('contenteditable')
    }
    await page.getByRole('button', { name: 'Save' }).click()
    await expect(page.locator('.payload-toast-container')).toContainText(/updated successfully/i)

    const response = await page.request.get(`/api/edge-cases/${id}?locale=en&depth=0`)
    const { layout } = (await response.json()) as { layout: Record<string, unknown>[] }
    expect(layout[0]).toMatchObject({
      cards: [{ title: 'First card ok' }],
      hidden: 'Collapsed text ok',
      left: 'Left text ok',
      note: 'Note text ok',
      style: { background: 'Navy ok' },
    })
  })

  test('text the page derives from a field falls back to the popover', async ({ page }) => {
    await login(page)
    const frame = await openInView(page, await createEdgeCase(page, { en: 'Edge derived' }))

    await frame.getByTestId('derived-title').dblclick()
    const popover = page.locator('.pve-popover')
    await expect(popover.locator('#field-title')).toHaveValue('Edge derived')
    await expect(frame.getByTestId('derived-title')).not.toHaveAttribute('contenteditable')
  })

  test('outside the dedicated view, derived text falls back to the fields panel', async ({ page }) => {
    await login(page)
    const id = await createEdgeCase(page, { en: 'Edge derived' })
    await page.goto(`/admin/collections/edge-cases/${id}?locale=en`)
    const toggler = page.locator('#live-preview-toggler')
    await toggler.waitFor()
    if (!(await toggler.evaluate((el) => el.classList.contains('live-preview-toggler--active')))) {
      await toggler.click()
    }
    const frame = page.frameLocator('iframe#live-preview-iframe')
    const editToggle = page.getByRole('button', { name: 'Edit on page' })
    await expect(editToggle).toBeEnabled({ timeout: 15_000 })
    await editToggle.click()
    await expect(frame.locator('[data-pve-overlay]')).toHaveCount(1, { timeout: 20_000 })

    await frame.getByTestId('derived-title').dblclick()
    await expect(page.locator('#field-title')).toBeFocused()
    await expect(frame.getByTestId('derived-title')).not.toHaveAttribute('contenteditable')
  })

  test('a page answer that arrives after edit mode went off and on again opens no editor', async ({ page }) => {
    await login(page)
    const id = await createEdgeCase(page, { en: 'Edge late' })
    await page.goto(`/admin/collections/edge-cases/${id}?locale=en`)
    const toggler = page.locator('#live-preview-toggler')
    await toggler.waitFor()
    if (!(await toggler.evaluate((el) => el.classList.contains('live-preview-toggler--active')))) {
      await toggler.click()
    }
    const frame = page.frameLocator('iframe#live-preview-iframe')
    const editToggle = page.getByRole('button', { name: 'Edit on page' })
    await expect(editToggle).toBeEnabled({ timeout: 15_000 })
    await editToggle.click()
    await expect(frame.locator('[data-pve-overlay]')).toHaveCount(1, { timeout: 20_000 })

    // Hold the admin's in-place requests on their way into the page
    await page.evaluate(() => {
      const target = document.querySelector<HTMLIFrameElement>('iframe#live-preview-iframe')!.contentWindow!
      const post = target.postMessage.bind(target)
      const held: (() => void)[] = []
      Object.assign(window, { held })
      target.postMessage = ((message: { type?: string }, targetOrigin: string) => {
        if (message?.type === 'payload-visual-editor:inline-edit') {
          held.push(() => post(message, targetOrigin))
        } else {
          post(message, targetOrigin)
        }
      }) as Window['postMessage']
    })
    await frame.getByTestId('derived-title').dblclick()
    await expect.poll(() => page.evaluate(() => (window as unknown as { held: unknown[] }).held.length)).toBe(1)

    // Edit mode goes off and on again; then the page gets the request, which
    // its selection reset turned stale, and cannot edit in place
    await page.getByRole('button', { name: 'Editing on page' }).click()
    await editToggle.click()
    await expect(page.getByRole('button', { name: 'Editing on page' })).toBeVisible()
    await page.evaluate(() => {
      const answers: unknown[] = []
      Object.assign(window, { answers })
      window.addEventListener('message', (event) => {
        if ((event.data as { type?: string })?.type === 'payload-visual-editor:inline-edit-end') {
          answers.push(event.data)
        }
      })
      ;(window as unknown as { held: (() => void)[] }).held.forEach((release) => release())
    })
    await expect.poll(() => page.evaluate(() => (window as unknown as { answers: unknown[] }).answers.length)).toBe(1)
    // Outside the dedicated view the fallback is the fields panel
    await expect(page.locator('#field-title')).not.toBeFocused()
  })

  test('adding to a container nested in a referenced block opens the block picker', async ({ page }) => {
    await login(page)
    const frame = await openInView(page, await createEdgeCase(page, { en: 'Edge add' }))

    await frame.locator('[data-pve-block-type="card"]').hover({ position: { x: 4, y: 4 } })
    const chip = frame.locator('[data-pve-chip]')
    await expect(chip).toBeVisible()
    await chip.locator('[data-pve-chip-action="add-below"]').click()

    const cardOption = page.locator('button.thumbnail-card', { hasText: 'Card' })
    await expect(cardOption).toBeVisible()
    await cardOption.click()
    await expect(frame.locator('[data-pve-container="layout.0.cards"] [data-pve-row]')).toHaveCount(2)
  })

  test('a collection without drafts saves edits straight to the document', async ({ page }) => {
    await login(page)
    const id = await createEdgeCase(page, { en: 'Edge before' })
    const frame = await openInView(page, id)

    const title = frame.locator('h1')
    await title.dblclick()
    await expect(title).toHaveAttribute('contenteditable', /.+/)
    await page.keyboard.press('ControlOrMeta+a')
    await page.keyboard.type('Edge after')
    await page.keyboard.press('Enter')
    await expect(title).toHaveText('Edge after')
    await expect(frame.getByTestId('derived-title')).toHaveText('Edge case: Edge after')

    await page.getByRole('button', { name: 'Save' }).click()
    await expect(page.locator('.payload-toast-container')).toContainText(/updated successfully/i)
    const response = await page.request.get(`/api/edge-cases/${id}?locale=en&depth=0`)
    expect(((await response.json()) as { title: string }).title).toBe('Edge after')
  })

  test('the locale switcher re-renders the preview in the chosen locale', async ({ page }) => {
    await login(page)
    const frame = await openInView(page, await createEdgeCase(page, { en: 'Edge English', pl: 'Edge Polski' }))
    await expect(frame.locator('h1')).toHaveText('Edge English')

    await page.getByRole('combobox', { name: 'Locale' }).selectOption('pl')
    await expect(frame.locator('h1')).toHaveText('Edge Polski', { timeout: 20_000 })
  })
})
