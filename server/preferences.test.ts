import { test } from 'node:test'
import assert from 'node:assert/strict'
import { defaults, standardTexts } from '../shared.ts'
import { changeLanguage } from '../src/preferences.ts'

const custom = {
  ...defaults,
  templates: [{ title: 'Custom', text: 'My template' }],
  uploadPrompt: 'My upload instructions',
}

test('Changing language preserves custom, empty and previously suggested texts by default', () => {
  for (const form of [custom, defaults, { ...custom, templates: [], uploadPrompt: '' }]) {
    assert.deepEqual(changeLanguage(form, 'en'), { ...form, lang: 'en' })
  }
})

test('Only selected sections are replaced, in the chosen language', () => {
  for (const lang of ['en', 'de'] as const) {
    const suggested = standardTexts(lang)
    for (const templates of [true, false]) {
      for (const uploadPrompt of [true, false]) {
        const next = changeLanguage(custom, lang, { templates, uploadPrompt })
        assert.deepEqual(next.templates, templates ? suggested.templates : custom.templates)
        assert.equal(next.uploadPrompt, uploadPrompt ? suggested.uploadPrompt : custom.uploadPrompt)
      }
    }
  }
  assert.equal(custom.templates[0].title, 'Custom')
  assert.equal(custom.uploadPrompt, 'My upload instructions')
})
