import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, readdirSync, rmSync } from 'node:fs'
import { resolve } from 'node:path'
import { setImmediate } from 'node:timers/promises'
import { buildApp } from './app.ts'
import type { Codex } from './codex.ts'
import { finishSetup, setupLanguage } from '../src/preferences.ts'
import { standardTexts, type Settings, type Chat, type EventData } from '../shared.ts'

const model = { model: 'mock', effort: 'medium' }
const headers = { host: '127.0.0.1:3847', origin: 'http://127.0.0.1:3847', 'x-folio': '1' }
const source = '<p>Teil 1</p><script>window.alert(1)</script>'
type Run = Parameters<Codex['run']>[0]

async function fixture(t: TestContext) {
  const cwd = process.cwd()
  mkdirSync('.runtime/tests', { recursive: true })
  const root = mkdtempSync(resolve('.runtime/tests/app-'))
  process.chdir(root)
  const turns: (Run & { finish: (text: string) => void })[] = []
  const mock: Pick<Codex, 'run' | 'status' | 'close'> = {
    status: async () => ({
      ready: true,
      limits: [],
      models: [
        {
          id: 'mock',
          name: 'Local model',
          efforts: ['medium'],
          defaultEffort: 'medium',
          isDefault: true,
          images: true,
        },
      ],
    }),
    run: (input) =>
      new Promise((resolve, reject) => {
        turns.push({ ...input, finish: resolve })
        input.signal.addEventListener('abort', () => reject(new Error('abort')), { once: true })
      }),
    close() {},
  }
  let app = await buildApp(mock, '')
  t.after(async () => {
    for (const ws of app.websocketServer.clients) ws.terminate()
    await app.close()
    process.chdir(cwd)
    rmSync(root, { recursive: true, force: true })
  })
  await app.ready()
  async function api(
    method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
    url: string,
    payload?: object,
    status = 200,
  ) {
    const res = await app.inject({ method, url: '/api/' + url, headers, payload })
    assert.equal(res.statusCode, status, `${method} ${url}: ${res.payload.slice(0, 200)}`)
    return res.json()
  }
  const create = (): Promise<Chat> => api('POST', 'chats', { ...model, ttl: 0 })
  const read = (id: string): Promise<Chat> => api('GET', 'chats/' + id)
  const send = (id: string, text: string, retry = false, status = 200): Promise<Chat> =>
    api('POST', 'chats/' + id + '/send', { ...model, text, retry }, status)
  async function upload(
    id: string,
    files: Record<string, string> = { 'uebung.html': source },
    status = 200,
  ): Promise<Chat> {
    const boundary = 'folio-fixture'
    const parts = Object.entries(files).map(
      ([name, value]) =>
        `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${name}"\r\nContent-Type: application/octet-stream\r\n\r\n${value}\r\n`,
    )
    const res = await app.inject({
      method: 'POST',
      url: '/api/chats/' + id + '/files',
      payload: parts.join('') + '--' + boundary + '--\r\n',
      headers: { ...headers, 'content-type': 'multipart/form-data; boundary=' + boundary },
    })
    assert.equal(res.statusCode, status, res.payload.slice(0, 200))
    return res.json()
  }
  async function restart() {
    await app.close()
    app = await buildApp(mock, '')
    await app.ready()
  }
  return {
    get app() {
      return app
    },
    api,
    turns,
    mock,
    create,
    read,
    send,
    upload,
    restart,
  }
}

