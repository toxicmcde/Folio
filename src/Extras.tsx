import { isValidElement, memo, useEffect, useId, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import {
  Check,
  Copy,
  X,
  Download,
  FileText,
  Image,
  Trash2,
  Plus,
  Monitor,
  Sun,
  Moon,
  LoaderCircle,
} from 'lucide-react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import rehypeKatex from 'rehype-katex'
import 'katex/dist/katex.min.css'
import hljs from 'highlight.js/lib/common'
import './extras.css'
import type { Limit, Message, Settings, Status, Upload, Usage } from '../shared'
import { Failure } from './client'

type Language = 'de' | 'en'

function CodeBlock({ children, lang }: { children: ReactNode; lang: Language }) {
  const [copied, setCopied] = useState<boolean | null>(null)
  useEffect(() => {
    if (copied === null) return
    const timer = window.setTimeout(() => setCopied(null), 2000)
    return () => window.clearTimeout(timer)
  }, [copied])
  const props = isValidElement<{ className?: string; children?: string }>(children) ? children.props : null
  const syntax = /(?:^|\s)language-([^\s]+)/.exec(props?.className ?? '')?.[1]
  const source = typeof props?.children === 'string' ? props.children.replace(/\n$/, '') : null
  const html = useMemo(() => {
    if (!source || source.length > 30_000 || !syntax || !hljs.getLanguage(syntax)) return null
    return hljs.highlight(source, { language: syntax, ignoreIllegals: true }).value
  }, [source, syntax])

  if (source === null) return <pre>{children}</pre>
  const de = lang === 'de'
  return (
    <div className="xe-code">
      <div>
        <span>{syntax || 'Code'}</span>
        <button
          type="button"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(source)
              setCopied(true)
            } catch {
              setCopied(false)
            }
          }}
        >
          {copied ? <Check size={14} /> : <Copy size={14} />}
          {copied === null
            ? de
              ? 'Kopieren'
              : 'Copy'
            : copied
              ? de
                ? 'Kopiert'
                : 'Copied'
              : de
                ? 'Kopieren fehlgeschlagen'
                : 'Copy failed'}
        </button>
      </div>
      <pre>
        {/* Only highlight.js output is inserted as HTML. */}
        {html === null ? <code>{source}</code> : <code dangerouslySetInnerHTML={{ __html: html }} />}
      </pre>
    </div>
  )
}

function Modal({
  title,
  children,
  lang,
  close,
  variant = '',
}: {
  title: string
  children: ReactNode
  lang: Language
  close: () => void
  variant?: string
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const id = useId()
  useEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    dialog.querySelector<HTMLElement>('[data-autofocus]')?.focus()
    return () => dialog.close()
  }, [])
  const closeLabel = lang === 'de' ? 'Schließen' : 'Close'
  return (
    <dialog
      ref={ref}
      className={'xe-modal ' + variant}
      aria-labelledby={id}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) close()
      }}
    >
      <div className="xe-wrap">
        <header className="xe-head">
          <h2 id={id}>{title}</h2>
          <button
            type="button"
            className="xe-icon"
            onClick={close}
            title={closeLabel}
            aria-label={closeLabel}
          >
            <X size={19} />
          </button>
        </header>
        {children}
      </div>
    </dialog>
  )
}

export const Markdown = memo(function Markdown({ text, lang }: { text: string; lang: Language }) {
  // Never load remote images or render raw HTML from an answer.
  return (
    <div className="xe-markdown">
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkMath]}
        rehypePlugins={[[rehypeKatex, { trust: false, maxExpand: 500, maxSize: 10 }]]}
        components={{
          pre: ({ children }) => <CodeBlock lang={lang}>{children}</CodeBlock>,
          table: ({ children }) => (
            <div className="xe-table">
              <table>{children}</table>
            </div>
          ),
          img: ({ alt }) => <em>[{alt || (lang === 'de' ? 'Bild' : 'Image')}]</em>,
          a: ({ children, href }) =>
            href && /^https?:\/\//i.test(href) ? (
              <a href={href} target="_blank" rel="noopener noreferrer">
                {children}
              </a>
            ) : (
              <span>{children}</span>
            ),
        }}
      >
        {text}
      </ReactMarkdown>
    </div>
  )
})

