import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Codex } from './codex.ts'
import type { Usage } from '../shared.ts'

// Each test owns a fresh CLI home without credentials. A tiny stdio peer simulates
// signed-in workflows without involving a real ChatGPT account or external services.
function setup(t: TestContext, mode: 'real-offline' | 'chat' | 'unisolated' | 'wait') {
  const root = mkdtempSync(join(tmpdir(), 'folio-codex-'))
  const cli = new Codex(root)
  t.after(() => {
    cli.close()
    rmSync(root, { force: true, recursive: true })
  })
  if (mode === 'real-offline') {
    symlinkSync(join(process.cwd(), 'node_modules'), join(root, 'node_modules'))
    return cli
  }
  const bin = join(root, 'node_modules/@openai/codex/bin')
  mkdirSync(bin, { recursive: true })
  writeFileSync(
    join(bin, 'codex.js'),
    `
    const assert = require('node:assert/strict')
    assert.equal(process.env.OPENAI_API_KEY, undefined)
    assert.equal(process.env.HOME, process.env.CODEX_HOME)
    assert.equal(process.argv[2], 'app-server')
    const send = msg => console.log(JSON.stringify(msg))
    require('node:readline').createInterface({input:process.stdin}).on('line', line => {
      const {id,method,params} = JSON.parse(line)
      const reply = result => send({id,result})
      const emit = (method,p) => send({method,params:{threadId:'thread',...p}})
      switch (method) {
        case 'initialize': return reply({})
        case 'initialized': return
        case 'account/read': return reply({account:{type:'chatgpt', email:'private@example.com'}})
        case 'model/list': return reply({data:[{
          model:'foo', displayName:'Foo', isDefault:true, inputModalities:['image','text'],
          defaultReasoningEffort:'high', supportedReasoningEfforts:[{reasoningEffort:'high'}]
        }]})
        case 'account/rateLimits/read': return reply({rateLimits:{
          primary:{usedPercent:23, windowDurationMins:300, resetsAt:123},
          secondary:{usedPercent:62, windowDurationMins:10080, resetsAt:null}
        }})
        case 'thread/start':
          assert.equal(params.ephemeral,true)
          assert.deepEqual(params.environments, [])
          assert.equal(params.sandbox,'read-only')
          assert.equal(params.approvalPolicy,'never')
          assert.equal(params.isolatedDynamicTools,true)
          assert.deepEqual(params.dynamicTools,[])
          return reply({...params, thread:{id:'thread', ephemeral:true,environments:[]},
            isolatedDynamicTools:${mode !== 'unisolated'}, sandbox:{type:'readOnly',networkAccess:false}})
        case 'turn/start':
          assert.equal(params.effort,'high')
          assert.equal(params.input[0].text,'Hallo!')
          reply({turn:{id:'turn'}})
          emit('item/agentMessage/delta',{itemId:'msg',delta:'A'})
          if (${mode === 'wait'}) return
          emit('item/agentMessage/delta',{itemId:'msg',delta:'B'})
          emit('item/completed',{item:{type:'agentMessage', id:'msg', text:'AB'}})
          emit('thread/tokenUsage/updated',{tokenUsage:{total:{inputTokens:16,outputTokens:4,totalTokens:20},modelContextWindow:2048}})
          emit('turn/completed',{turn:{status:'completed'}})
          return
        default: throw new Error(method)
      }
    })
  `,
  )
  return cli
}

const example = () => ({
  model: 'foo',
  effort: 'high',
  images: [],
  prompt: 'Hallo!',
  signal: new AbortController().signal,
  onDelta: (_: string) => {},
  onUsage: (_: Usage) => {},
})

test('Installed CLI starts in a separate, signed-out home', async (t) => {
  const cli = setup(t, 'real-offline')
  const status = await cli.status()
  assert.equal(status.ready, false)
  assert.match(status.error!, /errorLogin/)
  assert.ok(status.models.length > 0)
  await assert.rejects(cli.run(example()), /errorLogin/)
})

test('Maps the model and usage catalog without exposing account info and streams once', async (t) => {
  const cli = setup(t, 'chat')
  const status = await cli.status()
  assert.deepEqual(status, {
    ready: true,
    models: [
      { id: 'foo', name: 'Foo', isDefault: true, images: true, efforts: ['high'], defaultEffort: 'high' },
    ],
    limits: [
      { name: '5 h', usedPercent: 23, resetsAt: 123000 },
      { name: '7 d', usedPercent: 62, resetsAt: null },
    ],
  })
  await assert.rejects(cli.run({ ...example(), images: ['file:///etc/passwd'] }), /errorImageData/)
  await assert.rejects(cli.run({ ...example(), model: 'other' }), /errorModel/)
  const deltas: string[] = []
  const usage: Usage[] = []
  const answer = await cli.run({
    ...example(),
    onDelta: (s) => deltas.push(s),
    onUsage: (u) => usage.push(u),
  })
  assert.equal(answer, 'AB')
  assert.deepEqual(deltas, ['A', 'B'])
  assert.deepEqual(usage, [{ input: 16, output: 4, total: 20, context: 2048 }])
})

test('Blocks turns if the CLI has not confirmed explicit isolation', async (t) => {
  const cli = setup(t, 'unisolated')
  await assert.rejects(cli.run(example()), /errorIsolation/)
})

test('Stops a running CLI process on abort', { timeout: 5000 }, async (t) => {
  const cli = setup(t, 'wait')
  const controller = new AbortController()
  await assert.rejects(
    cli.run({ ...example(), signal: controller.signal, onDelta: () => controller.abort() }),
    /errorAborted/,
  )
})
