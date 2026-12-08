/**
 * Stand-in for the plugin's `internal/payload-internals.js` choke point, the
 * only place the plugin imports `@payloadcms/ui` from. Specs mock that module
 * with this one, so the built components render without a Payload admin.
 *
 * Modals are an external store, like `@faceless-ui/modal`: `modals` opens and
 * closes them from a test the way a user or Payload would. `modals.close` is
 * what Escape does (`CLOSE_LATEST_MODAL`): it closes without any callback.
 * BlocksDrawer and ConfirmationModal close themselves in the same order as
 * their @payloadcms/ui 3.94 originals.
 */
import type { ReactNode } from 'react'

import { createContext, useSyncExternalStore } from 'react'
import { vi } from 'vitest'

const openSlugs = new Set<string>()
const listeners = new Set<() => void>()
let version = 0

const emit = (): void => {
  version++
  listeners.forEach((listener) => listener())
}

export const modals = {
  close: (slug: string): void => {
    openSlugs.delete(slug)
    emit()
  },
  isOpen: (slug: string): boolean => openSlugs.has(slug),
  open: (slug: string): void => {
    openSlugs.add(slug)
    emit()
  },
  /** Slugs currently open, for finding the generated ones. */
  openSlugs: (): string[] => [...openSlugs],
  reset: (): void => {
    openSlugs.clear()
    emit()
  },
}

export const useModal = () => {
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    () => version,
  )
  return {
    closeModal: modals.close,
    isModalOpen: modals.isOpen,
    oneModalIsOpen: openSlugs.size > 0,
    openModal: modals.open,
  }
}

/** Form API the block-op handler uses; specs replace the spies per test. */
export const form = {
  addFieldRow: vi.fn(),
  disabled: false,
  dispatchFields: vi.fn(),
  getFields: vi.fn(() => ({})),
  moveFieldRow: vi.fn(),
  removeFieldRow: vi.fn(),
  setModified: vi.fn(),
}
export const useForm = () => form

export const serverFunctions = {
  _internal_renderField: vi.fn(),
  renderDocument: vi.fn(),
}
export const useServerFunctions = () => serverFunctions

export const toast = { error: vi.fn(), success: vi.fn() }

export const documentDrawer = { isDrawerOpen: false, openDrawer: vi.fn() }
export const useDocumentDrawer = () => [() => <div data-testid="doc-drawer" />, null, documentDrawer] as const

export const config = { localization: false as unknown, routes: { admin: '/admin' } }
export const useConfig = () => ({ config })

export const locale: { current: null | { code: string } } = { current: null }
export const useLocale = () => locale.current

export const i18n = { fallbackLanguage: 'en', language: 'en' }

export const useTranslation = () => ({
  i18n,
  t: (key: string, vars?: Record<string, unknown>) => (vars ? `${key} ${JSON.stringify(vars)}` : key),
})

export const useFormFields = <T,>(selector: (state: [Record<string, unknown>]) => T): T => selector([{}])

type BlocksDrawerProps = {
  addRow: (index: number, blockType?: string) => void
  addRowIndex: number
  drawerSlug: string
}
export const BlocksDrawer = ({ addRow, addRowIndex, drawerSlug }: BlocksDrawerProps) =>
  modals.isOpen(drawerSlug) ? (
    <button
      onClick={() => {
        addRow(addRowIndex, 'hero')
        modals.close(drawerSlug)
      }}
      type="button"
    >
      pick hero
    </button>
  ) : null

type ConfirmationModalProps = { body?: ReactNode; modalSlug: string; onCancel: () => void; onConfirm: () => void }
export const ConfirmationModal = ({ body, modalSlug, onCancel, onConfirm }: ConfirmationModalProps) =>
  modals.isOpen(modalSlug) ? (
    <div>
      <p>{body}</p>
      <button
        onClick={() => {
          onConfirm()
          modals.close(modalSlug)
        }}
        type="button"
      >
        confirm
      </button>
      <button
        onClick={() => {
          modals.close(modalSlug)
          onCancel()
        }}
        type="button"
      >
        cancel
      </button>
    </div>
  ) : null

export const Drawer = ({ children, slug }: { children: ReactNode; slug: string }) =>
  modals.isOpen(slug) ? <div data-testid="drawer">{children}</div> : null

const Passthrough = ({ children }: { children?: ReactNode }) => <>{children}</>
export const ActionsProvider = Passthrough
export const BulkUploadProvider = Passthrough
export const EntityVisibilityProvider = Passthrough
export const Button = ({ children }: { children?: ReactNode }) => <button type="button">{children}</button>
export const FieldPathContext = createContext<null | string>(null)
export const LoadingOverlay = () => <div data-testid="loading" />
export const RenderFields = () => <input aria-label="field" />
export const ShimmerEffect = () => <div data-testid="shimmer" />
export const XIcon = () => <span>×</span>

const unused = (name: string) => () => {
  throw new Error(`${name} is not mocked`)
}
export const useDocumentDrawerContext = unused('useDocumentDrawerContext')
export const useDocumentInfo = unused('useDocumentInfo')
export const useLivePreviewContext = unused('useLivePreviewContext')
