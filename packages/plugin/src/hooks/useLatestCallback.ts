import { useCallback, useInsertionEffect, useRef } from 'react'

/**
 * A stable function that always runs the latest `fn`. For handlers called from
 * listeners and effects that must see current props/state without re-running
 * the effect that registered them (the bridge session must not restart on
 * every render). Never call the result during render.
 *
 * The ref is updated in an insertion effect: render stays pure, and insertion
 * effects run before every layout and passive effect, so listeners those
 * effects register already see the committed `fn`. Stands in for
 * `useEffectEvent`, which needs React 19.2 (the peer range starts at 19.0).
 */
export const useLatestCallback = <Args extends unknown[], Result>(
  fn: (...args: Args) => Result,
): ((...args: Args) => Result) => {
  const ref = useRef(fn)
  useInsertionEffect(() => {
    ref.current = fn
  })
  return useCallback((...args: Args) => ref.current(...args), [])
}
