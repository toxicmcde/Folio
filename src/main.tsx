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
import { translator, effortName, type Language } from './i18n'
import { api, useSession } from './client'
import { FilesModal, SettingsModal, UsageModal, MessageModal, Markdown, remaining } from './Extras'
import {
  canRetry,
  draftMessage,
  errorText,
  maxFiles,
  maxMiB,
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
  | 'setup'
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

function Dialog({
  title,
  children,
  close,
  lang,
}: {
  lang: Language
  title: string
  children: ReactNode
  close: () => void
}) {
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
          <button className="icon" aria-label={translator(lang)('close')} onClick={close}>
            <X />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  )
}

function App() {
  const session = useSession()
  const { settings, loaded, loadError, updateSettings, saveSettings, status } = session
  if (!loaded) {
    const lang = navigator.language.startsWith('de') ? 'de' : 'en'
    const t = translator(lang)
    return (
      <div className="xe-startup" role="status" lang={lang}>
        {loadError ? (
          <>
            <p>{errorText(lang, loadError)}</p>
            <button className="xe-btn" onClick={updateSettings}>
              {t('retry')}
            </button>
          </>
        ) : (
          <LoaderCircle aria-label={t('loading')} className="spin" />
        )}
      </div>
    )
  }
  if (!settings.setupComplete)
    return <SettingsModal setup settings={settings} status={status} onSave={saveSettings} />
  return <ChatApp session={session} />
}

