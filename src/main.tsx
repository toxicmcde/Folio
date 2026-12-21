import { createRoot } from 'react-dom/client'
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import {
  Plus,
  PanelLeft,
  Search,
  Archive,
  SquarePen,
  Settings2,
  Settings,
  ChevronDown,
  ChevronRight,
  Ellipsis,
  ArrowUp,
  ArrowDown,
  Pin,
  PinOff,
  ArchiveRestore,
  Trash2,
  Download,
  Copy,
  Pencil,
  RefreshCw,
  FolderOpen,
  FileText,
  Check,
  ScanText,
  BookOpen,
  NotebookPen,
  X,
  Square,
  LoaderCircle,
  Lightbulb,
  FileUp,
  Timer,
  TextCursorInput,
  SlidersHorizontal,
} from 'lucide-react'
import { api, useSession } from './client'
import { FilesModal, SettingsModal, UsageModal, MessageModal, Markdown, remaining } from './Extras'
import {
  canRetry,
  draftMessage,
  defaults,
  type Chat,
  type Message,
  type Summary,
  type Options,
  type Settings as Preferences,
} from '../shared'
import '@fontsource-variable/inter'
import './main.css'

type MessageAction = { action: 'edit' | 'delete'; message: Message }
type Modal =
  | 'settings'
  | 'templates'
  | 'files'
  | 'usage'
  | 'search'
  | 'archive'
  | 'rename'
  | 'delete'
  | 'login'
  | 'actions'
  | MessageAction
const mobile = () => window.innerWidth < 780
function fitInput(el: HTMLTextAreaElement) {
  el.style.height = 'auto'
  if (el.value) el.style.height = el.scrollHeight + 'px'
}

function Dialog({ title, children, close }: { title: string; children: ReactNode; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    dialog.querySelector('input')?.select()
    return () => dialog.close()
  }, [])
  return (
    <dialog
      className="dialog"
      ref={ref}
      aria-label={title}
      onCancel={close}
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
    >
      <div>
        <div className="dialoghead">
          <h2>{title}</h2>
          <button
            className="icon"
            aria-label={document.documentElement.lang === 'de' ? 'Schließen' : 'Close'}
            onClick={close}
          >
            <X />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  )
}

