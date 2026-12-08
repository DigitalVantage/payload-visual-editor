import type { PluginTranslationKey, PluginTranslations } from '../translations/index.js'
import type { LabelLanguage } from '../utils/labels.js'

import { useTranslation } from '../internal/payload-internals.js'

/** Payload's own keys the plugin reuses — already translated in every admin language. */
type PayloadTranslationKey = 'general:close' | 'general:locale' | 'general:remove'

export type PveTranslate = (
  key: PayloadTranslationKey | PluginTranslationKey,
  vars?: Record<string, number | string>,
) => string

/** Payload's `useTranslation`, narrowed to the keys the plugin uses, with the language config labels are shown in. */
export const usePveTranslation = (): { language: LabelLanguage; t: PveTranslate } => {
  const { i18n, t } = useTranslation<PluginTranslations, PluginTranslationKey>()
  return { language: { fallbackLanguage: i18n.fallbackLanguage, language: i18n.language }, t }
}
