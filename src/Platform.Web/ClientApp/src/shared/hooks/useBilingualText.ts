import { useCallback } from 'react'
import { useLanguage } from '@Utils/I18n'

export function useBilingualText() {
  const { locale } = useLanguage()
  return useCallback((zh: string, en: string) => locale === 'zh' ? zh : en, [locale])
}
