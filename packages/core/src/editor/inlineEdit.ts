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
   * too: editing it would flatten them. Final line feeds the field value ends
   * in but the page does not show survive an edit (`keepHiddenEnd`).
   */
  start: (element: HTMLElement, request: InlineEditRequest) => boolean
}

const normalize = (text: string): string => text.replace(/\s+/g, ' ').trim()

const BLOCK_TAGS = new Set(['DIV', 'LI', 'P'])

/** Whether a node shows anything: text, a line break, or an element holding either. */
const hasContent = (node: Node): boolean =>
  node instanceof Text
    ? node.data !== ''
    : node instanceof HTMLBRElement || [...node.childNodes].some((child) => hasContent(child))

/**
 * The typed text, read from the DOM rather than from the rendering (innerText
 * applies CSS: it collapses spaces and follows `text-transform`). Line breaks
 * the browser inserted as "\n", `<br>` or block elements count as "\n", except
 * the caret placeholder browsers keep in an empty or trailing line: a `<br>`
 * (`a<br>`, `a<div><br></div>`) or a final "\n" (`a\n\n` in Chromium and
 * WebKit) with nothing after it before the end of the element or of its block.
 * The placeholder is the content of its line, not a break of its own; CSS
 * shows no line for it. An empty block holds no line.
 */
const typedText = (element: HTMLElement): string => {
  const endsLine = (start: Node): boolean => {
    let node = start
    for (;;) {
      for (let next = node.nextSibling; next; next = next.nextSibling) {
        if (hasContent(next)) {
          return false
        }
      }
      const parent = node.parentElement
      if (!parent) {
        return false
      }
      if (parent === element || BLOCK_TAGS.has(parent.tagName)) {
        return true
      }
      node = parent
    }
  }
  let text = ''
  // Whether the current line holds anything yet, and whether a block edge ends it
  let lineHasContent = false
  let blockEdge = false
  const startContent = (): void => {
    if (blockEdge && lineHasContent) {
      text += '\n'
      lineHasContent = false
    }
    blockEdge = false
  }
  const walk = (node: Node): void => {
    for (const child of node.childNodes) {
      if (child instanceof Text) {
        if (child.data === '') {
          continue
        }
        startContent()
        const placeholder = child.data.endsWith('\n') && endsLine(child)
        const data = placeholder ? child.data.slice(0, -1) : child.data
        text += data
        lineHasContent = placeholder || (data === '' ? lineHasContent : !data.endsWith('\n'))
      } else if (child instanceof HTMLBRElement) {
        startContent()
        if (endsLine(child)) {
          lineHasContent = true
        } else {
          text += '\n'
          lineHasContent = false
        }
      } else if (child instanceof HTMLElement) {
        const block = BLOCK_TAGS.has(child.tagName)
        blockEdge ||= block
        walk(child)
        blockEdge ||= block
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
 * The edited text of a multiline field, with the final line feeds the field
 * value ends in but the page never showed (CSS hides a trailing "\n"):
 * nobody could see or remove them, so an edit keeps them. Cleared text stays
 * empty, and line feeds only the page's markup holds are not the field's.
 */
const keepHiddenEnd = (read: string, originalRead: string, fieldValue: string): string => {
  const hiddenEnd = fieldValue.startsWith(originalRead) ? fieldValue.slice(originalRead.length) : ''
  return read !== '' && /^\n+$/.test(hiddenEnd) ? read + hiddenEnd : read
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
    /** The field value the admin sent, as opposed to the text the page rendered for it. */
    fieldValue: string
    multiline: boolean
    original: string
    /** The original text as `readValue` reads it: equal on commit means untouched. */
    originalRead: string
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
    const { element, fieldValue, multiline, original, originalRead, path, previousEditable, regionId, textNode } =
      active
    active = null
    element.removeEventListener('keydown', onKeyDown)
    element.removeEventListener('blur', onBlur)
    element.removeEventListener('paste', onPaste)
    element.removeEventListener('click', onClick)
    element.removeEventListener('dblclick', onDblClick)
    const read = outcome === 'commit' ? readValue(element, multiline) : originalRead
    let value = read
    if (read === originalRead) {
      // Untouched text keeps the field value as it was, placeholder line breaks included
      value = original
    } else if (multiline) {
      value = keepHiddenEnd(read, originalRead, fieldValue)
    }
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
      active = {
        element,
        fieldValue: value,
        multiline,
        original: textNode.data,
        originalRead: readValue(element, multiline),
        path,
        previousEditable,
        regionId,
        textNode,
      }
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
