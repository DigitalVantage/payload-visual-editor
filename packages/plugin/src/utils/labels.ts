/** The admin language a label is shown in, as Payload's `i18n` gives it. */
export type LabelLanguage = {
  fallbackLanguage?: false | string
  language: string
}

/**
 * A config label as the admin shows it, the way Payload's `getTranslation`
 * picks it: a string as is, a per-language object in the admin's language,
 * else its fallback language, else its first entry. Payload calls label
 * functions while building the client config, so none get here; `false`
 * (a hidden label) gives nothing.
 */
export const resolveLabel = (label: unknown, language?: LabelLanguage): string | undefined => {
  if (typeof label === 'string') {
    return label || undefined
  }
  if (!language || !label || typeof label !== 'object') {
    return undefined
  }
  const byLanguage = label as Record<string, unknown>
  const candidates = [
    byLanguage[language.language],
    language.fallbackLanguage ? byLanguage[language.fallbackLanguage] : undefined,
    ...Object.values(byLanguage),
  ]
  return candidates.find((candidate): candidate is string => typeof candidate === 'string' && candidate !== '')
}
