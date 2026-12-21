export type Model = {
  id: string
  name: string
  efforts: string[]
  defaultEffort: string
  isDefault: boolean
  images?: boolean
}
export type Limit = { name: string; usedPercent: number; resetsAt: number | null }
export type Status = { ready: boolean; error?: string; models: Model[]; limits: Limit[] }
export type Usage = { input: number; output: number; total: number; context: number | null }
export type Upload = { id: string; name: string; size: number; kind: 'image' | 'text'; mime: string }
export type Settings = {
  theme: 'light' | 'dark' | 'system'
  lang: 'de' | 'en'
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
  error?: string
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
export const defaults: Settings = {
  lang: 'de',
  theme: 'system',
  model: '',
  effort: '',
  ttl: 0,
  uploadPrompt:
    'Analysiere die angehängten Dateien. Fasse die wichtigsten Inhalte strukturiert zusammen und beantworte enthaltene Fragen. Unterscheide ausdrücklich zwischen enthaltenen Lösungen und eigenen Schlussfolgerungen.',
  templates: [
    {
      title: 'Datei analysieren',
      text: 'Analysiere die angehängten Dateien. Fasse die wichtigsten Inhalte zusammen und kennzeichne enthaltene Musterlösungen mit Fundstellen.',
    },
    {
      title: 'Aufgaben lösen',
      text: 'Löse die Aufgaben Schritt für Schritt. Markiere, was aus dem Material stammt und was du selbst herleitest.',
    },
    {
      title: 'Lernzettel erstellen',
      text: 'Erstelle einen übersichtlichen Lernzettel mit zentralen Begriffen, Beispielen und Kontrollfragen.',
    },
  ],
}
