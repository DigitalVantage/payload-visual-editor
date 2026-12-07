// @vitest-environment jsdom
/**
 * In-place text editing on the page, end to end through the SDK: the admin's
 * `inline-edit` makes a field editable, the page reports `inline-edit-end`,
 * and the site renderer's text node survives every outcome.
 */
import type { createPveMessage, PveRegion } from '@digitalvantage/payload-visual-editor-core'
import type { MockInstance } from 'vitest'

import { initVisualEditing, PROTOCOL_VERSION } from '@digitalvantage/payload-visual-editor-core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const ADMIN_ORIGIN = 'http://admin.example.com'

const sendFromAdmin = (type: string, payload: unknown): void => {
  window.dispatchEvent(
    new MessageEvent('message', {
      data: { payload, sessionId: 'session-1', type: `payload-visual-editor:${type}`, version: PROTOCOL_VERSION },
      origin: ADMIN_ORIGIN,
    }),
  )
}

const helloPayload = {
  docs: [{ collection: 'pages', id: 'abc' }],
  editMode: true,
  labels: {},
  permissions: { canPublish: true, canSave: true, fields: {} },
}

type Message = ReturnType<typeof createPveMessage>

let teardown: (() => void) | undefined
let post: MockInstance<typeof window.postMessage>

const outgoing = (type: string): Message[] =>
  post.mock.calls
    .map(([message]) => message as Message)
    .filter((message) => message.type === `payload-visual-editor:${type}`)

const regionFor = (path: string): PveRegion => {
  const reported = outgoing('regions').at(-1)!.payload as { regions: PveRegion[] }
  return reported.regions.find((region) => region.path === path)!
}

const element = (path: string): HTMLElement => document.querySelector<HTMLElement>(`[data-pve-field="${path}"]`)!

/** Double-click on the page (→ `select`), then the admin's answer. */
const startEdit = (path: string, value: string, multiline = false, target = element(path)): HTMLElement => {
  target.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true }))
  sendFromAdmin('inline-edit', { multiline, path, regionId: regionFor(path).regionId, value })
  return target
}

const press = (target: HTMLElement, key: string, init: KeyboardEventInit = {}): KeyboardEvent => {
  const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key, ...init })
  target.dispatchEvent(event)
  return event
}

const lastEnd = () => outgoing('inline-edit-end').at(-1)?.payload

beforeEach(() => {
  document.body.innerHTML = `
    <main data-pve-scope="collection:pages;id:abc">
      <h1 data-pve-field="title">Hello world</h1>
      <p data-pve-field="summary" style="white-space: pre-line; text-transform: uppercase">First  line</p>
      <p data-pve-field="flat">Flat text</p>
      <div data-pve-field="rich"><strong>Bold</strong> text</div>
    </main>
  `
  post = vi.spyOn(window, 'postMessage').mockImplementation(() => {})
  teardown = initVisualEditing({ serverURL: ADMIN_ORIGIN })
  sendFromAdmin('hello', helloPayload)
})

afterEach(() => {
  teardown?.()
  teardown = undefined
  post.mockRestore()
})

