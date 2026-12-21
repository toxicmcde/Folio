import { useEffect, useRef, useState } from 'react'
import { defaults, type Chat, type Settings, type Status, type Summary, type EventData } from '../shared'

export class Failure extends Error {
  code = 0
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
  if (!res.headers.get('Content-Type')?.includes('application/json'))
    throw new Failure('Bitte lade die Seite neu.')
  const data = await res.json()
  if (!res.ok) throw Object.assign(new Failure(data.error || 'Serverfehler'), { code: res.status })
  return data
}
export function useSession() {
  const [chats, setChats] = useState<Summary[]>([])
  const [chat, setChat] = useState<Chat | null>(null)
  const [settings, setSettings] = useState(defaults)
  const [online, setOnline] = useState(false)
  const [status, setStatus] = useState<Status>({ ready: false, models: [], limits: [] })
  const [notice, setNotice] = useState('')
  const [active, setActive] = useState(location.hash.slice(1))
  const id = useRef(active),
    version = useRef(0),
    catalog = useRef(0)
  function report(e: unknown) {
    setNotice(e instanceof Failure ? e.message : 'Verbindung fehlgeschlagen. Bitte erneut versuchen.')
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
      if (n === version.current) setChat(data)
    } catch (e) {
      if (n === version.current && e instanceof Failure && [400, 404].includes(e.code)) select('')
    }
  }
  async function refresh() {
    const n = ++catalog.current
    try {
      const list = await api<Summary[]>('chats')
      if (n === catalog.current) setChats(list)
    } catch {
      setOnline(false)
    }
  }
  function updateStatus() {
    api<Status>('status')
      .then(setStatus)
      .catch(() => setOnline(false))
  }
  function updateSettings() {
    api<Settings>('settings').then(setSettings).catch(report)
  }
  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(''), 4600)
    return () => clearTimeout(timer)
  }, [notice])
  useEffect(() => {
    let socket: WebSocket,
      timer: number,
      dead = false
    function sync() {
      void refresh()
      void syncChat()
      updateSettings()
      updateStatus()
    }
    function connect() {
      socket = new WebSocket(
        (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/api/events',
      )
      socket.onopen = () => {
        setOnline(true)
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
          if (!c || !m || m.id !== ev.mid || ev.offset !== m.text.length) return c
          return { ...c, messages: [...c.messages.slice(0, -1), { ...m, text: m.text + ev.text }] }
        })
      }
      socket.onclose = () => {
        setOnline(false)
        if (!dead) timer = window.setTimeout(connect, 2500)
      }
    }
    sync()
    connect()
    const poll = window.setInterval(() => {
      if (socket.readyState !== WebSocket.OPEN) {
        void syncChat()
        void refresh()
      }
    }, 2400)
    const check = window.setInterval(() => {
      if (!document.hidden) updateStatus()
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
  useEffect(() => {
    if (!chat?.running) {
      updateStatus()
      return
    }
    const timer = window.setInterval(syncChat, 3500)
    return () => clearInterval(timer)
  }, [chat?.running])
  return {
    chats,
    chat,
    online,
    status,
    active,
    settings,
    select,
    refresh,
    syncChat,
    updateStatus,
    setSettings,
    notice,
    setNotice,
    report,
  }
}
