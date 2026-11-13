// @vitest-environment jsdom
import { OverlayRenderer } from '@digitalvantage/payload-visual-editor-core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const host = (): HTMLElement => document.querySelector<HTMLElement>('[data-pve-overlay]')!

// MutationObserver callbacks run as microtasks
const flush = () => new Promise((resolve) => setTimeout(resolve, 0))

describe('overlay top layer', () => {
  let overlay: OverlayRenderer

  beforeEach(() => {
    document.body.innerHTML = '<dialog id="site-modal"><p>Modal content</p></dialog>'
    overlay = new OverlayRenderer()
  })

  afterEach(() => {
    overlay.unmount()
    vi.restoreAllMocks()
  })

  it('falls back to body + z-index without the Popover API', () => {
    overlay.mount()
    expect(host().parentElement).toBe(document.body)
    expect(host().hasAttribute('popover')).toBe(false)
    expect(host().style.getPropertyValue('z-index')).toBe('2147483000')
  })

  describe('with the Popover API', () => {
    let open: Set<Element>

    beforeEach(() => {
      open = new Set()
      // jsdom has no Popover API and no showModal(); model the state they would track
      HTMLElement.prototype.showPopover = vi.fn(function (this: HTMLElement) {
        open.add(this)
      })
      HTMLElement.prototype.hidePopover = vi.fn(function (this: HTMLElement) {
        open.delete(this)
      })
      const matches = Element.prototype.matches
      vi.spyOn(Element.prototype, 'matches').mockImplementation(function (this: Element, selector: string) {
        if (selector === ':popover-open') {
          return open.has(this)
        }
        if (selector === ':modal') {
          return this instanceof HTMLDialogElement && this.open
        }
        return matches.call(this, selector)
      })
    })

    afterEach(() => {
      delete (HTMLElement.prototype as Partial<HTMLElement>).showPopover
      delete (HTMLElement.prototype as Partial<HTMLElement>).hidePopover
    })

    it('shows the host as a manual popover', () => {
      overlay.mount()
      expect(host().getAttribute('popover')).toBe('manual')
      expect(open.has(host())).toBe(true)
    })

    it('moves into a modal dialog the site opens later, re-raised, and back out when it closes', async () => {
      overlay.mount()
      const dialog = document.getElementById('site-modal') as HTMLDialogElement
      const shows = vi.mocked(HTMLElement.prototype.showPopover)
      shows.mockClear()

      dialog.setAttribute('open', '')
      await flush()
      expect(host().parentElement).toBe(dialog)
      expect(shows).toHaveBeenCalled()
      expect(open.has(host())).toBe(true)

      dialog.removeAttribute('open')
      await flush()
      expect(host().parentElement).toBe(document.body)
    })

    it('re-raises above a site popover opened after it', () => {
      document.body.insertAdjacentHTML('beforeend', '<div id="site-popover" popover>Menu</div>')
      overlay.mount()
      const shows = vi.mocked(HTMLElement.prototype.showPopover)
      shows.mockClear()

      const toggle = new Event('toggle')
      Object.assign(toggle, { newState: 'open' })
      document.getElementById('site-popover')!.dispatchEvent(toggle)
      expect(shows).toHaveBeenCalledTimes(1)
      expect(host().parentElement).toBe(document.body)
    })

    it('comes back when the site removes the dialog it sat in', async () => {
      overlay.mount()
      const dialog = document.getElementById('site-modal') as HTMLDialogElement
      dialog.setAttribute('open', '')
      await flush()
      expect(host().parentElement).toBe(dialog)

      dialog.remove()
      await flush()
      expect(host().parentElement).toBe(document.body)
    })
  })
})
