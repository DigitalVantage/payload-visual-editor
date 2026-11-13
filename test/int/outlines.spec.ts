// @vitest-environment jsdom
import { RegionOutlines } from '@digitalvantage/payload-visual-editor-core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

type Callback = (entries: Partial<IntersectionObserverEntry>[]) => void

describe('RegionOutlines near the viewport', () => {
  let callback: Callback
  let observed: Element[]
  let layer: HTMLElement
  let elements: HTMLElement[]

  beforeEach(() => {
    observed = []
    // jsdom has no IntersectionObserver; capture what the outlines hand it
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor(cb: Callback) {
          callback = cb
        }
        disconnect() {}
        observe(element: Element) {
          observed.push(element)
        }
        unobserve() {}
      },
    )
    document.body.innerHTML = '<div id="a"></div><div id="b"></div><div id="c"></div>'
    elements = [...document.body.querySelectorAll<HTMLElement>('div')]
    elements.forEach((element, index) => {
      element.getBoundingClientRect = vi.fn(() => new DOMRect(0, index * 100, 200, 50))
    })
    layer = document.createElement('div')
    document.body.appendChild(layer)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('measures only the elements the observer reports near the viewport', () => {
    const outlines = new RegionOutlines()
    outlines.mount(layer)
    outlines.setTargets(elements)
    outlines.setPersistent(true)
    expect(observed).toEqual(elements)
    const boxes = [...layer.querySelectorAll<HTMLElement>('[data-pve-outline]')]
    expect(boxes.map((box) => box.style.display)).toEqual(['none', 'none', 'none'])

    callback([
      { isIntersecting: true, target: elements[0] },
      { isIntersecting: true, target: elements[1] },
    ])
    expect(boxes.map((box) => box.style.display)).toEqual(['block', 'block', 'none'])
    expect(boxes[1]!.style.top).toBe('100px')

    vi.mocked(elements[2]!.getBoundingClientRect).mockClear()
    outlines.refresh()
    expect(elements[2]!.getBoundingClientRect).not.toHaveBeenCalled()

    // Scrolled away: hidden without being measured
    callback([{ isIntersecting: false, target: elements[0] }])
    expect(boxes[0]!.style.display).toBe('none')
    outlines.unmount()
  })
})
