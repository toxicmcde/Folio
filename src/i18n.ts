import { de } from './de.ts'
import { en } from './en.ts'

export type Language = 'de' | 'en'
export type Key = keyof typeof de
const messages: Record<Language, Record<Key, string>> = { de, en }

export function translator(lang: Language) {
  return (key: Key, params: Record<string, string | number> = {}) =>
    messages[lang][key].replace(/\{(\w+)\}/g, (_, name) => params[name].toLocaleString(lang))
}

const efforts = new Map<string, Key>([
  ['none', 'off'],
  ['minimal', 'effortMinimal'],
  ['low', 'effortLow'],
  ['medium', 'effortMedium'],
  ['high', 'effortHigh'],
  ['xhigh', 'effortExtraHigh'],
  ['max', 'effortMax'],
  ['ultra', 'effortUltra'],
  ['persistent', 'effortPersistent'],
  ['', 'automatic'],
])

export function effortName(lang: Language, value: string) {
  const key = efforts.get(value)
  return key ? translator(lang)(key) : value
}

export type ErrorCode = Extract<Key, `error${string}`>
export function isErrorCode(value: unknown): value is ErrorCode {
  return typeof value === 'string' && value.startsWith('error') && Object.hasOwn(de, value)
}
