import type { PveMessagePayloads } from '../protocol.js'

export type InlineEditOutcome = PveMessagePayloads['inline-edit-end']['outcome']

export type InlineEditRequest = PveMessagePayloads['inline-edit']

export type InlineEditDeps = {
  /** Reports how an edit ended; `value` only for a commit that changed the text. */
  onEnd: (end: PveMessagePayloads['inline-edit-end']) => void
}

export type InlineEdit = {
  /** Ends an edit in progress without reporting it (edit mode off, new admin session). */
  abort: () => void
  /** Whether `target` lies inside the element being edited. */
  contains: (target: EventTarget | null) => boolean
  /** The element is gone from the page (re-render, block op): cancel the edit. */
  dropIfDetached: () => void
  /**
   * Makes `element` editable in place. Refuses (false) unless the element holds
   * exactly one text node whose text is the field value: anything else (markup
   * inside, formatted or derived text) is not safe to edit as plain text. A
   * multiline value whose line breaks the page does not display is refused
   * too: editing it would flatten them.
   */
  start: (element: HTMLElement, request: InlineEditRequest) => boolean
}

const normalize = (text: string): string => text.replace(/\s+/g, ' ').trim()

const BLOCK_TAGS = new Set(['DIV', 'LI', 'P'])

/**
 * The typed text, read from the DOM rather than from the rendering (innerText
 * applies CSS: it collapses spaces and follows `text-transform`). Line breaks
 * the browser inserted as `<br>` or as block elements count as "\n". A `<br>`
 * that ends the element or one of its blocks is the caret placeholder browsers
 * keep in an empty or trailing line (`a<br>`, `a<div><br></div>`): it is the
 * content of its line, not a break of its own.
 */
const typedText = (element: HTMLElement): string => {
  const isPlaceholder = (br: HTMLBRElement): boolean => {
    const parent = br.parentElement
    return br === parent?.lastChild && (parent === element || BLOCK_TAGS.has(parent.tagName))
  }
  let text = ''
  // Whether the current line holds anything yet, and whether a block just closed it
  let lineHasContent = false
  let blockClosedLine = false
  const breakLine = (): void => {
    if (lineHasContent) {
      text += '\n'
    }
    lineHasContent = false
    blockClosedLine = false
  }
  const walk = (node: Node): void => {
    for (const child of node.childNodes) {
      if (child instanceof Text) {
        if (child.data === '') {
          continue
        }
        if (blockClosedLine) {
          breakLine()
        }
        text += child.data
        lineHasContent = !child.data.endsWith('\n')
      } else if (child instanceof HTMLBRElement) {
        if (isPlaceholder(child)) {
          lineHasContent = true
        } else {
          if (blockClosedLine) {
            breakLine()
          }
          text += '\n'
          lineHasContent = false
        }
      } else if (child instanceof HTMLElement) {
        const block = BLOCK_TAGS.has(child.tagName)
        if (block) {
          breakLine()
        }
        walk(child)
        if (block) {
          blockClosedLine = true
        }
      }
    }
  }
  walk(element)
  return text
}

/** Line breaks typed into the element survive only where CSS keeps them. */
const keepsLineBreaks = (element: HTMLElement): boolean =>
  /^(pre|pre-wrap|pre-line|break-spaces)$/.test(getComputedStyle(element).whiteSpace)

/** `plaintext-only` keeps typed and pasted text free of markup; older engines fall back to `true`. */
const makeEditable = (element: HTMLElement): void => {
  element.setAttribute('contenteditable', 'plaintext-only')
  if (element.contentEditable !== 'plaintext-only') {
    element.setAttribute('contenteditable', 'true')
  }
}

const placeCaret = (element: HTMLElement, point: InlineEditRequest['point']): void => {
  const selection = window.getSelection()
  if (!selection) {
    return
  }
  const range = document.createRange()
  // caretPositionFromPoint is the standard; Safari before 18.2 only has caretRangeFromPoint
  const position = point && document.caretPositionFromPoint?.(point.x, point.y)
  const legacy = point && !position ? document.caretRangeFromPoint?.(point.x, point.y) : null
  const caret = position
    ? { node: position.offsetNode, offset: position.offset }
    : legacy
      ? { node: legacy.startContainer, offset: legacy.startOffset }
      : null
  if (caret && element.contains(caret.node)) {
    range.setStart(caret.node, caret.offset)
  } else {
    range.selectNodeContents(element)
    range.collapse(false)
  }
  selection.removeAllRanges()
  selection.addRange(range)
}