const translator = (lang: Language) => (de: string, en: string) => (lang === 'de' ? de : en)

export function MessageModal({
  action,
  message,
  current,
  running,
  lang,
  onClose,
  onConfirm,
}: {
  action: 'edit' | 'delete'
  message: Message
  current?: Message
  running: boolean
  lang: Language
  onClose: () => void
  onConfirm: (text: string) => Promise<void>
}) {
  const t = translator(lang)
  const edit = action === 'edit'
  const [text, setText] = useState(message.text)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const conflict = running
    ? t('Bitte warte auf die Antwort.', 'Wait for the response to finish.')
    : current?.text !== message.text
      ? t('Die Nachricht wurde inzwischen geändert oder gelöscht.', 'The message has changed or was deleted.')
      : ''
  const disabled = saving || !!conflict || (edit && (!text.trim() || text.trim() === message.text))
  const title = edit ? t('Nachricht bearbeiten', 'Edit message') : t('Nachricht löschen?', 'Delete message?')
  async function submit() {
    if (disabled) return
    setSaving(true)
    setError('')
    try {
      await onConfirm(text)
    } catch (e) {
      setError(
        e instanceof Failure
          ? e.message
          : t('Verbindung fehlgeschlagen. Bitte erneut versuchen.', 'Connection failed. Please try again.'),
      )
      setSaving(false)
    }
  }
  return (
    <Modal
      title={title}
      lang={lang}
      close={() => {
        if (!saving) onClose()
      }}
      variant="xe-message"
    >
      <div className="xe-body">
        {edit ? (
          <>
            <textarea
              data-autofocus
              aria-label={title}
              rows={5}
              maxLength={40000}
              value={text}
              readOnly={saving}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !e.nativeEvent.isComposing) {
                  e.preventDefault()
                  void submit()
                }
              }}
            />
            <p>{t('Bisherige Antworten bleiben unverändert.', 'Existing replies will stay unchanged.')}</p>
          </>
        ) : (
          <>
            <div className="xe-excerpt">{message.text || message.error}</div>
            <p>{t('Alle anderen Nachrichten bleiben erhalten.', 'All other messages will be kept.')}</p>
            {!!message.fileIds.length && (
              <p className="xe-danger">
                {t(
                  'Anhänge, die nur zu dieser Nachricht gehören, werden ebenfalls gelöscht.',
                  'Attachments used only by this message will also be deleted.',
                )}
              </p>
            )}
          </>
        )}
        {!saving && (conflict || error) && (
          <p className="xe-danger" role="alert">
            {conflict || error}
          </p>
        )}
      </div>
      <footer className="xe-bottom">
        <button className="xe-btn" disabled={saving} onClick={onClose}>
          {t('Abbrechen', 'Cancel')}
        </button>
        <button
          className={'xe-btn ' + (edit ? 'xe-primary' : 'xe-destructive')}
          disabled={disabled}
          onClick={submit}
        >
          {edit ? t('Speichern', 'Save') : t('Endgültig löschen', 'Delete permanently')}
        </button>
      </footer>
    </Modal>
  )
}

