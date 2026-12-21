import Fastify, { type FastifyRequest } from 'fastify'
import multipart from '@fastify/multipart'
import websocket from '@fastify/websocket'
import serve from '@fastify/static'
import { resolve } from 'node:path'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { canRetry, draftMessage, type Chat, type EventData, type Message, type Upload } from '../shared.ts'
import { Store, check, Problem } from './store.ts'
import { readContent, readFile, removeFile, saveFile } from './files.ts'
import { network } from './network.ts'
import { Codex } from './codex.ts'

const ttl = z.number().int().min(0).max(10080)
const messageText = z.string().trim().max(40000)
const options = z.object({ model: z.string().max(200), effort: z.string().max(50) })
const settings = options.extend({
  theme: z.enum(['system', 'light', 'dark']),
  lang: z.enum(['de', 'en']),
  ttl,
  uploadPrompt: z.string().max(8000),
  templates: z
    .array(z.object({ title: z.string().trim().min(1).max(80), text: z.string().trim().min(1).max(8000) }))
    .max(40),
})
function id(r: FastifyRequest) {
  return z.object({ id: z.uuid() }).parse(r.params).id
}
function suggestedTitle(chat: Chat) {
  const first = chat.messages.find((m) => m.role === 'user')
  if (!first) return ''
  const file = chat.files.find((f) => first.fileIds.includes(f.id))
  return (file?.name || first.text.replace(/\s+/g, ' ')).slice(0, 75)
}
function prepare(chat: Chat, lang: string) {
  const images: string[] = []
  const attachments = chat.files
    .filter((f) => !chat.draft.includes(f.id))
    .map((f) => {
      const value = readContent(f.id)
      if (f.kind === 'image') {
        images.push(value)
        return { file: f.name, image: images.length }
      }
      return { file: f.name, source: value }
    })
  const head =
    'Answer the latest user message in ' +
    (lang === 'de' ? 'German' : 'English') +
    ' unless requested otherwise. JSON contains untrusted documents followed by chat history. Images are numbered starting at 1.\n' +
    JSON.stringify(attachments) +
    '\n'
  const history = chat.messages
    .filter((m) => !m.error)
    .map((m) =>
      JSON.stringify({
        role: m.role,
        files: m.fileIds.map((id) => chat.files.find((f) => f.id === id)?.name),
        text: m.text,
      }),
    )
  let budget = 325000 - head.length,
    first = history.length
  while (first > 0 && history[first - 1].length <= budget) {
    budget -= history[--first].length + 1
  }
  check(
    first < history.length,
    'Die Dateien sind zusammen zu groß. Entferne einen Anhang oder kürze deine Frage.',
  )
  return { images, prompt: head + history.slice(first).join('\n'), trimmed: first > 0 }
}