/**
 * In-place editing of a plain-text field on the page. The element's text node
 * belongs to the site's renderer (React and others keep a reference to it), so
 * whatever the browser does to the DOM while typing is undone at the end: the
 * same text node is put back, holding the committed text. The renderer's next
 * update, from Live Preview, then lands on the node it knows.
 */
export const createInlineEdit = ({ onEnd }: InlineEditDeps): InlineEdit => {
  let active: null | {
    element: HTMLElement
    multiline: boolean
    original: string
    path: string
    previousEditable: null | string
    regionId: string
    textNode: Text
  } = null

  const readValue = (element: HTMLElement, multiline: boolean): string => {
    const text = typedText(element)
    return multiline ? text : text.replace(/\n+/g, ' ')
  }

  const finish = (outcome: 'abort' | 'cancel' | 'commit'): void => {
    if (!active) {
      return
    }
    const { element, multiline, original, path, previousEditable, regionId, textNode } = active
    active = null
    element.removeEventListener('keydown', onKeyDown)
    element.removeEventListener('blur', onBlur)
    element.removeEventListener('paste', onPaste)
    element.removeEventListener('click', onClick)
    element.removeEventListener('dblclick', onDblClick)
    const value = outcome === 'commit' ? readValue(element, multiline) : original
    if (previousEditable === null) {
      element.removeAttribute('contenteditable')
    } else {
      element.setAttribute('contenteditable', previousEditable)
    }
    textNode.data = value
    if (element.childNodes.length !== 1 || element.firstChild !== textNode) {
      element.replaceChildren(textNode)
    }
    window.getSelection()?.removeAllRanges()
    if (outcome === 'abort') {
      return
    }
    if (outcome === 'commit' && value !== original) {
      onEnd({ outcome: 'commit', path, regionId, value })
    } else {
      onEnd({ outcome: 'cancel', path, regionId })
    }
  }

  const onKeyDown = (event: KeyboardEvent): void => {
    // Page shortcuts (arrow navigation, Escape clearing the selection) must not see these
    event.stopPropagation()
    if (event.key === 'Escape') {
      event.preventDefault()
      finish('cancel')
      return
    }
    if (event.key === 'Enter' && !event.isComposing) {
      const commits = active?.multiline ? event.ctrlKey || event.metaKey : !event.shiftKey
      if (commits || !active?.multiline) {
        event.preventDefault()
      }
      if (commits) {
        finish('commit')
      }
    }
  }

  const onBlur = (): void => finish('commit')

  // Clicks place the caret or select a word. They must reach neither the
  // page's own handlers (a clickable card) nor a link the text sits in.
  const onClick = (event: MouseEvent): void => {
    event.preventDefault()
    event.stopPropagation()
  }
  const onDblClick = (event: MouseEvent): void => event.stopPropagation()

  // Only reached with contenteditable="true": plaintext-only pastes plain text itself
  const onPaste = (event: ClipboardEvent): void => {
    const text = event.clipboardData?.getData('text/plain')
    if (text === undefined) {
      return
    }
    event.preventDefault()
    const selection = window.getSelection()
    const range = selection?.rangeCount ? selection.getRangeAt(0) : null
    if (!range) {
      return
    }
    range.deleteContents()
    const node = document.createTextNode(active?.multiline ? text : text.replace(/\s*\n\s*/g, ' '))
    range.insertNode(node)
    range.setStartAfter(node)
    range.collapse(true)
  }

  return {
    abort: () => finish('abort'),
    contains: (target) => target instanceof Node && active !== null && active.element.contains(target),
    dropIfDetached: () => {
      if (active && !active.element.isConnected) {
        finish('cancel')
      }
    },
    start: (element, { path, point, regionId, value, ...request }) => {
      finish('commit')
      const textNode = element.childNodes.length === 1 ? element.firstChild : null
      const text = textNode instanceof Text ? textNode.data : ''
      if (!(textNode instanceof Text) || normalize(text) === '' || normalize(text) !== normalize(value)) {
        return false
      }
      const multiline = request.multiline && keepsLineBreaks(element)
      if (!multiline && /\n/.test(value)) {
        return false
      }
      const previousEditable = element.getAttribute('contenteditable')
      makeEditable(element)
      active = { element, multiline, original: textNode.data, path, previousEditable, regionId, textNode }
      element.addEventListener('keydown', onKeyDown)
      element.addEventListener('blur', onBlur)
      element.addEventListener('paste', onPaste)
      element.addEventListener('click', onClick)
      element.addEventListener('dblclick', onDblClick)
      element.focus({ preventScroll: true })
      placeCaret(element, point)
      return true
    },
  }
}
