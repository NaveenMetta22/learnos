import type { Plugin } from 'vite'
import { loadEnv } from 'vite'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { handleApi, setDevEnv, DEV_ALLOWED } from './api.ts'

// Dev only: mounts the shared API handler in the Vite dev server (the production server is server/main.ts).
setDevEnv((root) => loadEnv('development', root, ''))

export function apiPlugin(): Plugin {
  return {
    name: 'learnos-api',
    configureServer(server) {
      server.middlewares.use('/api', (req: IncomingMessage, res: ServerResponse) => handleApi(req, res, { hosted: false, allowed: DEV_ALLOWED }))
    },
  }
}