function App() {
  const {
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
  } = useSession()
  const { lang } = settings
  const t = (de: string, en: string) => (lang === 'de' ? de : en)
  const [side, toggleSide] = useState(!mobile())
  const [menu, setMenu] = useState('')
  const [modal, open] = useState<Modal>()
  const [focusFile, setFile] = useState('')
  const [target, setTarget] = useState<Summary>()
  const [text, setText] = useState('')
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<Summary[]>([])
  const [drag, setDrag] = useState(false)
  const [busy, setBusy] = useState(false)
  const [override, overrideOptions] = useState<Options>()
  const [lifetime, setLifetime] = useState<number>()
  const [away, setAway] = useState(false)
  const input = useRef<HTMLTextAreaElement>(null)
  const filePicker = useRef<HTMLInputElement>(null)
  const feed = useRef<HTMLDivElement>(null)
  const bottom = useRef(true)
  const options = override || chat || settings
  const model =
    status.models.find((m) => m.id === options.model) ||
    status.models.find((m) => m.isDefault) ||
    status.models[0]
  const effort = model?.efforts.includes(options.effort) ? options.effort : model?.defaultEffort || ''
  const selection = { model: model?.id || '', effort }
  const ttl = lifetime ?? settings.ttl
  const temp = chat ? !!chat.expires : ttl > 0
  const running = !!chat?.running
  const messages = chat?.messages || []
  const home = !messages.length
  const locked = busy || !!(active && !chat)
  const draft = chat?.draft || []
  const files = chat?.files || []
  const usage = messages.findLast((m) => m.usage)?.usage
  const connection = !online
    ? t('Verbindung prüfen', 'Check connection')
    : status.ready
      ? t('Codex verbunden', 'Codex connected')
      : t('Codex anmelden', 'Connect Codex')
  const current = chats.filter((c) => !c.archived)
  const title = (c: Summary) => c.title || t('Neuer Chat', 'New chat')
  const close = () => open(undefined)
  const effortName = (s: string) =>
    (
      ({
        none: t('Aus', 'Off'),
        minimal: 'Minimal',
        low: t('Niedrig', 'Low'),
        medium: t('Mittel', 'Medium'),
        high: t('Hoch', 'High'),
        xhigh: t('Sehr hoch', 'Extra high'),
        max: 'Max',
        ultra: 'Ultra',
        persistent: t('Anhaltend', 'Persistent'),
      }) as Record<string, string>
    )[s] ||
    s ||
    'Auto'
  function popup(key: string) {
    setMenu(menu === key ? '' : key)
  }
  function show(key: Modal) {
    setMenu('')
    setQuery('')
    setResults(chats)
    open(key)
  }
  function choose(key = '') {
    if (busy) return
    setMenu('')
    close()
    if (mobile()) toggleSide(false)
    if (key && key === chat?.id) return
    setText('')
    overrideOptions(undefined)
    setLifetime(undefined)
    bottom.current = true
    setAway(false)
    select(key)
    if (!mobile()) requestAnimationFrame(() => input.current?.focus())
  }
  const scroll = () => {
    if (feed.current) feed.current.scrollTop = feed.current.scrollHeight
    bottom.current = true
    setAway(false)
  }
  function followBottom() {
    const el = feed.current
    if (bottom.current || !el || el.scrollHeight <= el.clientHeight) scroll()
  }
  useLayoutEffect(followBottom, [chat])
  useLayoutEffect(() => fitInput(input.current!), [text, home])
  useLayoutEffect(() => {
    const el = input.current!
    let width = el.clientWidth
    const observer = new ResizeObserver((entries) => {
      if (width !== el.clientWidth) {
        width = el.clientWidth
        fitInput(el)
      }
      if (entries.some((entry) => entry.target === feed.current)) followBottom()
    })
    observer.observe(el)
    if (feed.current) observer.observe(feed.current)
    return () => observer.disconnect()
  }, [home])
  useEffect(() => {
    if (typeof modal === 'object' && !chat) close()
  }, [modal, chat])
  useEffect(() => {
    const click = (e: PointerEvent) => {
      if (!(e.target as Element).closest('.popup')) setMenu('')
    }
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !modal) {
        if (menu) setMenu('')
        else if (mobile()) toggleSide(false)
      }
      if (modal || !(e.ctrlKey || e.metaKey)) return
      if (e.key.toLowerCase() === 'k') {
        e.preventDefault()
        show('search')
      }
      if (e.key.toLowerCase() === 'o' && e.shiftKey) {
        e.preventDefault()
        choose()
      }
    }
    document.addEventListener('keydown', key)
    document.addEventListener('pointerdown', click)
    return () => {
      document.removeEventListener('keydown', key)
      document.removeEventListener('pointerdown', click)
    }
  })
  useEffect(() => {
    if (modal !== 'search') return
    if (!query) {
      setResults(chats)
      return
    }
    let live = true
    const timeout = setTimeout(
      () =>
        api<Summary[]>('chats?q=' + encodeURIComponent(query))
          .then((list) => {
            if (live) setResults(list)
          })
          .catch(report),
      160,
    )
    return () => {
      live = false
      clearTimeout(timeout)
    }
  }, [query, modal, chats])
  function manage(c: Summary, action: Modal = 'actions') {
    setTarget(c)
    show(action)
  }
  async function patch(id: string, patch: Partial<Chat> & { ttl?: number }) {
    try {
      await api('chats/' + id, 'PATCH', patch)
      await refresh()
      await syncChat()
    } catch (e) {
      report(e)
    }
  }
  function pick(o: Options) {
    setMenu('')
    overrideOptions(o)
    if (active) void patch(active, o)
  }
  function temporary(minutes: number) {
    setMenu('')
    setLifetime(minutes)
    if (chat) void patch(chat.id, { ttl: minutes })
  }
  async function ensureChat() {
    if (chat) return chat
    const c = await api<Chat>('chats', 'POST', { ...selection, ttl })
    select(c.id)
    void refresh()
    return c
  }
  async function upload(batch: File[]) {
    if (!batch.length || running || locked) return
    if (batch.length > 8 || batch.some((f) => f.size > 12 * 1024 * 1024))
      return setNotice(t('Bis zu 8 Dateien mit je 12 MiB.', 'Up to 8 files at 12 MiB each.'))
    setBusy(true)
    try {
      const form = new FormData()
      for (const file of batch) form.append('file', file)
      const c = await ensureChat()
      await api<Chat>('chats/' + c.id + '/files', 'POST', form)
      await syncChat()
      input.current?.focus()
    } catch (e) {
      report(e)
    } finally {
      setBusy(false)
    }
  }
  async function remove(id: string) {
    try {
      await api('files/' + id, 'DELETE')
      await syncChat()
    } catch (e) {
      close()
      report(e)
    }
  }
  async function changeMessage({ action, message }: MessageAction, text: string) {
    const url = 'chats/' + active + '/messages/' + message.id
    if (action === 'delete') await api(url, 'DELETE')
    else await api(url, 'PATCH', { text })
    close()
    void refresh()
    await syncChat()
  }
  async function send(retry = false) {
    if (running || locked) return
    const msg = draftMessage(text, draft, settings.uploadPrompt)
    if (!retry && !msg) {
      if (draft.length) setNotice(t('Bitte gib eine Nachricht ein.', 'Please enter a message.'))
      input.current?.focus()
      return
    }
    if (!status.ready) {
      show('login')
      updateStatus()
      return
    }
    setBusy(true)
    try {
      const c = await ensureChat()
      await api('chats/' + c.id + '/send', 'POST', { ...selection, text: retry ? '' : msg, retry })
      if (!retry) setText('')
      bottom.current = true
      await syncChat()
      void refresh()
    } catch (e) {
      report(e)
    } finally {
      setBusy(false)
      requestAnimationFrame(() => input.current?.focus())
    }
  }
  function preview(id = '') {
    setFile(id)
    show('files')
  }
  function attachments(ids: string[], isDraft = false) {
    return (
      <div className="chips">
        {ids.map((id) => {
          const f = files.find((f) => f.id === id)
          if (!f) return null
          return (
            <div className="chip" key={id}>
              <button onClick={() => preview(id)} title={f.name}>
                {f.kind === 'image' ? <img src={'/api/files/' + f.id + '/content'} alt="" /> : <FileText />}
                <span>{f.name}</span>
              </button>
              {isDraft && (
                <button
                  aria-label={t('Entfernen', 'Remove')}
                  disabled={busy || running}
                  onClick={() => remove(id)}
                >
                  <X size={15} />
                </button>
              )}
            </div>
          )
        })}
      </div>
    )
  }
  function template(i: number) {
    const item = settings.templates[i]
    if (
      lang === 'en' &&
      item.title === defaults.templates[i]?.title &&
      item.text === defaults.templates[i]?.text
    )
      return [
        {
          title: 'Analyze file',
          text: 'Analyze the attached files. Summarize the main points and identify supplied answers with references.',
        },
        {
          title: 'Solve problems',
          text: 'Solve each task step by step, marking which answers come from the provided material.',
        },
        {
          title: 'Make study notes',
          text: 'Make study notes with key terms, examples and review questions.',
        },
      ][i]
    return item
  }
  function insert(i: number) {
    setText(text ? text + '\n' + template(i).text : template(i).text)
    setMenu('')
    input.current?.focus()
  }
  async function exportChat(c: Summary) {
    close()
    try {
      const data = await api<Chat>('chats/' + c.id)
      const md =
        '# ' +
        title(c) +
        '\n\n' +
        data.messages
          .map(
            (m) =>
              '## ' +
              (m.role === 'user' ? t('Du', 'You') : m.model) +
              (m.edited ? t(' (bearbeitet)', ' (edited)') : '') +
              '\n\n' +
              m.fileIds.map((id) => '📎 ' + data.files.find((f) => f.id === id)?.name + '\n\n').join('') +
              m.text +
              (m.error ? '\n\n' + m.error : ''),
          )
          .join('\n\n')
      const link = document.createElement('a')
      link.download = title(c).replace(/[^\p{L}\p{N} _-]/gu, '_') + '.md'
      link.href = URL.createObjectURL(new Blob([md], { type: 'text/markdown;charset=utf-8' }))
      link.click()
      setTimeout(() => URL.revokeObjectURL(link.href), 1000)
    } catch (e) {
      report(e)
    }
  }
  async function save(s: Preferences) {
    try {
      setSettings(await api<Preferences>('settings', 'PUT', s))
      if (!chat) {
        setLifetime(undefined)
        overrideOptions(undefined)
      }
    } catch (e) {
      report(e)
    }
    close()
  }
  function sideRow(c: Summary) {
    return (
      <div className={'chatrow ' + (c.id === active ? 'selected' : '')} key={c.id}>
        <button title={title(c)} onClick={() => choose(c.id)}>
          {c.running ? (
            <LoaderCircle className="spin" />
          ) : c.pinned ? (
            <Pin />
          ) : c.expires ? (
            <Timer />
          ) : c.archived ? (
            <Archive />
          ) : null}
          <span>{title(c)}</span>
        </button>
        <button className="icon" aria-label={t('Chat verwalten', 'Manage chat')} onClick={() => manage(c)}>
          <Ellipsis />
        </button>
      </div>
    )
  }
  return (
    <div
      className={'layout' + (side ? ' sidebar' : '')}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) {
          e.preventDefault()
          setDrag(true)
        }
      }}
      onDrop={(e) => {
        e.preventDefault()
        setDrag(false)
        void upload([...e.dataTransfer.files])
      }}
    >
      {side && <div className="scrim" onClick={() => toggleSide(false)} />}
      {side && (
        <aside>
          <div className="brandrow">
            <button className="brand" onClick={() => choose()}>
              <img src="/folio.svg" alt="" />
              Folio
            </button>
            <button
              className="icon"
              title={t('Seitenleiste schließen', 'Close sidebar')}
              onClick={() => toggleSide(false)}
            >
              <PanelLeft />
            </button>
          </div>
          <button disabled={busy} className="newchat" onClick={() => choose()}>
            <SquarePen />
            {t('Neuer Chat', 'New chat')}
            <kbd>⇧ Ctrl O</kbd>
          </button>
          <button className="nav" onClick={() => show('search')}>
            <Search />
            {t('Chats durchsuchen', 'Search chats')}
            <kbd>Ctrl K</kbd>
          </button>
          <button className="nav" onClick={() => show('archive')}>
            <Archive />
            {t('Archiv', 'Archive')}
          </button>
          <div className="history">
            {!current.length && (
              <>
                <h3>{t('Zuletzt', 'Recent')}</h3>
                <div className="empty-side">{t('Noch keine Chats', 'No chats yet')}</div>
              </>
            )}
            {[true, false].map((pin) => {
              const rows = current.filter((c) => c.pinned === pin)
              return rows.length ? (
                <section key={String(pin)}>
                  <h3>{pin ? t('Angepinnt', 'Pinned') : t('Zuletzt', 'Recent')}</h3>
                  {rows.map(sideRow)}
                </section>
              ) : null
            })}
          </div>
          <div className="sidefoot">
            <button
              className="account"
              title={
                status.ready ? t('Kontingent und Token anzeigen', 'View allowance and tokens') : connection
              }
              onClick={() => {
                updateStatus()
                show(status.ready ? 'usage' : 'login')
              }}
            >
              {!!status.limits.length && (
                <span className="meters">
                  {status.limits.map((limit, index) => {
                    const left = remaining(limit)
                    return (
                      <span key={index} className={left <= 15 ? 'low' : ''}>
                        <span>{limit.name}</span>
                        <progress max="100" value={left} aria-hidden="true" />
                        <span>{Math.round(left)} %</span>
                      </span>
                    )
                  })}
                </span>
              )}
              <span className="connection">
                <i className={status.ready && online ? 'ok' : ''} />
                {connection}
                <ChevronRight className="end" />
              </span>
            </button>
            <button className="nav" onClick={() => show('settings')}>
              <Settings />
              {t('Einstellungen', 'Settings')}
            </button>
          </div>
        </aside>
      )}
      <main>
        <header className="toolbar">
          {!side && (
            <button
              className="icon"
              onClick={() => toggleSide(true)}
              title={t('Seitenleiste öffnen', 'Open sidebar')}
            >
              <PanelLeft />
            </button>
          )}
          <div className="popup modelpicker">
            <button className="model ctrl" title={model?.name} onClick={() => popup('model')}>
              <span>{model?.name || 'Codex'}</span>
              <ChevronDown />
            </button>
            {menu === 'model' && (
              <div className="poplist">
                <h3>{t('Modell', 'Model')}</h3>
                {status.models.map((m) => (
                  <button
                    key={m.id}
                    onClick={() =>
                      pick({ model: m.id, effort: m.efforts.includes(effort) ? effort : m.defaultEffort })
                    }
                  >
                    {m.name}
                    {model === m && <Check />}
                  </button>
                ))}
                {!status.models.length && (
                  <button onClick={() => show('login')}>{t('Verbindung prüfen', 'Check connection')}</button>
                )}
              </div>
            )}
          </div>
          <div className="popup effortpicker">
            <button
              className="ctrl effort"
              title={t('Denkstufe', 'Reasoning effort')}
              onClick={() => popup('effort')}
            >
              <SlidersHorizontal />
              <span>{effortName(effort)}</span>
              <ChevronDown />
            </button>
            {menu === 'effort' && (
              <div className="poplist">
                <h3>{t('Denkstufe', 'Reasoning effort')}</h3>
                {model?.efforts.map((e) => (
                  <button key={e} onClick={() => pick({ ...selection, effort: e })}>
                    {effortName(e)}
                    {e === effort && <Check />}
                  </button>
                ))}
              </div>
            )}
          </div>
          <div className="grow" />
          <button
            className="ctrl filesbutton"
            title={t('Dateien im Chat', 'Chat files')}
            onClick={() => preview()}
          >
            <FolderOpen />
            <span>{t('Dateien', 'Files')}</span>
            {files.length || ''}
          </button>
          <div className="popup">
            <button
              className={'icon ' + (temp ? 'on' : '')}
              title={t('Temporärer Chat', 'Temporary chat')}
              onClick={() => popup('ttl')}
            >
              <Timer />
            </button>
            {menu === 'ttl' && (
              <div className="poplist right">
                <h3>{t('Automatisch löschen', 'Auto-delete')}</h3>
                {chat?.expires && <small>{new Date(chat.expires).toLocaleString(lang)}</small>}
                {[0, 15, 60, 360, 1440, 10080].map((n, i) => (
                  <button key={n} onClick={() => temporary(n)}>
                    {[t('Aus', 'Off'), '15 min', '1 h', '6 h', '24 h', '7 d'][i]}
                    {(chat ? !n && !temp : n === ttl) && <Check />}
                  </button>
                ))}
              </div>
            )}
          </div>
          {chat && (
            <button
              className="icon"
              onClick={() => manage(chat)}
              aria-label={t('Chat verwalten', 'Manage chat')}
            >
              <Ellipsis />
            </button>
          )}
        </header>
        {!home && (
          <div
            className="feed"
            ref={feed}
            onScroll={(e) => {
              const el = e.currentTarget
              bottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 96
              setAway(!bottom.current)
            }}
          >
            <div className="column">
              {messages.map((m, i) => {
                const user = m.role === 'user',
                  last = i === messages.length - 1
                return (
                  <article className={m.role} key={m.id}>
                    {!user && (
                      <div className="author">
                        <img src="/folio.svg" alt="" />
                        Folio <small>{m.model}</small>
                      </div>
                    )}
                    {!!m.fileIds.length && attachments(m.fileIds)}
                    {user ? <div className="bubble">{m.text}</div> : <Markdown text={m.text} lang={lang} />}
                    {m.error && <p className="error">{m.error}</p>}
                    {m.trimmed && (
                      <small>
                        {t(
                          'Ältere Nachrichten wurden für diese Antwort ausgelassen.',
                          'Older messages were omitted for this response.',
                        )}
                      </small>
                    )}
                    {last && running ? (
                      <div className="working">
                        <LoaderCircle className="spin" />
                        {t('Antwort wird erstellt …', 'Generating …')}
                      </div>
                    ) : (
                      <div className="tools">
                        {m.edited && <small>{t('Bearbeitet', 'Edited')}</small>}
                        {m.text && (
                          <button
                            className="icon"
                            title={t('Kopieren', 'Copy')}
                            onClick={async () => {
                              try {
                                await navigator.clipboard.writeText(m.text)
                                setNotice(t('Kopiert', 'Copied'))
                              } catch {
                                setNotice(t('Kopieren fehlgeschlagen', 'Copy failed'))
                              }
                            }}
                          >
                            <Copy />
                          </button>
                        )}
                        {user && (
                          <button
                            className="icon"
                            title={t('Nachricht bearbeiten', 'Edit message')}
                            disabled={running || locked}
                            onClick={() => show({ action: 'edit', message: m })}
                          >
                            <Pencil />
                          </button>
                        )}
                        {last && canRetry(messages) && (
                          <button
                            className="icon"
                            title={t('Neu generieren', 'Regenerate')}
                            disabled={locked}
                            onClick={() => send(true)}
                          >
                            <RefreshCw />
                          </button>
                        )}
                        <button
                          className="icon delete-message"
                          title={t('Nachricht löschen', 'Delete message')}
                          disabled={running || locked}
                          onClick={() => show({ action: 'delete', message: m })}
                        >
                          <Trash2 />
                        </button>
                      </div>
                    )}
                  </article>
                )
              })}
            </div>
          </div>
        )}
        <div className={home ? 'start' : 'bottom'}>
          <div className="column">
            {home && (
              <div className="welcome">
                <img src="/plane.svg" alt="" />
                <h1>{t('Was möchtest du lernen?', 'What would you like to learn?')}</h1>
              </div>
            )}
            <div className="composer">
              {away && !home && (
                <button className="down icon" title={t('Nach unten', 'Scroll down')} onClick={scroll}>
                  <ArrowDown />
                </button>
              )}
              {!!draft.length && attachments(draft, true)}
              <div className="composebar">
                <input
                  ref={filePicker}
                  type="file"
                  hidden
                  multiple
                  onChange={(e) => {
                    if (e.target.files?.length) void upload([...e.target.files])
                    e.target.value = ''
                  }}
                />
                <button
                  className="icon add"
                  title={t('Dateien hochladen', 'Upload files')}
                  disabled={locked || running}
                  onClick={() => filePicker.current?.click()}
                >
                  <Plus />
                </button>
                <textarea
                  rows={1}
                  maxLength={40000}
                  ref={input}
                  value={text}
                  readOnly={busy}
                  onChange={(e) => setText(e.target.value)}
                  aria-label={t('Nachricht', 'Message')}
                  placeholder={
                    home
                      ? t(
                          'Stelle eine Frage oder lade eine Datei hoch …',
                          'Ask a question or upload a file …',
                        )
                      : t('Nachricht …', 'Message …')
                  }
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && !mobile()) {
                      e.preventDefault()
                      void send()
                    }
                  }}
                  onPaste={(e) => {
                    if (e.clipboardData.files.length) {
                      e.preventDefault()
                      void upload([...e.clipboardData.files])
                    }
                  }}
                />
                <div className="popup">
                  <button
                    className="ctrl"
                    title={t('Vorlagen', 'Templates')}
                    onClick={() => popup('templates')}
                  >
                    <BookOpen />
                    <span>{t('Vorlagen', 'Templates')}</span>
                    <ChevronDown />
                  </button>
                  {menu === 'templates' && (
                    <div className="poplist up">
                      {settings.templates.map((_, i) => (
                        <button key={i} onClick={() => insert(i)}>
                          {template(i).title}
                        </button>
                      ))}
                      <button onClick={() => show('templates')}>
                        <Settings2 />
                        {t('Vorlagen verwalten', 'Manage templates')}
                      </button>
                    </div>
                  )}
                </div>
                <div className="grow" />
                {running ? (
                  <button
                    className="send stop"
                    title={t('Stoppen', 'Stop')}
                    onClick={() =>
                      api('chats/' + active + '/cancel', 'POST')
                        .then(syncChat)
                        .catch(report)
                    }
                  >
                    <Square size={15} fill="currentColor" />
                  </button>
                ) : (
                  <button
                    className="send"
                    disabled={locked || (!text.trim() && !draft.length)}
                    title={t('Senden', 'Send')}
                    onClick={() => send()}
                  >
                    {locked ? <LoaderCircle className="spin" /> : <ArrowUp size={23} />}
                  </button>
                )}
              </div>
            </div>
            {home && (
              <div className="suggestions">
                {settings.templates.slice(0, 3).map((_, i) => {
                  const Icon = [ScanText, Lightbulb, NotebookPen][i]
                  return (
                    <button key={i} onClick={() => insert(i)}>
                      <Icon />
                      <span>{template(i).title}</span>
                    </button>
                  )
                })}
              </div>
            )}
          </div>
        </div>
        <footer>
          {t(
            'Folio kann Fehler machen. Prüfe wichtige Informationen.',
            'Folio can make mistakes. Check important information.',
          )}
        </footer>
      </main>
      {drag && (
        <div className="drop" onDragLeave={() => setDrag(false)}>
          <FileUp />
          {t('Dateien hier ablegen', 'Drop files here')}
        </div>
      )}
      {notice && (
        <div className="toast" role="status">
          {notice}
        </div>
      )}
      {typeof modal === 'object' && chat && (
        <MessageModal
          action={modal.action}
          message={modal.message}
          current={messages.find((m) => m.id === modal.message.id)}
          running={running}
          lang={lang}
          onClose={close}
          onConfirm={(value) => changeMessage(modal, value)}
        />
      )}
      {(modal === 'settings' || modal === 'templates') && (
        <SettingsModal
          settings={settings}
          templatesOpen={modal === 'templates'}
          status={status}
          onClose={close}
          onSave={save}
        />
      )}
      {modal === 'files' && (
        <FilesModal files={files} initialId={focusFile} lang={lang} onDelete={remove} onClose={close} />
      )}
      {modal === 'usage' && <UsageModal status={status} usage={usage} lang={lang} onClose={close} />}
      {modal === 'login' && (
        <Dialog close={close} title={t('Codex verbinden', 'Connect Codex')}>
          <p>
            {status.ready
              ? t('Die Verbindung steht.', 'Connected.')
              : status.error || t('Status wird geprüft …', 'Checking status …')}
          </p>
          {!status.ready && (
            <p>
              {t(
                'Öffne auf deinem Server den Folio-Ordner und starte',
                'Open the Folio directory on your server and run',
              )}{' '}
              <code>./login.sh</code>.{' '}
              {t('Dein Konto bleibt auf dem Server.', 'Your account stays on the server.')}
            </p>
          )}
          <button
            className="primary"
            onClick={() => {
              updateStatus()
              close()
            }}
          >
            {t('Fertig', 'Done')}
          </button>
        </Dialog>
      )}
      {(modal === 'archive' || modal === 'search') && (
        <Dialog
          close={close}
          title={modal === 'archive' ? t('Archiv', 'Archive') : t('Chats durchsuchen', 'Search chats')}
        >
          {modal === 'search' && (
            <input
              placeholder={t('Titel, Nachrichten, Dateinamen …', 'Title, messages, file names …')}
              value={query}
              maxLength={500}
              onChange={(e) => setQuery(e.target.value)}
            />
          )}
          <div className="results">
            {(modal === 'archive' ? chats.filter((c) => c.archived) : results).map(sideRow)}
            <p>{t('Keine Chats gefunden', 'No chats found')}</p>
          </div>
        </Dialog>
      )}
      {modal === 'actions' && target && (
        <Dialog close={close} title={title(target)}>
          <button className="nav" onClick={() => show('rename')}>
            <TextCursorInput />
            {t('Umbenennen', 'Rename')}
          </button>
          <button
            className="nav"
            onClick={() => {
              void patch(target.id, { pinned: !target.pinned })
              close()
            }}
          >
            {target.pinned ? (
              <>
                <PinOff />
                {t('Loslösen', 'Unpin')}
              </>
            ) : (
              <>
                <Pin />
                {t('Anpinnen', 'Pin')}
              </>
            )}
          </button>
          <button
            className="nav"
            onClick={() => {
              void patch(target.id, { archived: !target.archived })
              close()
            }}
          >
            {target.archived ? (
              <>
                <ArchiveRestore />
                {t('Wiederherstellen', 'Restore')}
              </>
            ) : (
              <>
                <Archive />
                {t('Archivieren', 'Archive')}
              </>
            )}
          </button>
          <button className="nav" onClick={() => exportChat(target)}>
            <Download />
            {t('Markdown exportieren', 'Export Markdown')}
          </button>
          <button className="nav error" onClick={() => show('delete')}>
            <Trash2 />
            {t('Löschen', 'Delete')}
          </button>
        </Dialog>
      )}
      {modal === 'rename' && target && (
        <Dialog close={close} title={t('Chat umbenennen', 'Rename chat')}>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              void patch(target.id, { title: String(new FormData(e.currentTarget).get('name')) })
              close()
            }}
          >
            <input required name="name" maxLength={150} defaultValue={title(target)} />
            <button className="primary">{t('Speichern', 'Save')}</button>
          </form>
        </Dialog>
      )}
      {modal === 'delete' && target && (
        <Dialog close={close} title={t('Chat löschen?', 'Delete chat?')}>
          <p>
            „{title(target)}“{' '}
            {t(
              'und alle zugehörigen Dateien werden endgültig gelöscht.',
              'and its attachments will be permanently deleted.',
            )}
          </p>
          <button
            className="primary danger"
            onClick={async () => {
              close()
              try {
                await api('chats/' + target.id, 'DELETE')
                if (active === target.id) select('')
                void refresh()
              } catch (e) {
                report(e)
              }
            }}
          >
            {t('Endgültig löschen', 'Delete permanently')}
          </button>
        </Dialog>
      )}
    </div>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
