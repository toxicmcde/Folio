import { readFileSync, existsSync } from 'node:fs'
import { isIPv4 } from 'node:net'
import { z } from 'zod'

const schema = z
  .object({
    clients: z.array(z.ipv4()).default([]),
    hosts: z.array(z.string().regex(/^[a-z0-9.-]+$/)).default([]),
    proxies: z.array(z.ipv4()).default([]),
    publicOrigin: z
      .string()
      .refine((s) => {
        try {
          return new URL(s).origin === s && s.startsWith('https://')
        } catch {
          return false
        }
      })
      .optional(),
  })
  .strict()
export function network(path = 'network.json') {
  const config = schema.parse(existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : {})
  const host = config.clients.length || config.proxies.length ? '0.0.0.0' : '127.0.0.1'
  function authorize(address: string, authority: string, origin?: string, proto?: string) {
    const ip = (address || '').replace(/^::ffff:/, '')
    const loop = ip === '127.0.0.1' || ip === '::1'
    const proxy = loop || config.proxies.includes(ip)
    const client = config.clients.includes(ip)
    if (!loop && !proxy && !client) return false
    const name = authority.toLowerCase().replace(/:\d+$/, '')
    const direct =
      (loop && ['127.0.0.1', 'localhost'].includes(name)) ||
      (client && (config.hosts.includes(name) || isIPv4(name)))
    if (direct && (!origin || origin === 'http://' + authority)) return true
    if (!proxy) return false
    // An explicitly configured external origin also supports proxies rewriting Host.
    if (config.publicOrigin)
      return origin
        ? origin === config.publicOrigin
        : 'https://' + authority === config.publicOrigin || proto === 'https'
    return origin ? origin === 'https://' + authority : proto === 'https'
  }
  return { host, authorize }
}
