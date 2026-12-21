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
import { errorText } from '../shared'
import { changeLanguage } from './preferences'
import { failure } from './client'

import { translator, effortName, type Language } from './i18n'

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
  const t = translator(lang)
  return (
    <div className="xe-code">
      <div>
        <span>{syntax || t('code')}</span>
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
          {t(copied === null ? 'copy' : copied ? 'copied' : 'copyFailed')}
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
  const closeLabel = translator(lang)('close')
  return (
    <dialog
      ref={ref}
      lang={lang}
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
          img: ({ alt }) => <em>[{alt || translator(lang)('image')}]</em>,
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
  const conflict = running ? t('errorWait') : current?.text !== message.text ? t('messageConflict') : ''
  const disabled = saving || !!conflict || (edit && (!text.trim() || text.trim() === message.text))
  const title = edit ? t('editMessage') : t('confirmDeleteMessage')
  async function submit() {
    if (disabled) return
    setSaving(true)
    setError('')
    try {
      await onConfirm(text)
    } catch (e) {
      setError(failure(e))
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
            <p>{t('keepReplies')}</p>
          </>
        ) : (
          <>
            <div className="xe-excerpt">
              {message.text || (message.error && errorText(lang, message.error))}
            </div>
            <p>{t('keepMessages')}</p>
            {!!message.fileIds.length && <p className="xe-danger">{t('deleteAttachments')}</p>}
          </>
        )}
        {!saving && (conflict || error) && (
          <p className="xe-danger" role="alert">
            {conflict || errorText(lang, error)}
          </p>
        )}
      </div>
      <footer className="xe-bottom">
        <button className="xe-btn" disabled={saving} onClick={onClose}>
          {t('cancel')}
        </button>
        <button
          className={'xe-btn ' + (edit ? 'xe-primary' : 'xe-destructive')}
          disabled={disabled}
          onClick={submit}
        >
          {edit ? t('save') : t('deletePermanently')}
        </button>
      </footer>
    </Modal>
  )
}

type TextChoice =
  | { kind: 'language'; lang: Language }
  | { kind: 'templates' | 'uploadPrompt' }
  | { kind: 'copy'; text: string }

