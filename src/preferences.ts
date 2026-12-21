import { standardTexts, type Settings } from '../shared.ts'
import type { Language } from './i18n.ts'

export type TextSections = { templates?: boolean; uploadPrompt?: boolean }

// Language alone never changes a saved text, even when it matches an old default.
export function changeLanguage(form: Settings, lang: Language, replace: TextSections = {}): Settings {
  const suggested = standardTexts(lang)
  return {
    ...form,
    lang,
    templates: replace.templates ? suggested.templates : form.templates,
    uploadPrompt: replace.uploadPrompt ? suggested.uploadPrompt : form.uploadPrompt,
  }
}

// Update untouched suggestions only while setting up a new installation.
export function setupLanguage(form: Settings, lang: Language, edited: TextSections): Settings {
  return changeLanguage(form, lang, {
    templates: !form.setupComplete && !edited.templates,
    uploadPrompt: !form.setupComplete && !edited.uploadPrompt,
  })
}

export function finishSetup(form: Settings, skip: TextSections = {}): Settings {
  return {
    ...form,
    setupComplete: true,
    templates: skip.templates ? [] : form.templates,
    uploadPrompt: skip.uploadPrompt ? '' : form.uploadPrompt,
  }
}
