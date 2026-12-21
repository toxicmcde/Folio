import { test } from 'node:test'
import assert from 'node:assert/strict'
import { network } from './network.ts'
import { mkdirSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs'

test('Restrict LAN and peer requests to configured IPs and reject foreign origins', () => {
  mkdirSync('.runtime/tests', { recursive: true })
  const root = mkdtempSync('.runtime/tests/network-')
  try {
    const path = root + '/network.json'
    assert.equal(network(path).host, '127.0.0.1')
    const host = 'folio.example:3847',
      client = '192.168.1.3',
      proxy = '100.110.3.4',
      origin = 'https://folio.example'
    writeFileSync(
      path,
      JSON.stringify({
        hosts: ['folio.example'],
        clients: [client],
        proxies: [proxy],
        publicOrigin: origin,
      }),
    )
    const { host: listen, authorize } = network(path)
    assert.equal(listen, '0.0.0.0')
    assert.ok(authorize(client, host, 'http://' + host))
    assert.ok(authorize(client, '100.110.3.8:3847'))
    assert.ok(!authorize(client, host, 'https://foreign.example'))
    assert.ok(!authorize('192.168.1.99', host, undefined, 'https'))
    assert.ok(!authorize('192.168.1.99', 'localhost'))
    assert.ok(authorize(proxy, '100.110.3.8:3847', origin, 'https'))
    assert.ok(authorize(proxy, 'folio.example'))
    assert.ok(!authorize(proxy, host, 'https://foreign.example', 'https'))
  } finally {
    rmSync(root, { recursive: true })
  }
})