test('Loopback and HTTPS proxy work, foreign origins, missing request headers and cross-site WebSockets are refused', async (t) => {
  const { app } = await fixture(t)
  const url = '/api/status'
  const res = await app.inject({ url, headers })
  assert.equal(res.statusCode, 200)
  assert.equal(res.headers['cache-control'], 'no-store')
  assert.equal(res.headers['x-content-type-options'], 'nosniff')
  assert.equal(res.headers['referrer-policy'], 'no-referrer')
  assert.match(String(res.headers['content-security-policy']), /frame-ancestors 'none'/)
  assert.equal((await app.inject({ url, headers: { host: 'school.example' } })).statusCode, 403)
  const proxy = { host: 'school.example', 'x-forwarded-proto': 'https' }
  assert.equal((await app.inject({ url, headers: proxy })).statusCode, 200)
  assert.equal(
    (await app.inject({ url, headers: { ...proxy, origin: 'https://other.example' } })).statusCode,
    403,
  )
  assert.equal(
    (await app.inject({ url, headers: { ...headers, 'sec-fetch-site': 'cross-site' } })).statusCode,
    403,
  )
  assert.equal(
    (await app.inject({ url: '/api/chats', method: 'POST', payload: { ...model, ttl: 0 } })).statusCode,
    403,
  )
  await assert.rejects(
    app.injectWS('/api/events', { ...{ socket: { remoteAddress: '127.0.0.1' } as import('node:net').Socket }, headers: proxy }),
    /403/,
  )
  await assert.rejects(
    app.injectWS('/api/events', {
      ...{ socket: { remoteAddress: '127.0.0.1' } as import('node:net').Socket },
      headers: { ...proxy, origin: 'https://other.example' },
    }),
    /403/,
  )
})

test('Settings, title, archive, pin, TTL and case-insensitive search persist; bad inputs are rejected', async (t) => {
  const { api, create, read, send, turns } = await fixture(t)
  const settings = { ...(await api('GET', 'settings')), lang: 'en', theme: 'dark' }
  await api('PUT', 'settings', settings)
  assert.deepEqual(await api('GET', 'settings'), settings)
  await api('PUT', 'settings', { ...settings, ttl: -1 }, 400)
  const { id } = await create()
  await api('GET', 'chats/no-id', undefined, 400)
  await api('PATCH', 'chats/' + id, { pinned: true, archived: true, title: '  Algebra  ', ttl: 2 })
  const chat = await read(id)
  assert.ok(chat.pinned && chat.archived && chat.expires && chat.expires > Date.now())
  assert.equal(chat.title, 'Algebra')
  assert.equal((await api('GET', 'chats?q=ALGEBRA'))[0].id, id)
  assert.equal((await api('GET', 'chats?q=biology')).length, 0)
  await api('PATCH', 'chats/' + id, { ttl: 0, archived: false })
  assert.equal((await read(id)).expires, null)
  await api('POST', 'chats/' + id + '/send', { ...model, model: 'other', text: 'Hi' }, 400)
  await send(id, '', true, 400)
  assert.equal(turns.length, 0)
  await api('DELETE', 'chats/' + id)
  await api('GET', 'chats/' + id, undefined, 404)
})

test('Multipart uploads stay inert and transactional; file and chat deletion remove their data', async (t) => {
  const { app, api, create, read, upload } = await fixture(t)
  const { id } = await create()
  await upload(id, { 'ok.txt': 'all good', 'bad.exe': 'no' }, 400)
  assert.deepEqual((await read(id)).files, [])
  assert.deepEqual(readdirSync('data/uploads'), [])
  const chat = await upload(id, { 'uebung.html': source, 'test.md': 'Hallo' })
  assert.deepEqual(
    chat.draft,
    chat.files.map((f) => f.id),
  )
  const file = 'files/' + chat.files[0].id
  const preview = await app.inject({ url: '/api/' + file + '/content', headers })
  assert.match(String(preview.headers['content-type']), /^text\/plain/)
  assert.equal(preview.payload, source)
  const download = await app.inject({ url: '/api/' + file + '/download', headers })
  assert.match(String(download.headers['content-disposition']), /^attachment;/)
  assert.equal(download.payload, source)
  await api('DELETE', file)
  assert.deepEqual((await read(id)).draft, [chat.files[1].id])
  await api('GET', file + '/content', undefined, 404)
  await api('DELETE', 'chats/' + id)
  assert.deepEqual(readdirSync('data/uploads'), [])
})

