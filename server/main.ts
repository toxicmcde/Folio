import { network } from './network.ts'
import { buildApp } from './app.ts'
process.umask(0o077)
const access = network()
const app = await buildApp(undefined, undefined, access)
const addr = await app.listen({ port: Number(process.env.PORT || 3847), host: access.host })
console.log('Folio · ' + addr)
for (const signal of ['SIGINT', 'SIGTERM'])
  process.once(signal, () => {
    void app.close()
  })
