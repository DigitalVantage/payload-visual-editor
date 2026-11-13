'use client'

import { useEffect, useRef, useState } from 'react'

import type { DiagnosticCheck, DiagnosticStatus } from '../../utils/diagnostics.js'

import { usePveTranslation } from '../../hooks/usePveTranslation.js'
import { Button } from '../../internal/payload-internals.js'

import '../VisualEditorScreen/styles.css'

const STATUS_MARK: Record<DiagnosticStatus, string> = {
  fail: '✕',
  info: 'i',
  ok: '✓',
  pending: '…',
  warn: '!',
}

/** Toolbar button with a panel listing what the setup checks found. */
export const SetupDiagnostics = ({ checks }: { checks: DiagnosticCheck[] }) => {
  const { t } = usePveTranslation()
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) {
      return
    }
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        setOpen(false)
      }
    }
    const onPointerDown = (event: PointerEvent): void => {
      if (!rootRef.current?.contains(event.target as Node)) {
        setOpen(false)
      }
    }
    document.addEventListener('keydown', onKeyDown)
    document.addEventListener('pointerdown', onPointerDown)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      document.removeEventListener('pointerdown', onPointerDown)
    }
  }, [open])

  return (
    <div className="pve-diagnostics" ref={rootRef}>
      <Button
        aria-expanded={open}
        buttonStyle="secondary"
        onClick={() => setOpen(!open)}
        size="small"
        tooltip={t('pluginVisualEditor:diagnosticsTooltip')}
      >
        <span className="pve-diagnostics__trigger">{t('pluginVisualEditor:diagnostics')}</span>
      </Button>
      {open ? (
        <div aria-label={t('pluginVisualEditor:diagnosticsTitle')} className="pve-diagnostics__panel" role="dialog">
          <div className="pve-diagnostics__title">{t('pluginVisualEditor:diagnosticsTitle')}</div>
          <ul className="pve-diagnostics__checks">
            {checks.map((check) => (
              <li className={`pve-diagnostics__check pve-diagnostics__check--${check.status}`} key={check.id}>
                <span aria-hidden className="pve-diagnostics__mark">
                  {STATUS_MARK[check.status]}
                </span>
                <span>{t(check.message, check.params)}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  )
}
