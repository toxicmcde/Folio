import { errorText } from '../shared.ts'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { de } from '../src/de.ts'
import { en } from '../src/en.ts'
import { translator, type Key } from '../src/i18n.ts'

test('Both languages define the same messages and placeholders', () => {
  assert.deepEqual(Object.keys(de).sort(), Object.keys(en).sort())
  const placeholders = (s: string) => s.match(/\{\w+\}/g)?.sort()
  for (const key of Object.keys(de) as Key[]) {
    assert.ok(de[key] && en[key])
    assert.deepEqual(placeholders(de[key]), placeholders(en[key]), key)
  }
})

test('Parameters are formatted in the UI language and inserted only once', () => {
  const limits = { count: 8, size: 12 }
  assert.equal(translator('de')('uploadLimit', limits), 'Bis zu 8 Dateien mit je 12 MiB.')
  assert.equal(translator('en')('uploadLimit', limits), 'Up to 8 files at 12 MiB each.')
  assert.match(translator('en')('deleteChatWarning', { title: '$&{title}' }), /“\$&\{title\}”/)
})

test('Error codes localize numeric limits and hide unknown server details', () => {
  assert.match(errorText('de', 'errorTextLength'), /höchstens 240\.000 Zeichen/)
  assert.match(errorText('en', 'errorTextLength'), /up to 240,000 characters/)
  assert.equal(errorText('de', 'errorFileSize'), 'Datei zu groß (maximal 12 MiB).')
  assert.equal(errorText('en', 'errorFileSize'), 'File too large (maximum 12 MiB).')
  assert.equal(errorText('en', 'ENOENT /private/file'), en.errorServer)
  assert.equal(errorText('de', 'constructor'), de.errorServer)
})
