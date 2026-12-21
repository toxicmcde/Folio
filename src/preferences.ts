import { standardTexts, type Settings } from '../shared.ts'
import type { Language } from './i18n.ts'

export type Replacements = { templates?: boolean; uploadPrompt?: boolean }

// Language alone never changes a saved text, even when it matches an old default.
export function changeLanguage(form: Settings, lang: Language, replace: Replacements = {}): Settings {
  const suggested = standardTexts(lang)
  return {
    ...form,
    lang,
    templates: replace.templates ? suggested.templates : form.templates,
    uploadPrompt: replace.uploadPrompt ? suggested.uploadPrompt : form.uploadPrompt,
  }
}