test('Only explicit sends consume draft files, preferring messages over optional instructions', async (t) => {
  const { api, create, read, send, turns, upload, restart } = await fixture(t)
  const settings = { ...(await api('GET', 'settings')), uploadPrompt: 'Summarize', templates: [] }
  await api('PUT', 'settings', settings)
  const { id } = await create()
  await upload(id)
  assert.equal(turns.length, 0)
  assert.equal((await send(id, ' My question ')).messages[0].text, 'My question')
  turns[0].finish('Answer')
  await setImmediate()
  await send(id, '', false, 400)
  await upload(id)
  assert.equal((await send(id, '  ')).messages[2].text, 'Summarize')
  turns[1].finish('Summary')
  await setImmediate()
  const before = await upload(id)
  settings.uploadPrompt = ''
  await api('PUT', 'settings', settings)
  await restart()
  assert.deepEqual(await api('GET', 'settings'), settings)
  await send(id, '  ', false, 400)
  assert.equal(turns.length, 2)
  assert.deepEqual(await read(id), before)
})

test('A streamed answer is recoverable mid-turn; retries replace one answer and follow-ups keep context', async (t) => {
  const { app, api, create, read, upload, turns, send } = await fixture(t)
  const socket = await app.injectWS('/api/events', { ...{ socket: { remoteAddress: '127.0.0.1' } as import('node:net').Socket }, headers })
  const events: EventData[] = []
  socket.on('message', (data) => events.push(JSON.parse(data.toString())))
  const { id } = await create()
  const file = (await upload(id)).files[0]
  const started = await send(id, 'Erkläre die Datei')
  assert.equal(started.title, file.name)
  assert.equal(started.running, true)
  assert.deepEqual(started.messages[0].fileIds, [file.id])
  assert.deepEqual(started.draft, [])
  const first = turns[0]
  assert.equal(first.model, model.model)
  assert.equal(first.effort, model.effort)
  assert.ok(first.prompt.includes(source))
  first.onDelta('Teil ')
  await setImmediate()
  assert.equal((await read(id)).messages[1].text, 'Teil ')
  await send(id, 'Doppelt', false, 409)
  await api('DELETE', 'files/' + file.id, undefined, 409)
  await api('PATCH', 'chats/' + id, { title: 'Umbenannt' })
  first.onDelta('zwei')
  const usage = { input: 35, output: 4, total: 39, context: 4000 }
  first.onUsage(usage)
  first.finish('Teil zwei')
  await setImmediate()
  const completed = await read(id)
  assert.equal(completed.running, false)
  assert.equal(completed.title, 'Umbenannt')
  assert.deepEqual(completed.messages[1].usage, usage)
  assert.equal(completed.messages[1].text, 'Teil zwei')
  assert.equal((await api('GET', 'chats?q=ZWEI'))[0].id, id)
  const mid = completed.messages[1].id
  assert.deepEqual(
    events.filter((e) => e.type === 'delta'),
    [
      { type: 'delta', id, mid, text: 'Teil ', offset: 0 },
      { type: 'delta', id, mid, text: 'zwei', offset: 5 },
    ],
  )
  socket.terminate()
  await send(id, '', true)
  assert.ok(!turns[1].prompt.includes('Teil zwei'))
  assert.ok(turns[1].prompt.includes('Erkläre die Datei'))
  turns[1].finish('Neue Antwort')
  await setImmediate()
  assert.equal((await read(id)).messages.length, 2)
  await api('DELETE', 'files/' + file.id)
  await send(id, 'Bitte noch genauer')
  assert.ok(turns[2].prompt.includes('Neue Antwort'))
  assert.ok(!turns[2].prompt.includes(source))
  turns[2].finish('Weiter')
  await setImmediate()
  assert.equal((await read(id)).messages.length, 4)
})

test('Only completed chats accept edits and deletions of their own messages', async (t) => {
  const { api, create, read, send, turns } = await fixture(t)
  const { id } = await create()
  const { messages } = await send(id, 'Frage')
  const path = 'chats/' + id + '/messages/'
  const question = path + messages[0].id
  const answer = path + messages[1].id
  await api('PATCH', question, { text: 'Zu früh' }, 409)
  await api('DELETE', answer, undefined, 409)
  turns[0].finish('Antwort')
  await setImmediate()
  const before = await read(id)
  await api('PATCH', answer, { text: 'Andere Antwort' }, 400)
  for (const text of ['', ' \n ', 'x'.repeat(40001)]) await api('PATCH', question, { text }, 400)
  await api('DELETE', path + 'bad-id', undefined, 400)
  const foreign = 'chats/' + (await create()).id + '/messages/' + messages[0].id
  await api('PATCH', foreign, { text: 'Andere Frage' }, 404)
  await api('DELETE', foreign, undefined, 404)
  assert.deepEqual(await read(id), before)
})