function ChatApp({ session }: { session: ReturnType<typeof useSession> }) {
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
    saveSettings,
    notice,
    setNotice,
    report,
  } = session
  const { lang } = settings
  const t = translator(lang)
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
  const connection = !online ? t('checkConnection') : status.ready ? t('connected') : t('connect')
  const current = chats.filter((c) => !c.archived)
  const title = (c: Summary) => c.title || t('newChat')
  const close = () => open(undefined)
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
    if (batch.length > maxFiles || batch.some((f) => f.size > maxMiB * 1024 * 1024))
      return setNotice(t('uploadLimit', { count: maxFiles, size: maxMiB }))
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
      if (draft.length) setNotice(t('errorMessageRequired'))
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
                <button aria-label={t('remove')} disabled={busy || running} onClick={() => remove(id)}>
                  <X size={15} />
                </button>
              )}
            </div>
          )
        })}
      </div>
    )
  }
  function insert(i: number) {
    setText((text ? text + '\n' : '') + settings.templates[i].text)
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
              (m.role === 'user' ? t('you') : m.model) +
              (m.edited ? t('editedSuffix') : '') +
              '\n\n' +
              m.fileIds.map((id) => '📎 ' + data.files.find((f) => f.id === id)?.name + '\n\n').join('') +
              m.text +
              (m.error ? '\n\n' + errorText(lang, m.error) : ''),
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
    await saveSettings(s)
    if (!chat) {
      setLifetime(undefined)
      overrideOptions(undefined)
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
        <button className="icon" aria-label={t('manageChat')} onClick={() => manage(c)}>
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
            <button className="icon" title={t('closeSidebar')} onClick={() => toggleSide(false)}>
              <PanelLeft />
            </button>
          </div>
          <button disabled={busy} className="newchat" onClick={() => choose()}>
            <SquarePen />
            {t('newChat')}
            <kbd>{t('newShortcut')}</kbd>
          </button>
          <button className="nav" onClick={() => show('search')}>
            <Search />
            {t('searchChats')}
            <kbd>{t('searchShortcut')}</kbd>
          </button>
          <button className="nav" onClick={() => show('archive')}>
            <Archive />
            {t('archive')}
          </button>
          <div className="history">
            {!current.length && (
              <>
                <h3>{t('recent')}</h3>
                <div className="empty-side">{t('noChats')}</div>
              </>
            )}
            {[true, false].map((pin) => {
              const rows = current.filter((c) => c.pinned === pin)
              return rows.length ? (
                <section key={String(pin)}>
                  <h3>{pin ? t('pinned') : t('recent')}</h3>
                  {rows.map(sideRow)}
                </section>
              ) : null
            })}
          </div>
          <div className="sidefoot">
            <button
              className="account"
              title={status.ready ? t('viewUsage') : connection}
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
              {t('settings')}
            </button>
          </div>
        </aside>
      )}
      <main>
        <header className="toolbar">
          {!side && (
            <button className="icon" onClick={() => toggleSide(true)} title={t('openSidebar')}>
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
                <h3>{t('model')}</h3>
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
                  <button onClick={() => show('login')}>{t('checkConnection')}</button>
                )}
              </div>
            )}
          </div>
          <div className="popup effortpicker">
            <button className="ctrl effort" title={t('effort')} onClick={() => popup('effort')}>
              <SlidersHorizontal />
              <span>{effortName(lang, effort)}</span>
              <ChevronDown />
            </button>
            {menu === 'effort' && (
              <div className="poplist">
                <h3>{t('effort')}</h3>
                {model?.efforts.map((e) => (
                  <button key={e} onClick={() => pick({ ...selection, effort: e })}>
                    {effortName(lang, e)}
                    {e === effort && <Check />}
                  </button>
                ))}
              </div>
            )}
          </div>
          <div className="grow" />
          <button className="ctrl filesbutton" title={t('chatFiles')} onClick={() => preview()}>
            <FolderOpen />
            <span>{t('files')}</span>
            {files.length || ''}
          </button>
          <div className="popup">
            <button
              className={'icon ' + (temp ? 'on' : '')}
              title={t('temporary')}
              onClick={() => popup('ttl')}
            >
              <Timer />
            </button>
            {menu === 'ttl' && (
              <div className="poplist right">
                <h3>{t('autoDelete')}</h3>
                {chat?.expires && <small>{new Date(chat.expires).toLocaleString(lang)}</small>}
                {[0, 15, 60, 360, 1440, 10080].map((n, i) => (
                  <button key={n} onClick={() => temporary(n)}>
                    {
                      [
                        t('off'),
                        t('durationMinutes', { n: 15 }),
                        t('durationHours', { n: 1 }),
                        t('durationHours', { n: 6 }),
                        t('durationHours', { n: 24 }),
                        t('durationDays', { n: 7 }),
                      ][i]
                    }
                    {(chat ? !n && !temp : n === ttl) && <Check />}
                  </button>
                ))}
              </div>
            )}
          </div>
          {chat && (
            <button className="icon" onClick={() => manage(chat)} aria-label={t('manageChat')}>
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
                    {m.error && <p className="error">{errorText(lang, m.error)}</p>}
                    {m.trimmed && <small>{t('trimmed')}</small>}
                    {last && running ? (
                      <div className="working">
                        <LoaderCircle className="spin" />
                        {t('generating')}
                      </div>
                    ) : (
                      <div className="tools">
                        {m.edited && <small>{t('edited')}</small>}
                        {m.text && (
                          <button
                            className="icon"
                            title={t('copy')}
                            onClick={async () => {
                              try {
                                await navigator.clipboard.writeText(m.text)
                                setNotice(t('copied'))
                              } catch {
                                setNotice(t('copyFailed'))
                              }
                            }}
                          >
                            <Copy />
                          </button>
                        )}
                        {user && (
                          <button
                            className="icon"
                            title={t('editMessage')}
                            disabled={running || locked}
                            onClick={() => show({ action: 'edit', message: m })}
                          >
                            <Pencil />
                          </button>
                        )}
                        {last && canRetry(messages) && (
                          <button
                            className="icon"
                            title={t('regenerate')}
                            disabled={locked}
                            onClick={() => send(true)}
                          >
                            <RefreshCw />
                          </button>
                        )}
                        <button
                          className="icon delete-message"
                          title={t('deleteMessage')}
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
                <h1>{t('welcome')}</h1>
              </div>
            )}
            <div className="composer">
              {away && !home && (
                <button className="down icon" title={t('scrollDown')} onClick={scroll}>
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
                  title={t('uploadFiles')}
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
                  aria-label={t('message')}
                  placeholder={home ? t('ask') : t('messageHint')}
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
                  <button className="ctrl" title={t('templates')} onClick={() => popup('templates')}>
                    <BookOpen />
                    <span>{t('templates')}</span>
                    <ChevronDown />
                  </button>
                  {menu === 'templates' && (
                    <div className="poplist up">
                      {settings.templates.map((_, i) => (
                        <button key={i} onClick={() => insert(i)}>
                          {settings.templates[i].title}
                        </button>
                      ))}
                      <button onClick={() => show('templates')}>
                        <Settings2 />
                        {t('manageTemplates')}
                      </button>
                    </div>
                  )}
                </div>
                <div className="grow" />
                {running ? (
                  <button
                    className="send stop"
                    title={t('stop')}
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
                    title={t('send')}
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
                      <span>{settings.templates[i].title}</span>
                    </button>
                  )
                })}
              </div>
            )}
          </div>
        </div>
        <footer>{t('disclaimer')}</footer>
      </main>
      {drag && (
        <div className="drop" onDragLeave={() => setDrag(false)}>
          <FileUp />
          {t('dropFiles')}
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
      {(modal === 'settings' || modal === 'templates' || modal === 'setup') && (
        <SettingsModal
          key={modal}
          setup={modal === 'setup'}
          onSetup={() => show('setup')}
          settings={settings}
          templatesOpen={modal === 'templates'}
          status={status}
          onClose={modal === 'setup' ? () => show('settings') : close}
          onSave={save}
        />
      )}
      {modal === 'files' && (
        <FilesModal files={files} initialId={focusFile} lang={lang} onDelete={remove} onClose={close} />
      )}
      {modal === 'usage' && <UsageModal status={status} usage={usage} lang={lang} onClose={close} />}
      {modal === 'login' && (
        <Dialog lang={lang} close={close} title={t('connectTitle')}>
          <p>
            {status.ready
              ? t('connectedStatus')
              : status.error
                ? errorText(lang, status.error)
                : t('checkingStatus')}
          </p>
          {!status.ready && (
            <p>
              {t('loginHelp')} <code>./login.sh</code>. {t('accountLocal')}
            </p>
          )}
          <button
            className="primary"
            onClick={() => {
              updateStatus()
              close()
            }}
          >
            {t('done')}
          </button>
        </Dialog>
      )}
      {(modal === 'archive' || modal === 'search') && (
        <Dialog lang={lang} close={close} title={modal === 'archive' ? t('archive') : t('searchChats')}>
          {modal === 'search' && (
            <input
              placeholder={t('searchHint')}
              value={query}
              maxLength={500}
              onChange={(e) => setQuery(e.target.value)}
            />
          )}
          <div className="results">
            {(modal === 'archive' ? chats.filter((c) => c.archived) : results).map(sideRow)}
            <p>{t('noResults')}</p>
          </div>
        </Dialog>
      )}
      {modal === 'actions' && target && (
        <Dialog lang={lang} close={close} title={title(target)}>
          <button className="nav" onClick={() => show('rename')}>
            <TextCursorInput />
            {t('rename')}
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
                {t('unpin')}
              </>
            ) : (
              <>
                <Pin />
                {t('pin')}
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
                {t('restore')}
              </>
            ) : (
              <>
                <Archive />
                {t('archiveAction')}
              </>
            )}
          </button>
          <button className="nav" onClick={() => exportChat(target)}>
            <Download />
            {t('exportMarkdown')}
          </button>
          <button className="nav error" onClick={() => show('delete')}>
            <Trash2 />
            {t('delete')}
          </button>
        </Dialog>
      )}
      {modal === 'rename' && target && (
        <Dialog lang={lang} close={close} title={t('renameChat')}>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              void patch(target.id, { title: String(new FormData(e.currentTarget).get('name')) })
              close()
            }}
          >
            <input required name="name" maxLength={150} defaultValue={title(target)} />
            <button className="primary">{t('save')}</button>
          </form>
        </Dialog>
      )}
      {modal === 'delete' && target && (
        <Dialog lang={lang} close={close} title={t('deleteChat')}>
          <p>{t('deleteChatWarning', { title: title(target) })}</p>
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
            {t('deletePermanently')}
          </button>
        </Dialog>
      )}
    </div>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