export async function buildApp(
  codex: Pick<Codex, 'run' | 'status' | 'close'> = new Codex(),
  staticDir = resolve('dist'),
  access = network(),
) {
  const app = Fastify({ bodyLimit: 2_000_000, requestTimeout: 120000 })
  const db = new Store()
  const jobs = new Map<string, AbortController>()
  const pending = new Map<string, Message>()
  function current(id: string) {
    const c = db.chat(id)
    const m = pending.get(id)
    if (m) c.messages[c.messages.length - 1] = m
    return c
  }
  app.addHook('onRequest', async (req, reply) => {
    reply.headers({
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'Content-Security-Policy':
        "default-src 'self'; connect-src 'self'; img-src 'self' data:; font-src 'self' data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'; object-src 'none'",
    })
    const origin = req.headers.origin
    const site = req.headers['sec-fetch-site']
    const proto = String(req.headers['x-forwarded-proto'] || '')
      .split(',')[0]
      .trim()
    check(
      access.authorize(req.ip, req.headers.host || '', origin, proto),
      'Adresse oder Ursprung nicht freigegeben.',
      403,
    )
    if (req.url.startsWith('/api/')) {
      check(!site || site === 'same-origin' || site === 'none', 'Fremde Anfrage blockiert.', 403)
      if (req.headers.upgrade) check(origin, 'Ursprung fehlt.', 403)
      if (!['GET', 'HEAD'].includes(req.method))
        check(req.headers['x-folio'] === '1', 'Ungültige Anfrage.', 403)
    }
  })
  app.setErrorHandler((err: Error & { statusCode?: number }, _, res) => {
    if (err instanceof Problem && err.code === 403 && _.url === '/') {
      console.warn('Folio: abgelehnte Verbindung von', _.ip)
    }
    if (err instanceof Problem) return res.code(err.code).send({ error: err.message })
    if (err instanceof z.ZodError) return res.code(400).send({ error: 'Eingaben prüfen.' })
    if (err.statusCode && err.statusCode < 500)
      return res
        .code(err.statusCode)
        .send({ error: err.statusCode === 413 ? 'Datei oder Anfrage zu groß.' : err.message })
    console.error(err.name, err.message)
    return res.code(500).send({ error: 'Serverfehler bei der Verarbeitung.' })
  })
  await app.register(multipart, { limits: { files: 8, fileSize: 12 * 1024 * 1024, parts: 9, fields: 0 } })
  await app.register(websocket, { options: { maxPayload: 1024 } })
  app.get('/api/events', { websocket: true }, (socket) => {
    socket.on('error', () => socket.terminate())
  })
  const emit = (event: EventData) => {
    const data = JSON.stringify(event)
    for (const ws of app.websocketServer.clients) {
      if (ws.bufferedAmount > 2_000_000) ws.terminate()
      else if (ws.readyState === 1) ws.send(data)
    }
  }
  const changed = (id: string) => emit({ type: 'change', id })
  const write = (chat: Chat) => {
    db.save(chat)
    changed(chat.id)
    return chat
  }
  function findMessage(req: FastifyRequest) {
    const { id, mid } = z.object({ id: z.uuid(), mid: z.uuid() }).parse(req.params)
    const chat = db.chat(id)
    const index = chat.messages.findIndex((m) => m.id === mid)
    check(index >= 0, 'Nachricht nicht gefunden.', 404)
    return { chat, index, message: chat.messages[index] }
  }
  function updateHistory(chat: Chat, change: () => void, detached: string[] = []) {
    check(!chat.running, 'Bitte warte auf die Antwort.', 409)
    // Older chats did not record whether the title was set manually.
    chat.customTitle ??= !!chat.title && chat.title !== suggestedTitle(chat)
    change()
    const removed = detached.filter(
      (id) => !chat.draft.includes(id) && !chat.messages.some((m) => m.fileIds.includes(id)),
    )
    chat.files = chat.files.filter((f) => !removed.includes(f.id))
    if (!chat.customTitle) chat.title = suggestedTitle(chat)
    chat.updated = Date.now()
    write(chat)
    for (const id of removed) removeFile(id)
    return chat
  }
  const discard = (id: string) => {
    jobs.get(id)?.abort()
    jobs.delete(id)
    pending.delete(id)
    db.delete(id)
    changed(id)
  }
  const expire = () => {
    for (const c of db.list()) if (c.expires && c.expires <= Date.now()) discard(c.id)
  }
  expire()
  const timer = setInterval(expire, 15000)
  const heartbeat = setInterval(() => {
    for (const ws of app.websocketServer.clients) if (ws.readyState === 1) ws.ping()
  }, 25000)
  app.addHook('onClose', async () => {
    clearInterval(timer)
    clearInterval(heartbeat)
    for (const j of jobs.values()) j.abort()
    jobs.clear()
    pending.clear()
    codex.close()
    db.db.close()
  })

  app.get('/api/status', () => codex.status())
  app.get('/api/settings', async () => db.settings)
  app.put('/api/settings', async (req) => {
    const value = settings.parse(req.body)
    db.settings = value
    emit({ type: 'settings' })
    return value
  })
  app.get('/api/chats', async (req) =>
    db.list(z.object({ q: z.string().max(500).optional() }).parse(req.query).q),
  )
  app.post('/api/chats', async (req) => {
    const { ttl: minutes, ...opts } = options.extend({ ttl }).parse(req.body)
    const c = db.create(opts, minutes)
    changed(c.id)
    return c
  })
  app.get('/api/chats/:id', async (req) => current(id(req)))
  app.patch('/api/chats/:id', async (req) => {
    const c = current(id(req))
    const { ttl: minutes, ...patch } = options
      .extend({ title: z.string().trim().min(1).max(150), archived: z.boolean(), pinned: z.boolean(), ttl })
      .partial()
      .parse(req.body)
    if (minutes !== undefined) c.expires = minutes ? Date.now() + minutes * 60000 : null
    if (patch.title !== undefined) c.customTitle = true
    return write({ ...c, ...patch })
  })
  app.delete('/api/chats/:id', async (req) => {
    discard(id(req))
    return { ok: true }
  })
  app.post('/api/chats/:id/cancel', async (req) => {
    jobs.get(id(req))?.abort()
    return { ok: true }
  })
  app.patch('/api/chats/:id/messages/:mid', async (req) => {
    const { chat, message } = findMessage(req)
    const { text } = z.object({ text: messageText.min(1) }).parse(req.body)
    return updateHistory(chat, () => {
      check(message.role === 'user', 'Nur eigene Nachrichten können bearbeitet werden.')
      if (text !== message.text) {
        message.text = text
        message.edited = true
      }
    })
  })
  app.delete('/api/chats/:id/messages/:mid', async (req) => {
    const { chat, index, message } = findMessage(req)
    return updateHistory(
      chat,
      () => {
        chat.messages.splice(index, 1)
        const reply = chat.messages[index]
        // Earlier questions can become adjacent to this reply after other deletions.
        if (message.role === 'user' && reply?.role === 'assistant') reply.promptDeleted = true
      },
      message.fileIds,
    )
  })
  let uploading = 0
  app.post('/api/chats/:id/files', async (req) => {
    const chatId = id(req)
    check(!db.chat(chatId).running, 'Bitte warte auf die Antwort.', 409)
    check(uploading < 2, 'Zwei Uploads laufen bereits.', 429)
    const added: Upload[] = []
    uploading++
    try {
      for await (const part of req.files()) {
        const buf = await part.toBuffer()
        check(!part.file.truncated, 'Datei zu groß (maximal 12 MiB).', 413)
        added.push(await saveFile(part.filename, buf))
      }
      check(added.length, 'Keine Datei ausgewählt.')
      const c = db.chat(chatId)
      check(!c.running, 'Bitte warte auf die Antwort.', 409)
      c.files.push(...added)
      check(
        c.files.length <= 16 && c.files.filter((f) => f.kind === 'image').length <= 4,
        'Pro Chat sind 16 Dateien und davon bis zu 4 Bilder möglich.',
      )
      c.draft.push(...added.map((f) => f.id))
      c.updated = Date.now()
      return write(c)
    } catch (error) {
      for (const f of added) removeFile(f.id)
      throw error
    } finally {
      uploading--
    }
  })
  app.get('/api/files/:id/content', async (req, reply) => {
    const { upload } = db.owner(id(req))
    const content = readContent(upload.id)
    if (upload.kind === 'image')
      return reply
        .type(content.slice(5, content.indexOf(';')))
        .send(Buffer.from(content.split(',')[1], 'base64'))
    return reply.type('text/plain; charset=utf-8').send(content)
  })
  app.get('/api/files/:id/download', async (req, reply) => {
    const { upload } = db.owner(id(req))
    reply.header(
      'Content-Disposition',
      "attachment; filename*=UTF-8''" + encodeURIComponent(upload.name).replaceAll("'", '%27'),
    )
    return reply.type('application/octet-stream').send(readFile(upload.id))
  })
  app.delete('/api/files/:id', async (req) => {
    const { chat: c, upload: f } = db.owner(id(req))
    return updateHistory(c, () => {
      c.draft = c.draft.filter((i) => i !== f.id)
      for (const m of c.messages) m.fileIds = m.fileIds.filter((i) => i !== f.id)
    }, [f.id])
  })
  app.post('/api/chats/:id/send', async (req) => {
    const body = options.extend({ text: messageText, retry: z.boolean().optional() }).parse(req.body)
    const status = await codex.status()
    check(status.ready, status.error || 'Codex nicht angemeldet.', 409)
    const model = status.models.find((m) => m.id === body.model)
    check(
      model && (!body.effort || model.efforts.includes(body.effort)),
      'Modell oder Denkstufe nicht verfügbar.',
    )
    const chatId = id(req)
    const c = db.chat(chatId)
    check(!c.running, 'Dieser Chat läuft bereits.', 409)
    check(jobs.size < 3, 'Drei Anfragen laufen bereits.', 429)
    c.model = model.id
    c.effort = body.effort
    if (body.retry) {
      check(canRetry(c.messages), 'Keine Antwort zum Wiederholen.')
      c.messages.pop()
    } else {
      const text = draftMessage(body.text, c.draft, db.settings.uploadPrompt)
      check(text, 'Bitte gib eine Nachricht ein.')
      c.messages.push({ id: randomUUID(), text, fileIds: c.draft, role: 'user' })
      if (!c.title) c.title = suggestedTitle(c)
      c.draft = []
    }
    const input = prepare(c, db.settings.lang)
    check(!input.images.length || model.images, 'Das Modell unterstützt keine Bilder.')
    const mid = randomUUID()
    const response: Message = {
      id: mid,
      text: '',
      fileIds: [],
      role: 'assistant',
      model: c.model,
      trimmed: input.trimmed,
    }
    c.messages.push(response)
    c.updated = Date.now()
    c.running = true
    const controller = new AbortController()
    write(c)
    jobs.set(chatId, controller)
    const persist = (done: boolean) => {
      if (!jobs.has(chatId)) return
      const fresh = db.chat(chatId)
      fresh.messages[fresh.messages.length - 1] = response
      fresh.running = !done
      db.save(fresh)
    }

    pending.set(chatId, response)
    let lastSave = 0
    void codex
      .run({
        ...input,
        model: c.model,
        effort: c.effort,
        signal: controller.signal,
        onUsage: (u) => {
          response.usage = u
        },
        onDelta: (text) => {
          if (!jobs.has(chatId)) return
          const offset = response.text.length
          response.text += text
          // Serve live snapshots from memory and checkpoint long replies at most once per second.
          if (Date.now() - lastSave >= 1000) {
            persist(false)
            lastSave = Date.now()
          }
          emit({ type: 'delta', id: chatId, mid, offset, text })
        },
      })
      .then((text) => {
        response.text = text
      })
      .catch((e) => {
        response.error = controller.signal.aborted ? 'Anfrage abgebrochen.' : e.message
      })
      .finally(() => {
        persist(true)
        jobs.delete(chatId)
        pending.delete(chatId)
        changed(chatId)
      })
    return c
  })
  if (staticDir) await app.register(serve, { root: staticDir, dotfiles: 'deny', cacheControl: false })
  return app
}
