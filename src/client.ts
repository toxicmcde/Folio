import { useEffect, useRef, useState } from 'react'
import {
  defaults,
  errorText,
  type Chat,
  type Settings,
  type Status,
  type Summary,
  type EventData,
} from '../shared'

class Failure extends Error {
  code = 0
}
export function failure(e: unknown) {
  return e instanceof Failure ? e.message : 'errorConnection'
}

export async function api<T>(url: string, method = 'GET', body?: unknown): Promise<T> {
  const form = body instanceof FormData
  const res = await fetch('/api/' + url, {
    method,
    headers: { 'X-Folio': '1', ...(!form && body ? { 'Content-Type': 'application/json' } : {}) },
    body: form ? body : JSON.stringify(body),
    cache: 'no-store',
    redirect: 'error',
  })
  if (!res.headers.get('Content-Type')?.includes('application/json')) throw new Failure('errorReload')
  const data = await res.json()
  if (!res.ok) throw Object.assign(new Failure(data.error || 'errorServer'), { code: res.status })
  return data
}
export function useSession() {
  const [chats, setChats] = useState<Summary[]>([])
  const [chat, setChat] = useState<Chat | null>(null)
  const [settings, setSettings] = useState(defaults)
  const [loaded, setLoaded] = useState(false)
  const [loadError, setLoadError] = useState('')
  const settingsVersion = useRef(0)
  const [socketOpen, setSocketOpen] = useState(false)
  const [statusAvailable, setStatusAvailable] = useState(false)
  const [status, setStatus] = useState<Status>({ ready: false, models: [], limits: [] })
  const [notice, setNotice] = useState<string | Failure>('')
  const [active, setActive] = useState(location.hash.slice(1))
  const id = useRef(active),
    version = useRef(0),
    catalog = useRef(0),
    statusVersion = useRef(0)
  function report(e: unknown) {
    setNotice(new Failure(failure(e)))
  }
  function select(key: string) {
    version.current++
    id.current = key
    setActive(key)
    setChat(null)
    history.replaceState(null, '', key ? '#' + key : location.pathname)
    if (key) void syncChat()
  }
  async function syncChat() {
    if (!id.current) return
    const n = ++version.current
    try {
      const data = await api<Chat>('chats/' + id.current)
      if (n !== version.current) return
      setChat((previous) => {
        // More WebSocket deltas may have arrived while this snapshot was in flight.
        const live = previous?.running && previous.messages.at(-1)
        const last = data.running && data.messages.at(-1)
        if (live && last && live.id === last.id && live.text.length > last.text.length)
          return { ...data, messages: [...data.messages.slice(0, -1), { ...last, text: live.text }] }
        return data
      })
    } catch (e) {
      if (n !== version.current) return
      if (e instanceof Failure && [400, 404].includes(e.code)) select('')
      else report(e)
    }
  }
  async function refresh() {
    const n = ++catalog.current
    try {
      const list = await api<Summary[]>('chats')
      if (n === catalog.current) setChats(list)
    } catch (e) {
      if (n === catalog.current) report(e)
    }
  }
  async function updateStatus() {
    const n = ++statusVersion.current
    try {
      const data = await api<Status>('status')
      if (n !== statusVersion.current) return
      setStatus(data)
      setStatusAvailable(true)
    } catch {
      if (n !== statusVersion.current) return
      setStatusAvailable(false)
      setStatus({ ready: false, models: [], limits: [], error: 'errorDisconnected' })
    }
  }
  async function updateSettings() {
    const n = ++settingsVersion.current
    try {
      const current = await api<Settings>('settings')
      if (n !== settingsVersion.current) return
      setSettings(current)
      setLoaded(true)
      setLoadError('')
    } catch (e) {
      if (n !== settingsVersion.current) return
      setLoadError(failure(e))
      report(e)
    }
  }
  async function saveSettings(value: Settings) {
    const saved = await api<Settings>('settings', 'PUT', value)
    settingsVersion.current++
    setSettings(saved)
  }
  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(''), 4600)
    return () => clearTimeout(timer)
  }, [notice])
  useEffect(() => {
    let socket: WebSocket,
      timer: number,
      initialized = false,
      dead = false
    function sync() {
      initialized = true
      void refresh()
      void syncChat()
      updateSettings()
      void updateStatus()
    }
    function connect() {
      socket = new WebSocket(
        (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/api/events',
      )
      socket.onopen = () => {
        setSocketOpen(true)
        sync()
      }
      socket.onmessage = ({ data }) => {
        const ev: EventData = JSON.parse(data)
        if (ev.type === 'settings') return updateSettings()
        if (ev.type === 'change') {
          void refresh()
          if (ev.id === id.current) void syncChat()
          return
        }
        if (ev.id !== id.current) return
        setChat((c) => {
          const m = c?.messages.at(-1)
          if (!c?.running || !m || m.id !== ev.mid || ev.offset !== m.text.length) return c
          return { ...c, messages: [...c.messages.slice(0, -1), { ...m, text: m.text + ev.text }] }
        })
      }
      socket.onclose = () => {
        if (dead) return
        setSocketOpen(false)
        if (!initialized) sync()
        timer = window.setTimeout(connect, 2500)
      }
    }
    connect()
    const poll = window.setInterval(() => {
      if (!initialized) sync()
      else if (socket.readyState !== WebSocket.OPEN) {
        void syncChat()
        void refresh()
      }
    }, 2400)
    const check = window.setInterval(() => {
      if (!document.hidden) void updateStatus()
    }, 45000)
    function visible() {
      if (!document.hidden) sync()
    }
    document.addEventListener('visibilitychange', visible)
    return () => {
      dead = true
      clearTimeout(timer)
      clearInterval(poll)
      clearInterval(check)
      socket.close()
      document.removeEventListener('visibilitychange', visible)
    }
  }, [])
  useEffect(() => {
    const mq = matchMedia('(prefers-color-scheme: dark)')
    const apply = () => {
      document.documentElement.lang = settings.lang
      document.documentElement.dataset.theme =
        settings.theme === 'system' ? (mq.matches ? 'dark' : 'light') : settings.theme
    }
    apply()
    mq.addEventListener('change', apply)
    return () => mq.removeEventListener('change', apply)
  }, [settings])
  const running = !!chat?.running
  const wasRunning = useRef(false)
  useEffect(() => {
    if (wasRunning.current && !running) void updateStatus()
    wasRunning.current = running
    if (!running) return
    const timer = window.setInterval(syncChat, 3500)
    return () => clearInterval(timer)
  }, [running])
  return {
    chats,
    chat,
    online: socketOpen && statusAvailable,
    status,
    active,
    settings,
    select,
    refresh,
    syncChat,
    updateStatus,
    loaded,
    loadError,
    updateSettings,
    saveSettings,
    notice: notice instanceof Failure ? errorText(settings.lang, notice.message) : notice,
    setNotice,
    report,
  }
}