function TextDialog({
  form,
  choice,
  close,
  apply,
}: {
  form: Settings
  choice: TextChoice
  close: () => void
  apply: (next: Settings) => void
}) {
  const language = choice.kind === 'language'
  const lang = language ? choice.lang : form.lang
  const t = translator(lang)
  const [templates, setTemplates] = useState(choice.kind === 'templates')
  const [uploadPrompt, setPrompt] = useState(choice.kind === 'uploadPrompt')
  const replacing = templates || uploadPrompt || choice.kind === 'copy'
  const title = language
    ? t('changeLanguage')
    : templates
      ? t('resetTemplates')
      : uploadPrompt
        ? t('resetPrompt')
        : t('fromTemplate')
  function select(label: string, value: boolean, set: (value: boolean) => void) {
    return (
      <label>
        {label}
        <select value={value ? 'replace' : 'keep'} onChange={(e) => set(e.target.value === 'replace')}>
          <option value="keep">{t('keep')}</option>
          <option value="replace">{t('useDefaults')}</option>
        </select>
      </label>
    )
  }
  return (
    <Modal title={title} lang={lang} close={close}>
      <div className="xe-body xe-settings xe-choices">
        {language && (
          <>
            <p>{t('languageHelp')}</p>
            {select(t('templates'), templates, setTemplates)}
            {select(t('uploadPrompt'), uploadPrompt, setPrompt)}
          </>
        )}
        {templates && <p className="xe-danger">{t('replaceTemplates')}</p>}
        {uploadPrompt && <p className="xe-danger">{t('replacePrompt')}</p>}
        {choice.kind === 'copy' && <p className="xe-danger">{t('copyPrompt')}</p>}
      </div>
      <footer className="xe-bottom">
        <button className="xe-btn" onClick={close}>
          {t('cancel')}
        </button>
        <button
          className={'xe-btn ' + (replacing ? 'xe-destructive' : 'xe-primary')}
          onClick={() =>
            apply(
              choice.kind === 'copy'
                ? { ...form, uploadPrompt: choice.text }
                : changeLanguage(form, lang, { templates, uploadPrompt }),
            )
          }
        >
          {t(replacing ? 'replace' : 'apply')}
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
  onSave: (s: Settings) => Promise<void>
  onClose: () => void
}) {
  const [form, set] = useState(settings)
  const [choice, choose] = useState<TextChoice>()
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  async function submit() {
    setSaving(true)
    setSaveError('')
    try {
      await onSave(form)
    } catch (e) {
      setSaveError(failure(e))
      setSaving(false)
    }
  }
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
    { value: 'system', label: t('system'), Icon: Monitor },
    { value: 'light', label: t('light'), Icon: Sun },
    { value: 'dark', label: t('dark'), Icon: Moon },
  ] as const
  const tabs = [t('general'), t('uploads'), t('templates')]
  const invalid = templates.findIndex((row) => !row.title.trim() || !row.text.trim())
  const error = invalid >= 0 ? t('invalidTemplate', { number: invalid + 1 }) : ''
  const defaultLabel = t('automatic')
  const newLabel = t('newTemplate')
  return (
    <Modal
      title={t('settings')}
      lang={form.lang}
      close={() => {
        if (!saving) onClose()
      }}
    >
      {choice && (
        <TextDialog
          form={form}
          choice={choice}
          close={() => choose(undefined)}
          apply={(next) => {
            if (next.templates !== templates) setIndex(0)
            set(next)
            choose(undefined)
          }}
        />
      )}
      <nav className="xe-nav" inert={saving}>
        {tabs.map((name, i) => (
          <button key={i} aria-pressed={tab === i} onClick={() => setTab(i)}>
            {name}
          </button>
        ))}
      </nav>
      <div className="xe-body xe-settings" inert={saving} key={tab}>
        {tab === 0 && (
          <>
            <div>
              <div className="xe-label">{t('appearance')}</div>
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
                {t('language')}
                <select
                  value={form.lang}
                  onChange={(e) => choose({ kind: 'language', lang: e.target.value as Language })}
                >
                  <option value="de">{t('german')}</option>
                  <option value="en">{t('english')}</option>
                </select>
              </label>
              <label>
                {t('deleteNewChats')}
                <select value={form.ttl} onChange={(e) => update({ ttl: Number(e.target.value) })}>
                  <option value={0}>{t('manual')}</option>
                  <option value={15}>{t('afterMinutes')}</option>
                  <option value={60}>{t('afterHour')}</option>
                  <option value={360}>{t('afterHours')}</option>
                  <option value={1440}>{t('afterDay')}</option>
                  <option value={10080}>{t('afterWeek')}</option>
                </select>
              </label>
            </div>
            <div className="xe-grid">
              <label>
                {t('defaultModel')}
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
                {t('effort')}
                <select value={form.effort} onChange={(e) => update({ effort: e.target.value })}>
                  <option value="">
                    {defaultLabel}
                    {model?.defaultEffort && ' · ' + effortName(form.lang, model.defaultEffort)}
                  </option>
                  {form.effort && !model?.efforts.includes(form.effort) && (
                    <option value={form.effort}>{effortName(form.lang, form.effort)}</option>
                  )}
                  {model?.efforts.map((e) => (
                    <option key={e} value={e}>
                      {effortName(form.lang, e)}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <p>{t('newChatDefaults')}</p>
          </>
        )}
        {tab === 1 && (
          <>
            <p>{t('uploadHelp')}</p>
            <label>
              {t('uploadPrompt')}
              <textarea
                rows={6}
                value={form.uploadPrompt}
                maxLength={8000}
                onChange={(e) => update({ uploadPrompt: e.target.value })}
              />
            </label>
            {!!templates.length && (
              <label>
                {t('fromTemplate')}
                <select
                  value=""
                  onChange={(e) => {
                    const text = templates[Number(e.target.value)].text
                    if (form.uploadPrompt) choose({ kind: 'copy', text })
                    else update({ uploadPrompt: text })
                  }}
                >
                  <option value="" disabled>
                    {t('chooseTemplate')}
                  </option>
                  {templates.map((row, i) => (
                    <option value={i} key={i}>
                      {row.title || newLabel}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <button className="xe-link" onClick={() => choose({ kind: 'uploadPrompt' })}>
              {t('resetPrompt')}
            </button>
          </>
        )}
        {tab === 2 && (
          <>
            <div className="xe-row">
              {!!template && (
                <select
                  aria-label={t('template')}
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
                  {t('title')}
                  <input
                    maxLength={80}
                    value={template.title}
                    onChange={(e) => editTemplate({ title: e.target.value })}
                  />
                </label>
                <label>
                  {t('templateText')}
                  <textarea
                    rows={6}
                    maxLength={8000}
                    value={template.text}
                    onChange={(e) => editTemplate({ text: e.target.value })}
                  />
                </label>
                <button className="xe-link xe-danger" onClick={removeTemplate}>
                  <Trash2 size={15} />
                  {t('deleteTemplate')}
                </button>
              </>
            ) : (
              <p>{t('emptyTemplates')}</p>
            )}
            <button className="xe-link" onClick={() => choose({ kind: 'templates' })}>
              {t('resetTemplates')}
            </button>
          </>
        )}
      </div>
      <footer className="xe-bottom">
        {(error || saveError) && (
          <span role="alert" className="xe-danger">
            {error || errorText(form.lang, saveError)}
          </span>
        )}
        <button className="xe-btn" disabled={saving} onClick={onClose}>
          {t('cancel')}
        </button>
        <button className="xe-btn xe-primary" disabled={!!error || saving} onClick={submit}>
          {t('save')}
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
    <Modal title={t('usage')} lang={lang} close={onClose} variant="xe-usage">
      <div className="xe-body">
        <div className="xe-between">
          <h3>Codex</h3>
          <span className="xe-status" data-ready={status.ready}>
            {status.ready ? t('ready') : t('unavailable')}
          </span>
        </div>
        {status.error && <p>{errorText(lang, status.error)}</p>}
        <section>
          <h3>{t('remaining')}</h3>
          {!status.limits.length && <p>{t('noLimits')}</p>}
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
                    {t('resetsOn')}
                    {date.format(limit.resetsAt)}
                  </small>
                )}
                {left <= 15 && <p className="xe-danger">{left === 0 ? t('limitReached') : t('limitLow')}</p>}
              </div>
            )
          })}
        </section>
        <section>
          <h3>{t('lastResponse')}</h3>
          {!usage ? (
            <p>{t('noTokens')}</p>
          ) : (
            <>
              <dl>
                <div>
                  <dt>{t('input')}</dt>
                  <dd>{num.format(usage.input)}</dd>
                </div>
                <div>
                  <dt>{t('output')}</dt>
                  <dd>{num.format(usage.output)}</dd>
                </div>
                <div>
                  <dt>{t('totalTokens')}</dt>
                  <dd>{num.format(usage.total)}</dd>
                </div>
              </dl>
              {!!usage.context && (
                <div className="xe-meter">
                  <div className="xe-between">
                    <span>{t('contextWindow')}</span>
                    <b>{Math.round((usage.total * 100) / usage.context)} %</b>
                  </div>
                  <progress max={usage.context} value={usage.total} aria-label={t('contextWindow')} />
                  <small>{t('tokens', { used: usage.total, total: usage.context })}</small>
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
  if (failed) return <p role="alert">{t('previewFailed')}</p>
  if (file.kind === 'image') return <img alt={file.name} src={url} onError={() => setFailed(true)} />
  if (text == null) return <LoaderCircle aria-label={t('loading')} className="xe-loader" />
  if (text === '') return <p>{t('emptyFile')}</p>
  return (
    <div className="xe-preview-scroll">
      <pre>{text.slice(0, length)}</pre>
      {text.length > length && (
        <button className="xe-btn" onClick={() => setLength(length + 60_000)}>
          {t('showMore')}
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
    <Modal title={t('chatFiles')} lang={lang} close={onClose} variant="xe-files">
      {!file ? (
        <div className="xe-body">
          <p>{t('noFiles')}</p>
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
                <span>{t('deleteFile')}</span>
                <button className="xe-btn" onClick={() => confirm('')}>
                  {t('cancel')}
                </button>
                <button
                  className="xe-btn xe-destructive"
                  onClick={() => {
                    onDelete(file.id)
                    confirm('')
                  }}
                >
                  {t('delete')}
                </button>
              </>
            ) : (
              <>
                <button className="xe-link xe-danger" onClick={() => confirm(file.id)}>
                  <Trash2 size={15} />
                  {t('delete')}
                </button>
                <a
                  className="xe-btn"
                  download={file.name}
                  href={'/api/files/' + encodeURIComponent(file.id) + '/download'}
                >
                  <Download size={15} />
                  {t('download')}
                </a>
              </>
            )}
          </footer>
        </>
      )}
    </Modal>
  )
}