test('Editing preserves replies and drafts, updates search and supplies the new prompt on explicit retry', async (t) => {
  const { api, create, read, send, turns, upload, restart } = await fixture(t)
  const { id } = await create()
  await send(id, 'Ursprünglich')
  turns[0].finish('Unverändert')
  await setImmediate()
  const before = await upload(id)
  const question = 'chats/' + id + '/messages/' + before.messages[0].id
  const edited: Chat = await api('PATCH', question, { text: '  Korrigierte\nFrage  ' })
  assert.equal(edited.title, 'Korrigierte Frage')
  assert.deepEqual(edited.messages, [
    { ...before.messages[0], text: 'Korrigierte\nFrage', edited: true },
    before.messages[1],
  ])
  assert.deepEqual(edited.draft, before.draft)
  assert.equal(turns.length, 1)
  assert.deepEqual(await api('GET', 'chats?q=Urspr'), [])
  assert.equal((await api('GET', 'chats?q=korrigiert'))[0].id, id)
  await restart()
  assert.deepEqual(await read(id), edited)
  await send(id, '', true)
  assert.ok(turns[1].prompt.includes('Korrigierte'))
  assert.ok(!turns[1].prompt.includes('Ursprünglich'))
  assert.ok(!turns[1].prompt.includes(source))
  turns[1].finish('Neue Antwort')
  await setImmediate()
  await api('PATCH', 'chats/' + id, { title: 'Mein Titel' })
  await api('PATCH', question, { text: 'Anderer Text' })
  assert.equal((await read(id)).title, 'Mein Titel')
  await api('DELETE', question)
  assert.equal((await read(id)).title, 'Mein Titel')
})

test('Deleting a message removes its uploads and prevents a retry against an unrelated prompt', async (t) => {
  const { api, create, read, upload, send, turns } = await fixture(t)
  const { id } = await create()
  await upload(id)
  await send(id, 'Erste Frage')
  turns[0].finish('Erste Antwort')
  await setImmediate()
  await send(id, 'Zweite Frage')
  turns[1].finish('Zweite Antwort')
  await setImmediate()
  const before = await upload(id, { 'draft.md': 'Entwurf' })
  const [q1, a1, q2, a2] = before.messages
  const path = 'chats/' + id + '/messages/'
  const edited = await api('PATCH', path + q1.id, { text: 'Neue Frage' })
  assert.deepEqual(edited.files, before.files)
  assert.deepEqual(edited.messages[0].fileIds, q1.fileIds)
  assert.equal(edited.title, before.files[0].name)
  await api('DELETE', path + a1.id)
  const orphaned: Chat = await api('DELETE', path + q2.id)
  assert.deepEqual(orphaned.messages, [edited.messages[0], { ...a2, promptDeleted: true }])
  await send(id, '', true, 400)
  assert.equal(turns.length, 2)
  const remaining: Chat = await api('DELETE', path + q1.id)
  assert.equal(remaining.title, '')
  assert.deepEqual(remaining.files, [before.files[1]])
  assert.deepEqual(remaining.draft, before.draft)
  assert.equal(readdirSync('data/uploads').length, 2)
  await api('GET', 'files/' + q1.fileIds[0] + '/content', undefined, 404)
  await api('DELETE', path + q1.id, undefined, 404)
  await api('DELETE', path + a2.id)
  assert.deepEqual((await read(id)).messages, [])
  const fresh = await send(id, 'Weiter')
  assert.equal(fresh.title, 'draft.md')
  assert.ok(!turns[2].prompt.includes(source))
  assert.ok(turns[2].prompt.includes('Entwurf'))
  turns[2].finish('Fertig')
  await setImmediate()
})

