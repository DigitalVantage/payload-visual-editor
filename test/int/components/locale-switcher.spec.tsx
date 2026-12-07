// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { LocaleSwitcher } from '../../../packages/plugin/dist/components/LocaleSwitcher/index.js'
import { config, locale } from './payload-internals.mock.js'

const router = vi.hoisted(() => ({ push: vi.fn() }))
// The plugin resolves `next` from its own package, not from the tests
const nextNavigation = vi.hoisted(async () => {
  const { createRequire } = await import('node:module')
  const { resolve } = await import('node:path')
  return createRequire(resolve(import.meta.dirname, '../../../packages/plugin/package.json')).resolve(
    'next/navigation.js',
  )
})

vi.mock('../../../packages/plugin/dist/internal/payload-internals.js', () => import('./payload-internals.mock.js'))
vi.mock(await nextNavigation, () => ({ useRouter: () => router }))

afterEach(() => {
  cleanup()
  config.localization = false
  locale.current = null
  window.history.replaceState(null, '', '/')
  vi.clearAllMocks()
})

describe('LocaleSwitcher', () => {
  it('renders nothing without localization', () => {
    const { container } = render(<LocaleSwitcher />)
    expect(container.innerHTML).toBe('')
  })

  it('shows the current locale and switches through the locale search param', () => {
    config.localization = {
      locales: [
        { code: 'en', label: 'English' },
        { code: 'pl', label: { en: 'Polish', pl: 'Polski' } },
      ],
    }
    locale.current = { code: 'en' }
    window.history.replaceState(null, '', '/admin/visual-editor/pages/1?locale=en&depth=1')
    render(<LocaleSwitcher />)
    const select = screen.getByRole<HTMLSelectElement>('combobox', { name: 'general:locale' })
    expect(select.value).toBe('en')
    expect(screen.getByRole('option', { name: 'Polish' })).toBeTruthy()

    fireEvent.change(select, { target: { value: 'pl' } })

    expect(router.push).toHaveBeenCalledExactlyOnceWith('/admin/visual-editor/pages/1?locale=pl&depth=1')
  })
})
