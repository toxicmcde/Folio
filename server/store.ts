import { DatabaseSync } from 'node:sqlite'
import { mkdirSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { defaults, type Chat, type Settings, type Summary, type Options } from '../shared.ts'
import { removeFile, sweepFiles } from './files.ts'

export class Problem extends Error {
  code: number
  constructor(message: string, code = 400) {
    super(message)
    this.code = code
  }
}
export function check(ok: unknown, message: string, code = 400): asserts ok {
  if (!ok) throw new Problem(message, code)
}
export class Store {
  db: DatabaseSync
  constructor() {
    mkdirSync('data', { recursive: true, mode: 0o700 })
    this.db = new DatabaseSync('data/folio.sqlite')
    this.db.exec(`PRAGMA secure_delete=ON;
      CREATE TABLE IF NOT EXISTS chats(id TEXT PRIMARY KEY, summary TEXT NOT NULL, content TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS files(id TEXT PRIMARY KEY, chat TEXT REFERENCES chats(id) ON DELETE CASCADE);
      CREATE TABLE IF NOT EXISTS settings(id INTEGER PRIMARY KEY, value TEXT NOT NULL);`)
    for (const s of this.list())
      if (s.running) {
        const c = this.chat(s.id)
        c.running = false
        const last = c.messages.at(-1)
        if (last?.role === 'assistant')
          last.error = 'Die Verbindung zu Codex wurde durch einen Neustart beendet.'
        this.save(c)
      }
    sweepFiles(
      new Set(
        this.db
          .prepare('select id from files')
          .all()
          .map((row) => String(row.id)),
      ),
    )
  }
  get settings(): Settings {
    const row = this.db.prepare('select value from settings where id=1').get()
    return row ? JSON.parse(String(row.value)) : structuredClone(defaults)
  }
  set settings(value: Settings) {
    this.db.prepare('insert or replace into settings values(1,?)').run(JSON.stringify(value))
  }
  list(query = ''): Summary[] {
    const search = query.trim().toLowerCase()
    const rows = this.db.prepare('select summary' + (search ? ',content' : '') + ' from chats').all()
    return rows
      .filter((r) => {
        if (!search) return true
        const c: Chat = JSON.parse(String(r.content))
        return [c.title, ...c.messages.map((m) => m.text), ...c.files.map((f) => f.name)].some((t) =>
          t.toLowerCase().includes(search),
        )
      })
      .map((r) => JSON.parse(String(r.summary)) as Summary)
      .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updated - a.updated)
  }
  chat(id: string): Chat {
    const row = this.db.prepare('select content from chats where id=?').get(id)
    check(row, 'Chat nicht gefunden.', 404)
    return JSON.parse(String(row.content))
  }
  owner(file: string) {
    const row = this.db.prepare('select chat from files where id=?').get(file)
    check(row, 'Datei nicht gefunden.', 404)
    const chat = this.chat(String(row.chat))
    const upload = chat.files.find((f) => f.id === file)
    check(upload, 'Datei nicht gefunden.', 404)
    return { chat, upload }
  }
  create(opts: Options, ttl: number) {
    const chat: Chat = {
      ...opts,
      id: randomUUID(),
      title: '',
      updated: Date.now(),
      expires: ttl ? Date.now() + ttl * 60000 : null,
      pinned: false,
      archived: false,
      running: false,
      messages: [],
      files: [],
      draft: [],
    }
    this.save(chat)
    return chat
  }
  save(c: Chat) {
    const { id, title, updated, expires, pinned, archived, running } = c
    const summary: Summary = { id, title, updated, expires, pinned, archived, running }
    this.db.exec('begin')
    try {
      this.db
        .prepare(
          'insert into chats values(?,?,?) on conflict(id) do update set content=excluded.content,summary=excluded.summary',
        )
        .run(id, JSON.stringify(summary), JSON.stringify(c))
      this.db.prepare('delete from files where chat=?').run(id)
      for (const f of c.files) this.db.prepare('insert into files values(?,?)').run(f.id, id)
      this.db.exec('commit')
    } catch (e) {
      this.db.exec('rollback')
      throw e
    }
  }
  delete(id: string) {
    const c = this.chat(id)
    this.db.prepare('delete from chats where id=?').run(id)
    for (const f of c.files) removeFile(f.id)
  }
}