describe('in-place text editing', () => {
  it('advertises the capability in hello-ack', () => {
    expect(outgoing('hello-ack')[0]!.payload).toMatchObject({ inlineEdit: true })
  })

  it('commits on Enter into the same text node and reports the value', () => {
    const title = element('title')
    const textNode = title.firstChild as Text
    startEdit('title', 'Hello world')
    expect(title.getAttribute('contenteditable')).not.toBeNull()

    textNode.data = 'Hello there'
    const enter = press(title, 'Enter')

    expect(enter.defaultPrevented).toBe(true)
    expect(lastEnd()).toEqual({
      outcome: 'commit',
      path: 'title',
      regionId: regionFor('title').regionId,
      value: 'Hello there',
    })
    expect(title.hasAttribute('contenteditable')).toBe(false)
    expect(title.firstChild).toBe(textNode)
    expect(title.childNodes).toHaveLength(1)
  })

  it('puts the original text back on Escape and keeps the page selection', () => {
    const title = element('title')
    const textNode = title.firstChild as Text
    startEdit('title', 'Hello world')
    textNode.data = 'Scratch'
    title.append(document.createElement('br'))

    const escape = press(title, 'Escape')

    expect(escape.defaultPrevented).toBe(true)
    expect(lastEnd()).toMatchObject({ outcome: 'cancel', path: 'title' })
    expect(title.childNodes).toHaveLength(1)
    expect(title.firstChild).toBe(textNode)
    expect(textNode.data).toBe('Hello world')
    // The Escape stayed inside the field: no deselect went to the admin
    expect(outgoing('deselect')).toHaveLength(0)
  })

  it('commits on blur, and reports an unchanged text as a cancel', () => {
    const title = element('title')
    startEdit('title', 'Hello world')
    title.dispatchEvent(new FocusEvent('blur'))
    expect(lastEnd()).toMatchObject({ outcome: 'cancel' })
  })

  it('keeps line breaks in a multiline field the page displays them in', () => {
    const summary = element('summary')
    const textNode = summary.firstChild as Text
    startEdit('summary', 'First  line', true)

    textNode.data = 'First  line\nSecond line'
    const plainEnter = press(summary, 'Enter')
    expect(plainEnter.defaultPrevented).toBe(false)
    expect(outgoing('inline-edit-end')).toHaveLength(0)

    press(summary, 'Enter', { ctrlKey: true })
    expect(lastEnd()).toMatchObject({ outcome: 'commit', value: 'First  line\nSecond line' })
  })

  it('reads the typed text, not its rendering: double spaces and case survive an untouched blur', () => {
    const summary = element('summary')
    startEdit('summary', 'First  line', true)
    summary.dispatchEvent(new FocusEvent('blur'))
    expect(lastEnd()).toMatchObject({ outcome: 'cancel' })
  })

  it('counts line-break elements the browser inserted, and an empty line after a block', () => {
    const summary = element('summary')
    const textNode = summary.firstChild as Text
    startEdit('summary', 'First  line', true)
    textNode.data = 'First'
    const second = document.createElement('div')
    second.textContent = 'Second'
    summary.append(document.createElement('br'), 'line', second, document.createElement('br'))

    press(summary, 'Enter', { metaKey: true })

    expect(lastEnd()).toMatchObject({ outcome: 'commit', value: 'First\nline\nSecond\n' })
    expect(summary.childNodes).toHaveLength(1)
    expect(summary.firstChild).toBe(textNode)
  })

  // Shapes contenteditable="true" leaves behind (Chrome: Enter wraps the new line in a <div>)
  it.each([
    ['an empty last line', 'First<div><br></div>', 'First\n'],
    ['two empty last lines', 'First<div><br></div><div><br></div>', 'First\n\n'],
    ['an empty line in between', 'First<div><br></div><div>Third</div>', 'First\n\nThird'],
    ['every line in a block', '<div>First</div><div><br></div><div>Third</div>', 'First\n\nThird'],
    ['text after a block', '<div>First</div>Second', 'First\nSecond'],
    ['line breaks as <br>', 'First<br><br>Third<br>', 'First\n\nThird'],
    ['an empty line after a block', '<div>First</div><br>', 'First\n'],
    ['an empty block', 'First<div></div>', 'First'],
    ['a placeholder ending inline markup', 'First<span> line<br></span>', 'First line'],
    ['a final line feed kept for the caret (Chromium, WebKit)', 'First\n\n', 'First\n'],
    ['a deleted last line', 'First\nSecond\n', 'First\nSecond'],
    ['a line feed before a <br> placeholder (Firefox)', 'First\n<br>', 'First\n'],
    ['a <br> followed only by empty markup', 'First<br><span></span><div></div>', 'First'],
  ])('reads %s as typed', (_shape, html, typed) => {
    const summary = element('summary')
    const textNode = summary.firstChild as Text
    startEdit('summary', 'First  line', true)
    summary.innerHTML = html

    press(summary, 'Enter', { ctrlKey: true })

    expect(lastEnd()).toMatchObject({ outcome: 'commit', value: typed })
    expect(summary.firstChild).toBe(textNode)
  })

  it('keeps a value ending in a line feed the page does not show when the text is untouched', () => {
    const summary = element('summary')
    const textNode = summary.firstChild as Text
    textNode.data = 'First line\n'
    startEdit('summary', 'First line\n', true)
    summary.dispatchEvent(new FocusEvent('blur'))

    expect(lastEnd()).toMatchObject({ outcome: 'cancel' })
    expect(textNode.data).toBe('First line\n')
  })

  it('keeps a final line feed the page does not show when the text is edited', () => {
    const summary = element('summary')
    const textNode = summary.firstChild as Text
    textNode.data = 'First line\n'
    startEdit('summary', 'First line\n', true)
    summary.textContent = 'First line edited\n'

    press(summary, 'Enter', { ctrlKey: true })

    expect(lastEnd()).toMatchObject({ outcome: 'commit', value: 'First line edited\n' })
    expect(summary.firstChild).toBe(textNode)
  })

  it('keeps a hidden final line feed after a visible empty last line too', () => {
    const summary = element('summary')
    const textNode = summary.firstChild as Text
    textNode.data = 'First\n\n'
    startEdit('summary', 'First\n\n', true)
    summary.textContent = 'Second\n\n'

    press(summary, 'Enter', { ctrlKey: true })

    expect(lastEnd()).toMatchObject({ outcome: 'commit', value: 'Second\n\n' })
    expect(summary.firstChild).toBe(textNode)
  })

  it('sends cleared text as empty, without the hidden final line feed', () => {
    const summary = element('summary')
    const textNode = summary.firstChild as Text
    textNode.data = 'First line\n'
    startEdit('summary', 'First line\n', true)
    summary.textContent = ''

    press(summary, 'Enter', { ctrlKey: true })

    expect(lastEnd()).toMatchObject({ outcome: 'commit', value: '' })
  })

  it('adds no line feed the field value lacks, though the page markup ends in one', () => {
    const summary = element('summary')
    const textNode = summary.firstChild as Text
    textNode.data = 'First line\n'
    startEdit('summary', 'First line', true)
    summary.textContent = 'First line edited\n'

    press(summary, 'Enter', { ctrlKey: true })

    expect(lastEnd()).toMatchObject({ outcome: 'commit', value: 'First line edited' })
  })

  it('never sends a line feed for a single-line field whose markup ends in one', () => {
    const title = element('title')
    const textNode = title.firstChild as Text
    textNode.data = 'Hello world\n'
    startEdit('title', 'Hello world')
    title.textContent = 'Hello there\n'

    press(title, 'Enter')

    expect(lastEnd()).toMatchObject({ outcome: 'commit', value: 'Hello there' })
  })

  it('blocks Shift+Enter in a single-line field without committing', () => {
    const title = element('title')
    startEdit('title', 'Hello world')
    const shiftEnter = press(title, 'Enter', { shiftKey: true })
    expect(shiftEnter.defaultPrevented).toBe(true)
    expect(outgoing('inline-edit-end')).toHaveLength(0)
  })

  it('pastes plain text when the browser has no plaintext-only editing', () => {
    const title = element('title')
    startEdit('title', 'Hello world')
    // jsdom, like an old engine, reports no plaintext-only support
    expect(title.getAttribute('contenteditable')).toBe('true')
    const range = document.createRange()
    range.selectNodeContents(title)
    window.getSelection()!.removeAllRanges()
    window.getSelection()!.addRange(range)
    const paste = new Event('paste', { bubbles: true, cancelable: true })
    Object.defineProperty(paste, 'clipboardData', { value: { getData: () => 'Pasted\nline' } })
    title.dispatchEvent(paste)

    expect(paste.defaultPrevented).toBe(true)
    press(title, 'Enter')
    expect(lastEnd()).toMatchObject({ outcome: 'commit', value: 'Pasted line' })
  })

  it('cancels when a re-render replaces the element being edited', async () => {
    const title = element('title')
    startEdit('title', 'Hello world')
    const fresh = title.cloneNode(true) as HTMLElement
    fresh.removeAttribute('contenteditable')
    title.replaceWith(fresh)

    await vi.waitFor(() => expect(lastEnd()).toMatchObject({ outcome: 'cancel', path: 'title' }))
  })

  it('drops an edit without a report when a new admin session starts', () => {
    const title = element('title')
    const textNode = title.firstChild as Text
    startEdit('title', 'Hello world')
    textNode.data = 'Half typed'

    sendFromAdmin('hello', helloPayload)

    expect(outgoing('inline-edit-end')).toHaveLength(0)
    expect(textNode.data).toBe('Hello world')
    expect(title.hasAttribute('contenteditable')).toBe(false)
  })

  it('refuses a multiline value whose line breaks the page does not display', () => {
    startEdit('flat', 'Flat\ntext', true)
    expect(lastEnd()).toMatchObject({ outcome: 'unsupported', path: 'flat' })
    expect(element('flat').hasAttribute('contenteditable')).toBe(false)
  })

  it('refuses elements with markup inside or text that is not the field value', () => {
    startEdit('rich', 'Bold text')
    expect(lastEnd()).toMatchObject({ outcome: 'unsupported', path: 'rich' })

    startEdit('title', 'Something else')
    expect(lastEnd()).toMatchObject({ outcome: 'unsupported', path: 'title' })
    expect(element('title').hasAttribute('contenteditable')).toBe(false)
  })

  it('edits the rendering the user double-clicked when a field renders twice', async () => {
    const copy = document.createElement('p')
    copy.setAttribute('data-pve-field', 'title')
    copy.textContent = 'Hello world'
    document.querySelector('main')!.append(copy)
    // The scanner picks the new element up on its debounced rescan: hovering it reports then
    await vi.waitFor(() => {
      copy.dispatchEvent(new Event('pointermove', { bubbles: true }))
      expect(outgoing('hover').at(-1)?.payload).toMatchObject({ path: 'title' })
    })

    startEdit('title', 'Hello world', false, copy)

    expect(copy.getAttribute('contenteditable')).not.toBeNull()
    expect(element('title').hasAttribute('contenteditable')).toBe(false)
  })

  it('refuses a region the user did not pick', () => {
    element('summary').dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true }))
    sendFromAdmin('inline-edit', {
      multiline: false,
      path: 'title',
      regionId: regionFor('title').regionId,
      value: 'Hello world',
    })
    expect(lastEnd()).toMatchObject({ outcome: 'unsupported' })
  })

  it('refuses a region id that does not match the path', () => {
    element('title').dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true }))
    sendFromAdmin('inline-edit', {
      multiline: false,
      path: 'title',
      regionId: regionFor('summary').regionId,
      value: 'Hello world',
    })
    expect(lastEnd()).toMatchObject({ outcome: 'unsupported' })
  })

  it('ends the edit without a report when edit mode turns off', () => {
    const title = element('title')
    const textNode = title.firstChild as Text
    startEdit('title', 'Hello world')
    textNode.data = 'Half typed'

    sendFromAdmin('edit-mode', { enabled: false })

    expect(outgoing('inline-edit-end')).toHaveLength(0)
    expect(title.hasAttribute('contenteditable')).toBe(false)
    expect(textNode.data).toBe('Hello world')
  })

  it('keeps clicks inside the edited text away from the page and from a link', () => {
    const title = element('title')
    startEdit('title', 'Hello world')
    const pageHandler = vi.fn()
    document.querySelector('main')!.addEventListener('click', pageHandler)
    document.querySelector('main')!.addEventListener('dblclick', pageHandler)
    const selects = outgoing('select').length
    const click = new MouseEvent('click', { bubbles: true, cancelable: true })
    title.dispatchEvent(click)
    const dblclick = new MouseEvent('dblclick', { bubbles: true, cancelable: true })
    title.dispatchEvent(dblclick)

    // The text keeps the click (no select, no page handler); a link would not be followed
    expect(click.defaultPrevented).toBe(true)
    expect(dblclick.defaultPrevented).toBe(false)
    expect(pageHandler).not.toHaveBeenCalled()
    expect(outgoing('select')).toHaveLength(selects)
    expect(title.getAttribute('contenteditable')).not.toBeNull()
  })
})
