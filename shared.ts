import { translator, isErrorCode, type ErrorCode, type Language } from './src/i18n.ts'

export const maxFiles = 8
export const maxMiB = 12

export type Model = {
  id: string
  name: string
  efforts: string[]
  defaultEffort: string
  isDefault: boolean
  images?: boolean
}
export type Limit = { name: string; usedPercent: number; resetsAt: number | null }
export type Status = { ready: boolean; error?: ErrorCode; models: Model[]; limits: Limit[] }
export type Usage = { input: number; output: number; total: number; context: number | null }
export type Upload = { id: string; name: string; size: number; kind: 'image' | 'text'; mime: string }
export type Settings = {
  setupComplete: boolean
  theme: 'light' | 'dark' | 'system'
  lang: Language
  model: string
  effort: string
  uploadPrompt: string
  templates: { title: string; text: string }[]
  ttl: number
}
export function draftMessage(text: string, draft: string[], uploadPrompt: string) {
  return text.trim() || (draft.length ? uploadPrompt.trim() : '')
}
export type Message = {
  id: string
  role: 'user' | 'assistant'
  text: string
  fileIds: string[]
  model?: string
  error?: ErrorCode
  usage?: Usage
  trimmed?: boolean
  edited?: boolean
  promptDeleted?: boolean
}
export function canRetry(messages: Message[]): boolean {
  const reply = messages.at(-1)
  return reply?.role === 'assistant' && !reply.promptDeleted && messages.at(-2)?.role === 'user'
}
export type Summary = {
  id: string
  title: string
  pinned: boolean
  archived: boolean
  updated: number
  expires: number | null
  running: boolean
}
export type Chat = Summary & {
  customTitle?: boolean
  model: string
  effort: string
  messages: Message[]
  files: Upload[]
  draft: string[]
}
export type Options = Pick<Chat, 'model' | 'effort'>
export type EventData =
  | { type: 'change'; id: string }
  | { type: 'delta'; id: string; mid: string; text: string; offset: number }
  | { type: 'settings' }
export function standardTexts(lang: Language) {
  const t = translator(lang)
  return {
    uploadPrompt: t('defaultPrompt'),
    templates: [
      { title: t('analyzeTitle'), text: t('analyzeText') },
      { title: t('solveTitle'), text: t('solveText') },
      { title: t('studyTitle'), text: t('studyText') },
    ],
  }
}

export const defaults: Settings = {
  setupComplete: false,
  lang: 'de',
  theme: 'system',
  model: '',
  effort: '',
  ttl: 0,
  ...standardTexts('de'),
}

export const maxChars = 240_000
export function errorText(lang: Language, code: unknown) {
  return translator(lang)(isErrorCode(code) ? code : 'errorServer', { size: maxMiB, chars: maxChars })
}
