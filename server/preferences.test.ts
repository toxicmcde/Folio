import { test } from 'node:test'
import assert from 'node:assert/strict'
import { defaults, standardTexts } from '../shared.ts'
import { changeLanguage, setupLanguage, finishSetup } from '../src/preferences.ts'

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

test('First setup localizes untouched suggestions and keeps edits across back navigation', () => {
  const en = setupLanguage(defaults, 'en', {})
  assert.equal(en.templates[0].title, 'Analyze file')
  assert.match(en.uploadPrompt, /^Analyze/)
  const edited = { ...en, templates: custom.templates }
  const de = setupLanguage(edited, 'de', { templates: true })
  assert.equal(de.uploadPrompt, defaults.uploadPrompt)
  assert.deepEqual(de.templates, custom.templates)
  assert.deepEqual(finishSetup(de, { uploadPrompt: true }), { ...de, setupComplete: true, uploadPrompt: '' })
  assert.deepEqual(finishSetup(de, { templates: true }), { ...de, setupComplete: true, templates: [] })
  assert.equal(defaults.setupComplete, false)
  assert.equal(defaults.templates[0].title, 'Datei analysieren')
})

test('Reopening setup leaves the saved snapshot intact even if replacements are staged', () => {
  const saved = finishSetup(custom)
  const before = structuredClone(saved)
  const draft = changeLanguage(saved, 'en', { templates: true, uploadPrompt: true })
  assert.deepEqual(draft, { ...saved, ...standardTexts('en'), lang: 'en' })
  assert.deepEqual(saved, before)
  assert.deepEqual(finishSetup({ ...saved, model: 'new' }), { ...before, model: 'new' })
})
