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
   * too: editing it would flatten them. The value an edit reports is the
   * field's, not the page's: typography the page adds for display and final
   * line feeds it does not show are handled by `committedValue`.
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

/** Puts back the `contenteditable` the element had before the edit. */
const restoreEditable = (element: HTMLElement, previousEditable: null | string): void => {
  if (previousEditable === null) {
    element.removeAttribute('contenteditable')
  } else {
    element.setAttribute('contenteditable', previousEditable)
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

/** A white-space character, by the same definition `normalize` uses to match the page's text to the field. */
const isSpace = (char: string | undefined): boolean => char !== undefined && /\s/.test(char)

/**
 * The most single-character insertions and deletions a diff looks for. A
 * diff's time grows with the text length times the number of changes and
 * its memory with the square of the changes, so a typical correction stays
 * cheap and this only caps a long rewrite.
 */
const MAX_DIFF_CHANGES = 1000

/**
 * A shortest edit script (Myers) between `a` and `b`, as the index of the
 * character of `b` each character of `a` is kept as (-1: not kept). Null when
 * the two differ by more than `MAX_DIFF_CHANGES` changes.
 */
const diffMatches = (a: string, b: string, same: (x: string, y: string) => boolean): Int32Array | null => {
  const matches = new Int32Array(a.length).fill(-1)
  const limit = Math.min(a.length + b.length, MAX_DIFF_CHANGES)
  const offset = limit + 1
  // furthest[offset + k]: the furthest index in `a` reached on diagonal k (index in `a` minus index in `b`)
  const furthest = new Int32Array(2 * limit + 3)
  // Each round's diagonals before it ran, from -changes - 1 at index 0: what the walk back needs
  const trace: Int32Array[] = []
  for (let changes = 0; changes <= limit; changes++) {
    trace.push(furthest.slice(offset - changes - 1, offset + changes + 2))
    for (let k = -changes; k <= changes; k += 2) {
      const down = k === -changes || (k !== changes && furthest[offset + k - 1] < furthest[offset + k + 1])
      let x = down ? furthest[offset + k + 1] : furthest[offset + k - 1] + 1
      let y = x - k
      while (x < a.length && y < b.length && same(a[x], b[y])) {
        x++
        y++
      }
      furthest[offset + k] = x
      if (x >= a.length && y >= b.length) {
        // Walk back through the recorded rounds, marking each diagonal run as kept
        for (let step = changes; step >= 0; step--) {
          const round = trace[step]
          const before = (diagonal: number): number => round[diagonal + step + 1]
          const diagonal = x - y
          const fromAbove = diagonal === -step || (diagonal !== step && before(diagonal - 1) < before(diagonal + 1))
          const previousDiagonal = fromAbove ? diagonal + 1 : diagonal - 1
          const startX = step === 0 ? 0 : before(previousDiagonal) + (fromAbove ? 0 : 1)
          while (x > startX && y > 0) {
            x--
            y--
            matches[x] = y
          }
          x = before(previousDiagonal)
          y = x - previousDiagonal
        }
        return matches
      }
    }
  }
  return null
}

/** A space that only changed kind while typing (browsers swap a no-break space for a plain one); never a line break. */
const sameOrSpaceKind = (x: string, y: string): boolean =>
  x === y || (isSpace(x) && isSpace(y) && x !== '\n' && y !== '\n')

/**
 * For each character of the text the page showed, the index of the character
 * of the edited text it is kept as (-1: not kept). The common start and end
 * are matched directly and only what lies between is diffed; a middle that
 * differs past the diff's reach counts as wholly replaced.
 */
const keptIndices = (shown: string, read: string): Int32Array => {
  let start = 0
  while (start < shown.length && start < read.length && sameOrSpaceKind(shown[start], read[start])) {
    start++
  }
  let end = 0
  while (
    end < shown.length - start &&
    end < read.length - start &&
    sameOrSpaceKind(shown[shown.length - 1 - end], read[read.length - 1 - end])
  ) {
    end++
  }
  const matches = new Int32Array(shown.length).fill(-1)
  for (let i = 0; i < start; i++) {
    matches[i] = i
  }
  diffMatches(shown.slice(start, shown.length - end), read.slice(start, read.length - end), sameOrSpaceKind)?.forEach(
    (index, i) => {
      matches[start + i] = index < 0 ? -1 : start + index
    },
  )
  for (let i = 0; i < end; i++) {
    matches[shown.length - 1 - i] = read.length - 1 - i
  }
  return matches
}

/**
 * How the text the page showed lines up with the field value. Both hold the
 * same characters other than white space (`normalize` checks that before an
 * edit starts), so those pair up in order. A run of white space pairs up
 * position by position with the field's run in the same place: extra page
 * characters are display only, extra field characters are hidden and stay
 * with the last page character of the run, or with the field's start or end
 * when the page shows no white space there.
 */
type Alignment = {
  /** Field characters before the first shown one, which the page trimmed. */
  hiddenStart: string
  /** Field characters the page left out of a white-space run, after that run's last shown character. */
  hiddenAfter: string[]
  /** Field characters after the last shown one, which the page trimmed. */
  hiddenEnd: string
  /** For each shown character, the field value character it shows (-1: display only). */
  shownInField: Int32Array
}

const spaceRunEnd = (text: string, from: number): number => {
  let end = from
  while (end < text.length && isSpace(text[end])) {
    end++
  }
  return end
}

/** Null when the two differ in more than white space. */
const alignShown = (shown: string, fieldValue: string): Alignment | null => {
  const shownInField = new Int32Array(shown.length).fill(-1)
  const hiddenAfter: string[] = []
  let hiddenStart = ''
  let hiddenEnd = ''
  let s = 0
  let f = 0
  while (s < shown.length || f < fieldValue.length) {
    const shownRunEnd = spaceRunEnd(shown, s)
    const fieldRunEnd = spaceRunEnd(fieldValue, f)
    const paired = Math.min(shownRunEnd - s, fieldRunEnd - f)
    for (let i = 0; i < paired; i++) {
      shownInField[s + i] = f + i
    }
    const hidden = fieldValue.slice(f + paired, fieldRunEnd)
    if (hidden !== '') {
      if (shownRunEnd > s) {
        hiddenAfter[shownRunEnd - 1] = hidden
      } else if (s === 0) {
        hiddenStart = hidden
      } else if (s === shown.length) {
        hiddenEnd = hidden
      } else {
        return null
      }
    }
    s = shownRunEnd
    f = fieldRunEnd
    if (s < shown.length || f < fieldValue.length) {
      if (shown[s] !== fieldValue[f]) {
        return null
      }
      shownInField[s] = f
      s++
      f++
    }
  }
  return { hiddenAfter, hiddenEnd, hiddenStart, shownInField }
}

/** What the page showed for a field when the edit started, and how that lines up with the field value. */
type EditedText = {
  alignment: Alignment
  /** The field value the admin sent, as opposed to the text the page rendered for it. */
  fieldValue: string
  multiline: boolean
  /** The original text as `readValue` reads it: equal on commit means untouched. */
  originalRead: string
}

/**
 * The value an edit commits to the field. What the page showed is the field
 * value plus typography the page adds for display, such as a no-break space
 * after a Polish one-letter word: none of that may reach the stored value.
 * A character diff of the edited text against the shown one finds what the
 * editor kept, a space that only changed kind included. Each kept character
 * goes back to the field value's own, and the last kept space of a run
 * brings the field's white space the page collapsed there; white space only
 * the page showed is dropped. Typed characters stay as typed, except a
 * no-break space, which browsers insert for a typed space at the end of a
 * line. What the page trimmed off either end of the field survives only while
 * that end of the text is untouched, nothing typed before the first or after
 * the last character; a multiline field keeps the final
 * line feeds its value ends in (CSS hides a trailing "\n") even after text
 * typed at the end; cleared text stays empty.
 */
const committedValue = (read: string, { alignment, fieldValue, multiline, originalRead }: EditedText): string => {
  const { hiddenAfter, hiddenEnd, hiddenStart, shownInField } = alignment
  const readInShown = new Int32Array(read.length).fill(-1)
  keptIndices(originalRead, read).forEach((readIndex, shownIndex) => {
    if (readIndex >= 0) {
      readInShown[readIndex] = shownIndex
    }
  })
  let value = ''
  for (let r = 0; r < read.length; r++) {
    const shown = readInShown[r]
    const field = shown >= 0 ? shownInField[shown] : -1
    if (field >= 0) {
      value += (r === 0 && shown === 0 ? hiddenStart : '') + fieldValue[field] + (hiddenAfter[shown] ?? '')
    } else if (shown < 0) {
      value += read[r] === '\u00A0' ? ' ' : read[r]
    }
    // A kept character the field does not hold is white space only the page showed: dropped
  }
  const endUntouched = read.length > 0 && readInShown[read.length - 1] === originalRead.length - 1
  return value !== '' && (endUntouched || (multiline && /^\n+$/.test(hiddenEnd))) ? value + hiddenEnd : value
}

/**
 * In-place editing of a plain-text field on the page. The element's text node
 * belongs to the site's renderer (React and others keep a reference to it), so
 * whatever the browser does to the DOM while typing is undone at the end: the
 * same text node is put back, holding the committed text. The renderer's next
 * update, from Live Preview, then lands on the node it knows.
 */
export const createInlineEdit = ({ onEnd }: InlineEditDeps): InlineEdit => {
  let active:
    | null
    | (EditedText & {
        element: HTMLElement
        original: string
        path: string
        previousEditable: null | string
        regionId: string
        textNode: Text
      }) = null

  const readValue = (element: HTMLElement, multiline: boolean): string => {
    const text = typedText(element)
    return multiline ? text : text.replace(/\n+/g, ' ')
  }

  const finish = (outcome: 'abort' | 'cancel' | 'commit'): void => {
    if (!active) {
      return
    }
    const edited = active
    const { element, fieldValue, multiline, original, originalRead, path, previousEditable, regionId, textNode } =
      edited
    active = null
    element.removeEventListener('keydown', onKeyDown)
    element.removeEventListener('blur', onBlur)
    element.removeEventListener('paste', onPaste)
    element.removeEventListener('click', onClick)
    element.removeEventListener('dblclick', onDblClick)
    const read = outcome === 'commit' ? readValue(element, multiline) : originalRead
    const touched = read !== originalRead
    const value = touched ? committedValue(read, edited) : fieldValue
    // Only a new field value gets re-rendered: anything else puts the page's own text back
    const changed = outcome === 'commit' && value !== fieldValue
    restoreEditable(element, previousEditable)
    textNode.data = changed ? read : original
    if (element.childNodes.length !== 1 || element.firstChild !== textNode) {
      element.replaceChildren(textNode)
    }
    window.getSelection()?.removeAllRanges()
    if (outcome === 'abort') {
      return
    }
    if (changed) {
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
      const originalRead = readValue(element, multiline)
      const alignment = alignShown(originalRead, value)
      if (!alignment) {
        restoreEditable(element, previousEditable)
        return false
      }
      active = {
        alignment,
        element,
        fieldValue: value,
        multiline,
        original: textNode.data,
        originalRead,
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