test('Cancelling or deleting a chat aborts just its own job', async (t) => {
  const { api, create, read, turns, send } = await fixture(t)
  const a = await create(),
    b = await create()
  await send(a.id, 'A')
  await send(b.id, 'B')
  await api('POST', 'chats/' + a.id + '/cancel')
  await setImmediate()
  assert.equal(turns[0].signal.aborted, true)
  assert.equal(turns[1].signal.aborted, false)
  assert.equal((await read(a.id)).running, false)
  assert.match((await read(a.id)).messages[1].error!, /errorAborted/)
  await api('DELETE', 'chats/' + b.id)
  await setImmediate()
  assert.equal(turns[1].signal.aborted, true)
  await api('GET', 'chats/' + b.id, undefined, 404)
})

test('Restart preserves normal chats, clears a stale running state and purges expired files', async (t) => {
  const { api, create, read, upload, turns, send, restart } = await fixture(t)
  const normal = await create()
  const temporary = await api('POST', 'chats', { ...model, ttl: 1 })
  const temporaryFile = (await upload(temporary.id)).files[0]
  await send(normal.id, 'Erkläre die Frage')
  turns[0].onDelta('Angefangene Antwort')
  t.mock.method(Date, 'now', () => temporary.expires + 500)
  await restart()
  const recovered = await read(normal.id)
  assert.equal(recovered.running, false)
  assert.equal(recovered.messages[0].text, 'Erkläre die Frage')
  assert.ok(recovered.messages[1].error)
  await api('GET', 'chats/' + temporary.id, undefined, 404)
  await api('GET', 'files/' + temporaryFile.id + '/content', undefined, 404)
  assert.deepEqual(readdirSync('data/uploads'), [])
})

test('Client errors and failed turns never expose internal error messages', async (t) => {
  const { mock, api, create, send, read, app } = await fixture(t)
  const { id } = await create()
  assert.deepEqual(await api('GET', 'chats/bad', undefined, 400), { error: 'errorInput' })
  const result = await app.inject({
    method: 'POST',
    url: '/api/chats',
    headers: { ...headers, 'content-type': 'application/json' },
    payload: '{broken',
  })
  assert.deepEqual(result.json(), { error: 'errorRequest' })
  mock.run = async () => {
    throw new Error('Internal path /private/secret')
  }
  await send(id, 'Test')
  await setImmediate()
  assert.equal((await read(id)).messages[1].error, 'errorCodex')
})

for (const lang of ['de', 'en'] as const) {
  test(`Setup in ${lang} persists localized defaults and subsequent edits across restarts`, async (t) => {
    const { api, restart, turns } = await fixture(t)
    const initial: Settings = await api('GET', 'settings')
    assert.equal(initial.setupComplete, false)
    const draft = setupLanguage(initial, lang, {})
    const proposal = finishSetup({ ...draft, ...model })
    assert.deepEqual(await api('GET', 'settings'), initial)
    await api('PUT', 'settings', proposal)
    await restart()
    const saved = await api('GET', 'settings')
    assert.deepEqual(saved, { ...initial, ...model, ...standardTexts(lang), lang, setupComplete: true })
    const edited = { ...saved, templates: [{ title: 'Math', text: '1 + 1' }], uploadPrompt: 'Study' }
    await api('PUT', 'settings', finishSetup(edited))
    await restart()
    assert.deepEqual(await api('GET', 'settings'), edited)
    assert.equal(turns.length, 0)
  })
}

test('Setup can finish with automatic options and no texts when the catalog is unavailable', async (t) => {
  const { api, mock, restart, turns } = await fixture(t)
  mock.status = async () => ({ ready: false, models: [], limits: [], error: 'errorDisconnected' })
  assert.deepEqual((await api('GET', 'status')).models, [])
  const initial: Settings = await api('GET', 'settings')
  const empty = finishSetup(initial, { templates: true, uploadPrompt: true })
  await api('PUT', 'settings', { ...empty, templates: [{ title: '', text: '' }] }, 400)
  assert.deepEqual(await api('GET', 'settings'), initial)
  await api('PUT', 'settings', empty)
  await restart()
  assert.deepEqual(await api('GET', 'settings'), {
    ...initial,
    setupComplete: true,
    model: '',
    effort: '',
    templates: [],
    uploadPrompt: '',
  })
  assert.equal(turns.length, 0)
})