export function SettingsModal({
  settings,
  templatesOpen,
  status,
  onSave,
  onClose,
}: {
  settings: Settings
  templatesOpen: boolean
  status: Status
  onSave: (s: Settings) => void
  onClose: () => void
}) {
  const [form, set] = useState(settings)
  const [tab, setTab] = useState(templatesOpen ? 2 : 0)
  const [index, setIndex] = useState(0)
  const t = translator(form.lang)
  const templates = form.templates
  const template = templates[index]
  const model =
    status.models.find((m) => (form.model ? m.id === form.model : m.isDefault)) ??
    (!form.model ? status.models[0] : undefined)
  const update = (patch: Partial<Settings>) => set((prev) => ({ ...prev, ...patch }))
  function editTemplate(patch: Partial<Settings['templates'][number]>) {
    update({ templates: templates.map((row, i) => (i === index ? { ...row, ...patch } : row)) })
  }
  function addTemplate() {
    update({ templates: [...templates, { title: '', text: '' }] })
    setIndex(templates.length)
  }
  function removeTemplate() {
    update({ templates: templates.filter((_, i) => i !== index) })
    setIndex(Math.max(0, index - 1))
  }
  const themes = [
    { value: 'system', label: 'System', Icon: Monitor },
    { value: 'light', label: t('Hell', 'Light'), Icon: Sun },
    { value: 'dark', label: t('Dunkel', 'Dark'), Icon: Moon },
  ] as const
  const tabs = [t('Allgemein', 'General'), 'Uploads', t('Vorlagen', 'Templates')]
  const invalid = templates.findIndex((row) => !row.title.trim() || !row.text.trim())
  const error = !form.uploadPrompt.trim()
    ? t('Gib unter „Uploads“ eine Anweisung ein.', 'Enter instructions in Uploads.')
    : invalid >= 0
      ? t(
          'Vorlage ' + (invalid + 1) + ' braucht Titel und Text.',
          'Template ' + (invalid + 1) + ' needs a title and text.',
        )
      : ''
  const defaultLabel = t('Automatisch', 'Automatic')
  const newLabel = t('Neue Vorlage', 'New template')
  return (
    <Modal title={t('Einstellungen', 'Settings')} lang={form.lang} close={onClose}>
      <nav className="xe-nav">
        {tabs.map((name, i) => (
          <button key={i} aria-pressed={tab === i} onClick={() => setTab(i)}>
            {name}
          </button>
        ))}
      </nav>
      <div className="xe-body xe-settings">
        {tab === 0 && (
          <>
            <div>
              <div className="xe-label">{t('Darstellung', 'Appearance')}</div>
              <div className="xe-themes">
                {themes.map(({ value, label, Icon }) => (
                  <button
                    key={value}
                    aria-pressed={form.theme === value}
                    onClick={() => update({ theme: value })}
                  >
                    <Icon size={16} />
                    {label}
                  </button>
                ))}
              </div>
            </div>
            <div className="xe-grid">
              <label>
                {t('Sprache', 'Language')}
                <select value={form.lang} onChange={(e) => update({ lang: e.target.value as Language })}>
                  <option value="de">Deutsch</option>
                  <option value="en">English</option>
                </select>
              </label>
              <label>
                {t('Neue Chats löschen', 'Delete new chats')}
                <select value={form.ttl} onChange={(e) => update({ ttl: Number(e.target.value) })}>
                  <option value={0}>{t('Nur manuell', 'Manually')}</option>
                  <option value={15}>{t('Nach 15 Minuten', 'After 15 minutes')}</option>
                  <option value={60}>{t('Nach einer Stunde', 'After an hour')}</option>
                  <option value={360}>{t('Nach 6 Stunden', 'After 6 hours')}</option>
                  <option value={1440}>{t('Nach einem Tag', 'After a day')}</option>
                  <option value={10080}>{t('Nach einer Woche', 'After a week')}</option>
                </select>
              </label>
            </div>
            <div className="xe-grid">
              <label>
                {t('Standardmodell', 'Default model')}
                <select value={form.model} onChange={(e) => update({ model: e.target.value, effort: '' })}>
                  <option value="">{defaultLabel}</option>
                  {form.model && !model && <option value={form.model}>{form.model}</option>}
                  {status.models.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                {t('Denkaufwand', 'Reasoning effort')}
                <select value={form.effort} onChange={(e) => update({ effort: e.target.value })}>
                  <option value="">
                    {defaultLabel}
                    {model?.defaultEffort && ' · ' + model.defaultEffort}
                  </option>
                  {form.effort && !model?.efforts.includes(form.effort) && (
                    <option value={form.effort}>{form.effort}</option>
                  )}
                  {model?.efforts.map((e) => (
                    <option key={e} value={e}>
                      {e}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <p>
              {t(
                'Modell, Denkaufwand und Löschfrist gelten für neue Chats.',
                'Model, reasoning effort and expiry apply to new chats.',
              )}
            </p>
          </>
        )}
        {tab === 1 && (
          <>
            <div>
              <button
                role="switch"
                aria-checked={form.autoSubmit}
                className="xe-switch"
                onClick={() => update({ autoSubmit: !form.autoSubmit })}
              >
                {t('Nach dem Upload automatisch senden', 'Send automatically after upload')}
                <span />
              </button>
              <p>
                {t(
                  'Codex erhält die Datei direkt nach dem Hochladen. Lass diese Option aus, wenn du den Inhalt vorher prüfen möchtest.',
                  'Codex receives the file as soon as the upload finishes. Keep this off to review the content first.',
                )}
              </p>
            </div>
            <label>
              {t('Anweisung für Uploads', 'Upload instructions')}
              <textarea
                rows={6}
                value={form.uploadPrompt}
                maxLength={8000}
                onChange={(e) => update({ uploadPrompt: e.target.value })}
              />
            </label>
            {!!templates.length && (
              <label>
                {t('Anweisung aus Vorlage übernehmen', 'Replace instructions with a template')}
                <select
                  value=""
                  onChange={(e) => update({ uploadPrompt: templates[Number(e.target.value)].text })}
                >
                  <option value="" disabled>
                    {t('Vorlage wählen', 'Choose template')}
                  </option>
                  {templates.map((row, i) => (
                    <option value={i} key={i}>
                      {row.title || newLabel}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </>
        )}
        {tab === 2 && (
          <>
            <div className="xe-row">
              {!!template && (
                <select
                  aria-label={t('Vorlage', 'Template')}
                  value={index}
                  onChange={(e) => setIndex(Number(e.target.value))}
                >
                  {templates.map((row, i) => (
                    <option key={i} value={i}>
                      {row.title || newLabel}
                    </option>
                  ))}
                </select>
              )}
              <button className="xe-btn" disabled={templates.length >= 40} onClick={addTemplate}>
                <Plus size={15} />
                {newLabel}
              </button>
            </div>
            {template ? (
              <>
                <label>
                  {t('Titel', 'Title')}
                  <input
                    maxLength={80}
                    value={template.title}
                    onChange={(e) => editTemplate({ title: e.target.value })}
                  />
                </label>
                <label>
                  {t('Vorlagentext', 'Template text')}
                  <textarea
                    rows={6}
                    maxLength={8000}
                    value={template.text}
                    onChange={(e) => editTemplate({ text: e.target.value })}
                  />
                </label>
                <button className="xe-link xe-danger" onClick={removeTemplate}>
                  <Trash2 size={15} />
                  {t('Vorlage löschen', 'Delete template')}
                </button>
              </>
            ) : (
              <p>
                {t(
                  'Speichere hier häufig verwendete Anweisungen für deine Chats.',
                  'Save instructions you use often in your chats.',
                )}
              </p>
            )}
          </>
        )}
      </div>
      <footer className="xe-bottom">
        {error && (
          <span role="alert" className="xe-danger">
            {error}
          </span>
        )}
        <button className="xe-btn" onClick={onClose}>
          {t('Abbrechen', 'Cancel')}
        </button>
        <button className="xe-btn xe-primary" disabled={!!error} onClick={() => onSave(form)}>
          {t('Speichern', 'Save')}
        </button>
      </footer>
    </Modal>
  )
}

export function remaining(limit: Limit) {
  return Math.max(0, Math.min(100, 100 - limit.usedPercent))
}

export function UsageModal({
  status,
  usage,
  lang,
  onClose,
}: {
  status: Status
  usage?: Usage
  lang: Language
  onClose: () => void
}) {
  const t = translator(lang)
  const num = new Intl.NumberFormat(lang)
  const date = new Intl.DateTimeFormat(lang, { dateStyle: 'medium', timeStyle: 'short' })
  return (
    <Modal title={t('Nutzung', 'Usage')} lang={lang} close={onClose} variant="xe-usage">
      <div className="xe-body">
        <div className="xe-between">
          <h3>Codex</h3>
          <span className="xe-status" data-ready={status.ready}>
            {status.ready ? t('Bereit', 'Ready') : t('Nicht bereit', 'Unavailable')}
          </span>
        </div>
        {status.error && <p>{status.error}</p>}
        <section>
          <h3>{t('Verbleibendes Kontingent', 'Remaining allowance')}</h3>
          {!status.limits.length && (
            <p>
              {t(
                'Codex meldet zurzeit keine Kontingentdaten.',
                'Codex is not reporting any limits right now.',
              )}
            </p>
          )}
          {status.limits.map((limit, index) => {
            const left = remaining(limit)
            return (
              <div key={index} className="xe-meter" data-low={left <= 15}>
                <div className="xe-between">
                  <span>{limit.name}</span>
                  <b>{num.format(left)} %</b>
                </div>
                <progress max={100} value={left} aria-label={limit.name} />
                {limit.resetsAt != null && (
                  <small>
                    {t('Nächster Reset am ', 'Resets on ')}
                    {date.format(limit.resetsAt)}
                  </small>
                )}
                {left <= 15 && (
                  <p className="xe-danger">
                    {left === 0
                      ? t('Das Limit ist erreicht.', 'Limit reached.')
                      : t('Das Kontingent ist fast aufgebraucht.', 'Allowance running low.')}
                  </p>
                )}
              </div>
            )
          })}
        </section>
        <section>
          <h3>{t('Letzte Antwort', 'Last response')}</h3>
          {!usage ? (
            <p>
              {t(
                'Für diesen Chat liegen noch keine Tokenzahlen vor.',
                'Token counts for this chat are not available yet.',
              )}
            </p>
          ) : (
            <>
              <dl>
                <div>
                  <dt>{t('Eingabe', 'Input')}</dt>
                  <dd>{num.format(usage.input)}</dd>
                </div>
                <div>
                  <dt>{t('Ausgabe', 'Output')}</dt>
                  <dd>{num.format(usage.output)}</dd>
                </div>
                <div>
                  <dt>{t('Tokens gesamt', 'Total tokens')}</dt>
                  <dd>{num.format(usage.total)}</dd>
                </div>
              </dl>
              {!!usage.context && (
                <div className="xe-meter">
                  <div className="xe-between">
                    <span>{t('Kontextfenster', 'Context window')}</span>
                    <b>{Math.round((usage.total * 100) / usage.context)} %</b>
                  </div>
                  <progress
                    max={usage.context}
                    value={usage.total}
                    aria-label={t('Kontextfenster', 'Context window')}
                  />
                  <small>
                    {num.format(usage.total)} / {num.format(usage.context)} Tokens
                  </small>
                </div>
              )}
            </>
          )}
        </section>
      </div>
    </Modal>
  )
}

function size(bytes: number, lang: Language) {
  const unit = bytes < 1024 ? 0 : bytes < 1048576 ? 1 : 2
  return (
    (bytes / 1024 ** unit).toLocaleString(lang, { maximumFractionDigits: 1 }) + ' ' + ['B', 'KB', 'MB'][unit]
  )
}

function Preview({ file, lang }: { file: Upload; lang: Language }) {
  const t = translator(lang)
  const url = '/api/files/' + encodeURIComponent(file.id) + '/content'
  const [text, setText] = useState<string>()
  const [length, setLength] = useState(60_000)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    if (file.kind === 'image') return
    const handle = new AbortController()
    fetch(url, { signal: handle.signal, cache: 'no-store' })
      .then(async (response) => {
        if (!response.ok) throw new Error()
        setText(await response.text())
      })
      .catch(() => {
        if (!handle.signal.aborted) setFailed(true)
      })
    return () => handle.abort()
  }, [url, file.kind])
  if (failed)
    return (
      <p role="alert">{t('Die Vorschau konnte nicht geladen werden.', 'Preview could not be loaded.')}</p>
    )
  if (file.kind === 'image') return <img alt={file.name} src={url} onError={() => setFailed(true)} />
  if (text == null) return <LoaderCircle aria-label={t('Lädt', 'Loading')} className="xe-loader" />
  if (text === '') return <p>{t('Diese Datei ist leer.', 'This file is empty.')}</p>
  return (
    <div className="xe-preview-scroll">
      <pre>{text.slice(0, length)}</pre>
      {text.length > length && (
        <button className="xe-btn" onClick={() => setLength(length + 60_000)}>
          {t('Mehr anzeigen', 'Show more')}
        </button>
      )}
    </div>
  )
}

export function FilesModal({
  files,
  initialId,
  lang,
  onDelete,
  onClose,
}: {
  files: Upload[]
  initialId?: string
  lang: Language
  onDelete: (id: string) => void
  onClose: () => void
}) {
  const t = translator(lang)
  const [id, setId] = useState(initialId)
  const [pendingId, confirm] = useState('')
  const file = files.find((item) => item.id === id) ?? files[0]
  return (
    <Modal title={t('Dateien im Chat', 'Chat files')} lang={lang} close={onClose} variant="xe-files">
      {!file ? (
        <div className="xe-body">
          <p>{t('Dieser Chat enthält keine Dateien.', 'This chat has no files.')}</p>
        </div>
      ) : (
        <>
          <div className="xe-file-body">
            <div className="xe-file-list">
              {files.map((item) => (
                <button
                  key={item.id}
                  title={item.name}
                  aria-pressed={file.id === item.id}
                  onClick={() => {
                    setId(item.id)
                    confirm('')
                  }}
                >
                  {item.kind === 'image' ? <Image size={16} /> : <FileText size={16} />}
                  <span>
                    {item.name}
                    <small>{size(item.size, lang)}</small>
                  </span>
                </button>
              ))}
            </div>
            <section className="xe-preview">
              <h3>{file.name}</h3>
              <div className="xe-content">
                <Preview file={file} lang={lang} key={file.id} />
              </div>
            </section>
          </div>
          <footer className="xe-bottom">
            {pendingId === file.id ? (
              <>
                <span>{t('Datei endgültig löschen?', 'Delete file permanently?')}</span>
                <button className="xe-btn" onClick={() => confirm('')}>
                  {t('Abbrechen', 'Cancel')}
                </button>
                <button
                  className="xe-btn xe-destructive"
                  onClick={() => {
                    onDelete(file.id)
                    confirm('')
                  }}
                >
                  {t('Löschen', 'Delete')}
                </button>
              </>
            ) : (
              <>
                <button className="xe-link xe-danger" onClick={() => confirm(file.id)}>
                  <Trash2 size={15} />
                  {t('Löschen', 'Delete')}
                </button>
                <a
                  className="xe-btn"
                  download={file.name}
                  href={'/api/files/' + encodeURIComponent(file.id) + '/download'}
                >
                  <Download size={15} />
                  {t('Original laden', 'Download original')}
                </a>
              </>
            )}
          </footer>
        </>
      )}
    </Modal>
  )
}
